import assert from 'node:assert/strict'
import test from 'node:test'
import { assessmentInputs, guideTable, overallEvidence } from '../src/assessmentInputs.js'
import { savedClassification } from '../src/evidenceClassification.js'
import { guideRows } from '../src/reviewDetails.js'
import { verdictGroups } from '../src/verdictGroups.js'
import { reviewInputGuide } from '../src/reviewInputGuide.js'
import { evidenceSections } from '../src/reviewEvidenceSections.js'
import { filterInputs, inputRows } from '../src/reviewInputData.js'

function sample(trade) {
  const saved = { version: 1, groups: {
    strategy: { category: 'primary_signal', scope: 'all', use: 'signal', fact_ids: ['score'] },
    score_history: { category: 'primary_signal', scope: 'all', use: 'context' },
    zone_reaction: { category: 'confirmation', scope: 'all', use: 'signal', fact_ids: ['zone'] },
    choch: { category: 'warning', scope: 'market', use: 'context' },
    calendar: { category: 'timing_risk', scope: 'schedule', use: 'timing', fact_ids: ['event'] },
    forming: { category: 'provisional', scope: 'overall', use: 'context', context_ids: ['forming'] },
    challenge: { category: 'limitations', scope: 'market', use: 'context', context_ids: ['counterargument'] },
  } }
  const facts = [{ id: 'score', role: 'supports', text: 'Rising score.' },
    { id: 'zone', role: 'conflicts', text: 'Rejection at resistance.' },
    { id: 'event', role: 'context', text: 'Calendar at cutoff.' }]
  const snapshot = { catalog: { facts } }
  const item = { explanation: 'The level challenged the setup.', fact_ids: ['zone'] }
  const review = { result: {
    overall_assessment: { verdict: 'mixed', explanation: 'Readings disagree.', fact_ids: ['score', 'zone'], context_ids: ['counterargument'] },
    independent_review: { perspective: item, counterargument: item, blind_spots: [item], check_id: null },
  } }
  if (trade) Object.assign(snapshot, { trade: { direction: 'long' }, evidence_classification: saved })
  else review.score_context = { evidence_classification: saved, full: {}, custom: {} }
  return { review, snapshot, saved }
}

test('evidence follows the active guide, retains every record once and preserves citation namespaces', () => {
  for (const trade of [true, false]) {
    const { review, snapshot, saved } = sample(trade)
    const all = { category: 'reference', scope: 'all', use: 'context' }
    const market = { ...all, scope: 'market' }
    Object.assign(saved.groups, {
      premise: all, plan: { ...all, fact_ids: ['levels'] },
      momentum: { ...all, fact_ids: ['momentum'] },
      score_history: { ...all, fact_ids: ['changes'] },
      news: { ...market, context_ids: ['news'] },
      timeframes: { ...market, context_ids: ['daily'] },
    })
    const data = {
      facts: [...snapshot.catalog.facts, ...['levels', 'momentum', 'changes', 'unknown'].map(id => ({ id, text: 'Zone reaction' }))],
      conditions: [{ id: 'W1', zone_id: 'Z1', kind: 'watch', text: 'Watch the next close.' }],
      premise_evidence: trade ? [{ id: 'P1', text: 'Near entry', kind: 'entry_zone_proximity' }] : [],
      market_context: { daily: {}, news: { reports: [{ id: 'score', title: 'Release' }] } },
      forming_candle: {}, limitations: ['Partial history.'],
    }
    review.result.watch_conditions = ['W1']
    review.result.independent_review.news_read = { fact_ids: ['score'] }
    const before = structuredClone({ review, snapshot, data })
    for (const tab of ['strategy', 'market', 'overall']) {
      const rows = inputRows(data, review.result, tab)
      const sections = evidenceSections(rows, review, snapshot, tab, null)
      const guide = reviewInputGuide(review, snapshot, tab, null)
      assert.deepEqual(sections.slice(0, -1).map(s => s.role), guide.sections.map(s => s.role))
      const items = sections.flatMap(s => s.items)
      const ids = list => list.map(r => [r.group, r.id, r.here].join('/')).sort()
      assert.deepEqual(ids(items), ids(rows))
      const section = id => items.find(row => row.id === id).section
      assert.equal(section('unknown'), 'Additional evidence')
      assert.equal(section('event'), tab === 'market' ? 'Additional evidence' : tab === 'overall' ? 'Timing' : 'Event timing')
      assert.equal(section('forming'), tab === 'overall' ? 'Context' : 'Additional evidence')
      if (tab === 'strategy') {
        assert.equal(section('changes'), trade ? 'Changes since entry' : 'Strategy evidence')
        assert.equal(section('momentum'), trade ? 'Strategy alignment' : 'Strategy evidence')
        assert.equal(section('zone'), trade ? 'Price action' : 'Zone confirmation')
        assert.equal(section('W1'), section('zone'))
        assert.equal(section('levels'), trade ? 'Entry premise & levels' : 'Setup notes & plan')
        if (trade) assert.equal(section('P1'), section('levels'))
        assert.equal(section('news'), 'Additional evidence')
        assert.deepEqual(filterInputs(items, section('zone'), 'conditions', 'here').map(r => r.id), ['W1'])
      } else if (tab === 'market') {
        assert.equal(section('daily'), 'Market direction')
        assert.equal(section('zone'), 'Strategy & zones')
        assert.equal(section('levels'), 'Premise & risks')
        assert.equal(items.find(r => r.group === 'reports').section, 'Market conditions')
        assert.deepEqual(filterInputs(items, 'score', 'reports', 'here').map(r => r.id), ['score'])
        assert.equal(items.find(r => r.group === 'facts' && r.id === 'score').here, false)
      }
    }
    assert.deepEqual({ review, snapshot, data }, before)
  }
})

test('the guide groups only the active assessment’s inputs and links to its own available pages', () => {
  for (const trade of [true, false]) {
    const { review, snapshot } = sample(trade)
    if (trade) snapshot.evidence_classification.groups.premise = {
      category: 'premise_evaluation', scope: 'all', use: 'context',
    }
    const pages = ['overall', 'strategy', 'market'].map(type => ({ type, items: [
      { sourceId: 'factors', id: type + '-factors' },
      { sourceId: 'context', id: type + '-context' },
      ...(type === 'strategy' && trade ? [{ id: 'premise' }] : []),
      { sourceId: trade ? 'changes' : 'range', id: type + '-history' },
    ] }))
    for (const tab of ['overall', 'strategy', 'market']) {
      const { sections, glossary } = reviewInputGuide(review, snapshot, tab, null, pages)
      const expected = tab === 'overall' ? ['Signal', 'Context', 'Timing']
        : tab === 'market' ? ['Market direction', 'Strategy & zones', 'Premise & risks']
          : trade ? ['Strategy alignment', 'Changes since entry', 'Price action', 'Entry premise & levels', 'Event timing']
            : ['Strategy evidence', 'Zone confirmation', 'Setup notes & plan', 'Event timing']
      assert.deepEqual(sections.map(s => s.role), expected)
      assert.ok(glossary.every(([name, text]) => name && text))
      const items = sections.flatMap(s => s.items)
      assert.ok(sections.every(s => s.items.every(row => row.role === s.role)))
      assert.equal(items.find(row => row.topic === 'Four factors').page.id, tab + '-factors')
      assert.equal(items.find(row => row.topic === 'Score history').page.id, tab + '-history')
      assert.equal(items.find(row => row.topic === 'Zone reactions').page, undefined)
      if (trade) assert.equal(items.find(row => row.topic === 'Trade premise').page.id,
        tab === 'strategy' ? 'premise' : tab + '-context')
      assert.equal(items.some(row => row.topic === 'Forming H4 candle'), tab === 'overall')
      assert.equal(glossary.some(([name]) => name === 'Timing risk'), tab !== 'market')
    }
  }
})

test('the personal and independent guides use every saved in-scope topic once and explain its local role', () => {
  for (const trade of [false, true]) {
    const { review, snapshot, saved } = sample(trade)
    const context = { category: 'market_condition', scope: 'market', use: 'context' }
    const all = { ...context, scope: 'all' }
    Object.assign(saved.groups, {
      premise: all, plan: all, price: all, zone_history: all, other: all, momentum: all,
      structure: context, swing_detail: context, bos: context, timeframes: context,
      range: context, volatility: context, news: context,
    })
    if (trade) {
      saved.groups.entry = all
      snapshot.catalog.readout = { strategy_alignment: 'supported', hold_closes: 5,
        price_action: { status: 'opposes', matches: [] }, factor_history: [] }
    }
    const before = structuredClone({ review, snapshot })
    for (const tab of ['strategy', 'market']) {
      const guide = reviewInputGuide(review, snapshot, tab, null)
      const rows = guide.sections.flatMap(section => section.items)
      assert.deepEqual(rows.map(row => row.topic).sort(), guideTable(review, snapshot, tab).rows.map(row => row.topic).sort())
      assert.ok(rows.every(row => row.usage.label && row.usage.text && !row.impact))
      const named = Object.fromEntries(rows.map(row => [row.topic, row]))
      assert.equal(named['Four factors'].factors.length, 4)
      assert.equal(named['Score history'].usage.label, 'Persistence')
      assert.equal(named['Zone history'].usage.label, 'Prior visits')
      assert.equal(named['Forming H4 candle'], undefined)
      if (tab === 'market') {
        assert.deepEqual(guide.sections.map(s => s.role), ['Market direction', 'Market conditions', 'Strategy & zones', 'Premise & risks'])
        assert.equal(named['Scheduled events'], undefined)
        assert.equal(named['Official releases'].role, 'Market conditions')
        assert.equal(named['Four factors'].usage.label, 'Cross-check')
        assert.equal(named['Counterargument & blind spots'].usage.label, 'Challenge')
        assert.equal(named['Zone reactions'].role, 'Strategy & zones')
        assert.equal(named['Change of character'].role, 'Market direction')
      } else {
        assert.equal(named['Scheduled events'].usage.label, 'Timing only')
        assert.equal(named['Official releases'], undefined)
        assert.equal(named['Zone reactions'].role, trade ? 'Price action' : 'Zone confirmation')
        assert.equal(named['Four factors'].usage.label, trade ? 'Alignment' : 'Direction')
        assert.equal(named['Score history'].role, trade ? 'Changes since entry' : 'Strategy evidence')
        if (trade) {
          assert.equal(named['Four factors'].usage.detail, 'Favors your long')
          assert.equal(named['Zone reactions'].usage.detail, 'Conflicts with your direction')
          assert.equal(named['Initial levels'].role, 'Entry premise & levels')
        } else assert.equal(named['Trade plan'].role, 'Setup notes & plan')
      }
    }
    assert.deepEqual({ review, snapshot }, before)
  }
})

test('individual guides keep entry-only, missing and legacy trade readings distinct', () => {
  const { review, snapshot, saved } = sample(true)
  delete saved.groups.zone_reaction
  delete saved.groups.calendar
  const guide = () => reviewInputGuide(review, snapshot, 'strategy', null, [], true)
  const factors = () => guide().sections[0].items[0]
  assert.equal(factors().usage.label, 'AI review')
  assert.equal(guide().canCompare, false)
  snapshot.catalog.readout = { strategy_alignment: 'supported', hold_closes: 0, factor_history: [],
    price_action: { status: 'awaiting_close', matches: [] } }
  assert.equal(factors().usage.label, 'Entry only')
  assert.equal(factors().usage.detail, 'No new H4 close since entry')
  assert.equal(guide().sections.find(s => s.role === 'Price action').empty, 'Awaiting an in-trade close')
  assert.match(guide().sections.at(-1).empty, /No event schedule/)
  snapshot.catalog.readout.hold_closes = 2
  snapshot.catalog.readout.strategy_alignment = 'insufficient_evidence'
  snapshot.covers_latest_close = false
  assert.equal(factors().usage.label, 'Unavailable')
  assert.match(factors().usage.text, /cannot replace it/)
  snapshot.catalog.readout.strategy_alignment = 'supported'
  assert.equal(factors().usage.detail, 'Insufficient evidence')
  delete snapshot.evidence_classification
  delete snapshot.catalog.readout
  snapshot.version = 'trade_coach_evidence_v1'
  const legacy = guide().sections.flatMap(s => s.items)
  assert.match(legacy.find(r => r.topic === 'Trade alignment').description, /earlier review/)
  assert.ok(legacy.every(row => !row.description.includes('sets alignment')))
})

test('only a verified weighted Overall shows the allocation and weighted periods', () => {
  for (const trade of [true, false]) {
    const { review, snapshot } = sample(trade)
    const source = trade ? snapshot : review.score_context
    source.weighting = { version: 1, components: [
      { key: 'latest', weight: 55, points: 10 }, { key: 'zones', weight: 15, points: 0 },
      { key: 'structure', weight: 15, points: null }, { key: 'persistence', weight: 5, points: null },
      { key: 'daily', weight: 7, points: 7 }, { key: 'weekly', weight: 3, points: null },
    ], verdict: 'mixed' }
    const overall = { weighting: source.weighting, verdict: 'mixed' }
    const guide = (tab, result) => reviewInputGuide(review, snapshot, tab, result)
    const current = guide('overall', overall)
    assert.deepEqual(current.method.weights.map(group => group.max), [55, 20, 15, 10])
    assert.equal(current.method.weights[1].points, null)
    assert.equal(current.method.weights[2].points, 0)
    assert.equal(current.method.weights[3].partial, true)
    const weighted = input => input.sections.some(s => s.items.some(row => row.topic === 'Weighted periods'))
    assert.ok(weighted(current))
    const limited = { weighting: { limitation: 'missing_latest' } }
    for (const item of [guide('overall', null), guide('overall', limited), guide('overall', { label: 'Earlier' }),
      guide('strategy', overall), guide('market', overall)]) {
      assert.equal(item.method.weights, undefined)
      assert.equal(weighted(item), false)
    }
  }
})

test('guide introductions distinguish a setup, independent AI review, trade alignment and pending entry', () => {
  const { review, snapshot } = sample(false)
  const method = tab => reviewInputGuide(review, snapshot, tab, null).method
  assert.equal(method('strategy').source, 'AI assessment')
  assert.match(method('market').text, /no separate points/)
  snapshot.trade = { direction: 'short' }
  snapshot.catalog.readout = { strategy_alignment: 'supported', factor_history: [], hold_closes: 2,
    price_action: { matches: [], status: 'opposes' } }
  assert.match(method('strategy').text, /negative net supports your short/)
  snapshot.catalog.readout.hold_closes = 0
  assert.match(method('strategy').text, /entry score is the reference/)
  assert.deepEqual(reviewInputGuide(review, snapshot, 'strategy', null).glossary, [])
})

test('both assessment guides show saved purposes separately from use and keep classes when filtered', () => {
  for (const trade of [false, true]) {
    const { review, snapshot } = sample(trade)
    const rows = assessmentInputs(review, snapshot)
    const find = topic => rows.find(row => row[0] === topic).slice(2)
    assert.deepEqual(find('Score history'), [['Context', 'Context', 'Context'], 'Primary signal'])
    assert.deepEqual(find('Change of character'), [['—', 'Context', 'Context'], 'Warning'])
    assert.deepEqual(find('Scheduled events'), [['Timing', '—', 'Timing'], 'Timing risk'])
    assert.deepEqual(find('Forming H4 candle'), [['—', '—', 'Context'], 'Provisional'])
    assert.ok(!rows.some(([title]) => title === 'Trade plan' || title === 'Break of structure'))
    assert.ok(guideRows(rows, 1).every(row => row[3] && !['Timing risk', 'Provisional'].includes(row[3])))
    assert.ok(guideRows(rows, 2).some(row => row[3] === 'Provisional'))
  }
})

test('Overall shows one role per input and keeps the strategy and market guides separate', () => {
  for (const trade of [false, true]) {
    const { review, snapshot } = sample(trade)
    const source = trade ? snapshot : review.score_context
    source.weighting = { version: 1 }
    const guide = assessment => guideTable(review, snapshot, assessment)
    const { rows, legend } = guide('overall')
    const roles = Object.fromEntries(rows.map(row => [row.topic, row.role]))
    assert.equal(roles['Weighted periods'], 'Signal')
    assert.equal(roles['Forming H4 candle'], 'Context')
    assert.equal(roles['Scheduled events'], 'Timing')
    assert.equal(roles['Change of character'], 'Context')
    assert.deepEqual(legend.map(([role]) => role), ['Signal', 'Context', 'Timing'])
    for (const tab of ['strategy', 'market']) {
      const topics = guide(tab).rows.map(row => row.topic)
      assert.ok(!topics.includes('Weighted periods') && !topics.includes('Forming H4 candle'))
      assert.equal(topics.includes('Scheduled events'), tab === 'strategy')
      assert.equal(topics.includes('Change of character'), tab === 'market')
    }
  }
})

test('Overall finds its own inputs in earlier reviews without an independent perspective', () => {
  const review = { result: { overall_assessment: {} } }
  for (const snapshot of [{}, { trade: {} }]) {
    const { rows } = guideTable(review, snapshot, 'overall')
    assert.equal(rows.find(row => row.topic === 'Scheduled events').role, 'Timing')
    assert.equal(guideTable(review, snapshot, 'market').rows.length, 0)
    assert.equal(guideTable({ result: {} }, snapshot, 'overall').rows.length, 0)
  }
})

test('trade and setup guides nest four saved rules and keep momentum’s own filtered role', () => {
  for (const trade of [false, true]) {
    const { review, snapshot, saved } = sample(trade)
    saved.groups.momentum = { category: 'supporting_evidence', scope: 'all', use: 'context' }
    const rules = { factors: [
      { id: 'momentum', name: 'Momentum direction and pace', points: 1 },
      { id: 'ema_sma', points: 2 },
      { id: 'rsi_extreme', name: 'Saved RSI', bullish: 'At or below 40.', bearish: 'At or above 60.', points: 1 },
      { id: 'two_closes_ema', points: 1 },
    ] }
    if (trade) snapshot.rule_set = rules
    else snapshot.rule_evaluation = { rule_set: rules }
    for (const selected of ['strategy', 'market', 'overall']) {
      const { rows } = guideTable(review, snapshot, selected)
      assert.ok(!rows.some(row => row.topic === 'Momentum'))
      const parent = rows.find(row => row.topic === 'Four factors')
      assert.equal(parent.role, 'Signal')
      assert.equal(parent.category, 'Primary signal')
      assert.deepEqual(parent.factors.map(f => f.id), ['two_closes_ema', 'ema_sma', 'rsi_extreme', 'momentum'])
      assert.deepEqual(parent.factors.map(f => f.points), [1, 2, 1, 1])
      assert.equal(parent.factors[2].name, 'Saved RSI')
      assert.equal(parent.factors[2].bullish, 'At or below 40.')
      assert.equal(parent.factors[2].bearish, 'At or above 60.')
      assert.equal(parent.factors[3].evidence.role, 'Context')
      assert.equal(parent.factors[3].evidence.category, 'Supporting evidence')
      assert.ok(parent.factors.slice(0, 3).every(f => !f.evidence))
    }
  }
})

test('the selected assessment controls whether the nested momentum evidence is available', () => {
  const { review, snapshot, saved } = sample(false)
  saved.groups.momentum = { category: 'supporting_evidence', scope: 'market', use: 'signal' }
  const evidence = selected => guideTable(review, snapshot, selected).rows[0].factors[3].evidence
  assert.equal(evidence('strategy'), undefined)
  assert.equal(evidence('market').role, 'Signal')
  assert.equal(evidence('overall').role, 'Signal')
})

test('older reviews show the four names without borrowing current rules or classifications', () => {
  for (const snapshot of [{}, { trade: {}, rule_set: { factors: [{ id: 'ema_sma', points: 1 }] } }]) {
    const { rows } = guideTable({ result: {} }, snapshot, 'strategy')
    const parent = rows.find(row => row.topic === 'Four factors')
    assert.deepEqual(parent.factors.map(f => f.name), ['Two closes vs EMA20', 'EMA20 vs SMA190', 'RSI14', 'Squeeze Momentum'])
    assert.equal(parent.factors[1].points, snapshot.trade ? 1 : undefined)
    assert.ok(parent.factors.every(f => !f.bullish && !f.bearish && !f.evidence))
  }
})

test('confirmation can oppose a long and only cited evidence gets a verdict label', () => {
  for (const trade of [false, true]) {
    const { review, snapshot } = sample(trade)
    const groups = verdictGroups(overallEvidence(review, snapshot), 'long')
    assert.equal(groups.supports[0].category, 'Primary signal')
    assert.equal(groups.conflicts[0].category, 'Confirmation')
    assert.deepEqual(groups.context.map(row => row.category), ['Limitations'])
  }
})

test('IDs stay local to the selected review and legacy or malformed records get no invented class', () => {
  const { review, snapshot, saved } = sample(false)
  const other = structuredClone(review)
  other.score_context.evidence_classification.groups.zone_reaction.category = 'supporting_evidence'
  assert.equal(savedClassification(other, snapshot).facts.get('zone'), 'Supporting evidence')
  assert.equal(savedClassification(review, snapshot).facts.get('zone'), 'Confirmation')
  saved.groups.strategy.fact_ids.push('zone')
  assert.equal(savedClassification(review, snapshot), null)
  delete review.score_context.evidence_classification
  assert.ok(assessmentInputs(review, snapshot).every(row => row.length === 3))
  assert.equal(verdictGroups(overallEvidence(review, snapshot), 'long').conflicts[0].category, undefined)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { overallEvidence, strategyCitations } from '../src/assessmentInputs.js'
import { componentReading, savedWeighting, signedPoints } from '../src/assessmentWeighting.js'
import { overallTree } from '../src/overallTree.js'
import { decisionModel, strategyMethod } from '../src/reviewDecision.js'
import { reviewInputGuide } from '../src/reviewInputGuide.js'
import { evidenceSections } from '../src/reviewEvidenceSections.js'
import { inputRows } from '../src/reviewInputData.js'
import { timelineView } from '../src/timelineRoles.js'

const close = '2026-10-20T21:00:00Z'
const open = '2026-10-20T17:00:00Z'

function example(trade = false) {
  const note = { explanation: 'The latest close is supportive.', fact_ids: ['F1'] }
  const review = { prompt_version: 'review_v16_weighting', result: {
    independent_review: { perspective: note, counterargument: note, blind_spots: [note], check_id: null },
    overall_assessment: { ...note, context_ids: ['counterargument'], verdict: 'strongly_supported' },
  } }
  const snapshot = { data_through: close, cutoff_at: close, catalog: { facts: [{ id: 'F1', text: 'Latest H4', role: 'supports' }] } }
  const weighting = { version: 1, through: close, side: 'long', max_points: 5, coverage: 75,
    score: 70, verdict: 'strongly_supported', limitation: null, components: [
      { key: 'latest', weight: 55, points: 55, candle_count: 1, start: open, end: close, net_score: 5 },
      ...(trade ? ['earlier_trade'] : ['earlier_custom', 'before_custom']).map(key => ({ key, weight: 0, points: null, candle_count: 0 })),
      { key: 'structure', weight: 15, points: 15, direction: 'rising' },
      { key: 'persistence', weight: 5, points: 0, strength: 'emerging', confirmed_bars_ago: 2 },
      { key: 'zones', weight: 15, points: null }, { key: 'daily', weight: 7, points: null },
      { key: 'weekly', weight: 3, points: null },
    ] }
  if (trade) Object.assign(snapshot, { trade: { direction: 'long' }, weighting })
  else {
    snapshot.entry = { direction: 'long' }
    review.score_context = { weighting }
  }
  return { review, snapshot, weighting }
}

function savedTimeline(trade) {
  const { review, snapshot, weighting } = example(trade)
  const bar = { open_time: open, close_time: close, open: 1, high: 2, low: 1, close: 1.5 }
  snapshot.source_candles = [bar]
  review.result.independent_review.market_read = 'Saved market evidence'
  const context = trade ? snapshot : review.score_context
  context.market_context = { version: 'review_context_v1', through: close,
    structure: { bars: 1, highs: [], lows: [], direction: 'rising' }, daily: { periods: [] }, weekly: { periods: [] } }
  if (trade) {
    snapshot.trade.entry_at = open
    snapshot.latest = bar
    snapshot.covers_latest_close = true
    snapshot.full_trade = { candles: [bar], summary: { complete: true, candle_count: 1 } }
  } else {
    const period = { start: open, end: close, candle_count: 1, complete: true }
    Object.assign(context, { full: period, custom: period, session: period, latest: period })
  }
  const view = (type = 'overall') => timelineView(review, snapshot, type, overallEvidence(review, snapshot))
  return { review, snapshot, weighting, context, view }
}

test('each timeline uses only its own scoring roles across identical saved H4 windows', () => {
  for (const trade of [true, false]) {
    const { view } = savedTimeline(trade)
    const roles = type => Object.fromEntries(view(type).rows.map(row => [row.id, row.role]))
    const averages = trade ? { hold: 'Reference' } : { full: 'Reference', custom: 'Reference', session: 'Reference' }
    assert.deepEqual(roles('overall'), { ...averages, latest: 'Scored', structure: 'Scored' })
    assert.deepEqual(roles('market'), { ...averages, latest: 'Reference', structure: 'Context' })
    assert.deepEqual(roles('strategy'), { ...averages, latest: 'Reference' })
    const { weighted } = view('overall')
    assert.deepEqual(weighted.periods.map(p => [p.id, p.part.weight]), [['latest', 55]])
    assert.equal(weighted.empty.length, trade ? 1 : 2)
    assert.equal(view('market').preferred, 'structure')
    assert.ok(!view('market').legend.some(([role]) => role === 'Scored'))
    if (!trade) assert.equal(view('strategy').preferred, 'custom')
  }
})

test('zero-point structure still counts, while missing, mismatched and unverified evidence stays unscored', () => {
  for (const trade of [true, false]) {
    const { view, weighting, context, review } = savedTimeline(trade)
    const scored = () => view().rows.filter(row => row.role === 'Scored').map(row => row.id)
    const part = key => weighting.components.find(item => item.key === key)
    part('structure').points = 0
    weighting.score = 55
    weighting.verdict = review.result.overall_assessment.verdict = 'supported'
    assert.deepEqual(scored(), ['latest', 'structure'])
    part('structure').points = part('persistence').points = null
    weighting.coverage = 55
    assert.deepEqual(scored(), ['latest'])
    part('latest').start = '2026-10-20T16:00:00Z'
    assert.deepEqual(scored(), [])
    part('latest').start = open
    weighting.side = 'short'
    assert.deepEqual(scored(), [])
    assert.equal(view().weighted, null)
    delete context.weighting
    review.prompt_version = 'review_v15_classification'
    assert.deepEqual(scored(), [])
    assert.match(view().intro, /no numerical weighting/)
    assert.equal(view().weighted, null)
  }
})

test('a verified latest reaction is flagged separately from its zone history and only in Overall', () => {
  for (const trade of [true, false]) {
    const { snapshot, weighting, view, context } = savedTimeline(trade)
    const zone = { id: 'Z1', kind: 'support', label: 'Floor', history: { coverage_start: open, coverage_end: close },
      patterns: { status: 'covered', windows: {} } }
    const event = { id: 'E1', kind: 'rejection', direction: 'bullish', close_time: close }
    snapshot.zones = [zone]
    snapshot.catalog.facts.push({ id: 'Z', role: 'supports',
      evidence: { [trade ? 'zone_id' : 'pattern_zone_id']: zone.id, pattern_event: event } })
    if (trade) {
      snapshot.catalog.facts.push({ id: 'H', evidence: { zone } })
      snapshot.catalog.readout = { hold_closes: 1, price_action: { status: 'supports', matches: [
        { zone_id: zone.id, event_id: event.id, kind: event.kind, direction: event.direction },
      ] } }
    } else context.zone_reviews = { Z1: zone }
    const part = weighting.components.find(item => item.key === 'zones')
    Object.assign(part, { points: 12, event: 'rejection', fact_ids: ['Z'] })
    weighting.score += 12
    weighting.coverage += 15
    const history = type => view(type).rows.find(row => row.id === 'zone-Z1')
    assert.equal(history().role, 'Context')
    assert.equal(history().scoredReaction, true)
    assert.ok(!history('market').scoredReaction && !history('strategy').scoredReaction)
    part.fact_ids.push('unverified')
    assert.ok(!history().scoredReaction)
  }
})

test('the setup method and examples use its own label and its selected range, independently of Overall', () => {
  const { review, snapshot } = example()
  Object.assign(review.result, { assessment: 'mixed', supporting_facts: ['F1', 'F1', 'Z1', 'missing'], conflicting_facts: ['Z1'] })
  review.score_context.facts = [{ id: 'Z1', role: 'conflicts', text: 'Range conflict.' }]
  assert.equal(strategyMethod(review, snapshot).label, 'Mixed evidence')
  assert.equal(strategyMethod(review, snapshot).source, 'AI assessment')
  const citations = strategyCitations(review, snapshot)
  assert.deepEqual(citations.supporting.map(f => f.id), ['F1'])
  assert.deepEqual(citations.conflicting.map(f => f.text), ['Range conflict.'])
  review.score_context.facts = []
  assert.deepEqual(strategyCitations(review, snapshot).conflicting, [])
  assert.equal(strategyMethod(review, snapshot).label, 'Mixed evidence')
})

test('trade method distinguishes Python alignment, price action, pending evidence and the early AI format', () => {
  const { review, snapshot } = example(true)
  review.result.assessment = 'supported'
  assert.equal(strategyMethod(review, snapshot).source, 'Earlier AI assessment')
  snapshot.trade.direction = 'short'
  snapshot.version = 'trade_coach_evidence_v8'
  assert.equal(strategyMethod(review, snapshot).label, 'Unavailable')
  const readout = { strategy_alignment: 'supported', hold_closes: 3, factor_history: [],
    price_action: { status: 'opposes', matches: [] } }
  snapshot.catalog.readout = readout
  const method = strategyMethod(review, snapshot)
  assert.equal(method.label, 'Favors your short')
  assert.match(method.rule, /negative net supports your short/)
  assert.match(method.priceAction, /Conflicts/)
  readout.hold_closes = 0
  review.result.assessment = 'no_new_close'
  assert.equal(strategyMethod(review, snapshot).label, 'No new H4 close since entry')
  readout.hold_closes = 3
  readout.strategy_alignment = review.result.assessment = 'insufficient_evidence'
  snapshot.covers_latest_close = false
  assert.match(strategyMethod(review, snapshot).rule, /unavailable/)
})

test('setup and trade headlines use the frozen side-relative score and show partial coverage', () => {
  for (const trade of [true, false]) {
    const { review, snapshot, weighting } = example(trade)
    const result = overallEvidence(review, snapshot)
    assert.equal(result.label, 'Strongly supported · +70/100')
    assert.equal(result.tone, 'supported')
    assert.equal(result.weighting.coverage, 75)
    assert.equal(savedWeighting(review, snapshot), weighting)
    assert.equal(signedPoints(null), '—')
    assert.equal(signedPoints(0), '0')
  }
})

test('wrong side, version, verdict, totals and future closes never display as verified alignment', () => {
  for (const change of [
    w => { w.side = 'short' }, w => { w.score = 99 }, w => { w.version = 7 },
    w => { w.verdict = 'neutral' }, w => { w.components[0].end = '2027-02-01T00:00:00Z' },
    w => { w.components.pop() }, w => { w.coverage = 100 }, w => { w.components[0].points = null },
  ]) {
    const { review, snapshot, weighting } = example()
    change(weighting)
    assert.equal(overallEvidence(review, snapshot), null)
  }
})

test('pending trades and older qualitative reviews have no invented score', () => {
  const { review, snapshot, weighting } = example(true)
  Object.assign(weighting, { components: [], score: null, coverage: 0, verdict: 'insufficient_evidence', limitation: 'no_new_close' })
  snapshot.catalog.readout = { hold_closes: 0 }
  review.result.overall_assessment.verdict = weighting.verdict
  assert.equal(overallEvidence(review, snapshot).label, 'Awaiting H4 close')
  assert.equal(decisionModel(review, snapshot, overallEvidence(review, snapshot)).kind, 'limited')
  assert.equal(inputGuideFor({ review, snapshot }, 'overall').showImpact, false)
  delete snapshot.weighting
  assert.equal(overallEvidence(review, snapshot), null)
  review.prompt_version = 'trade_coach_v15_classification'
  assert.equal(overallEvidence(review, snapshot).weighting, null)
  assert.equal(decisionModel(review, snapshot, overallEvidence(review, snapshot)).kind, 'qualitative')
  assert.equal(inputGuideFor({ review, snapshot }, 'market').showImpact, false)
})

function comparison(trade) {
  const saved = example(trade)
  saved.review.prompt_version = 'review_v17_overrides'
  saved.weighting.overrides = {
    version: 1, one_step: 'supported', final_verdict: 'mixed', severity: 'cap', triggers: ['critical_zone'],
    recent: [{ close_time: close, net_score: 5 }],
    critical_zones: [{ id: 'Z1', status: 'broken', broken_at: close }],
  }
  Object.assign(saved.review.result.overall_assessment, { verdict: 'mixed', second_opinion: {
    would_downgrade: true, explanation: 'Support broke.', fact_ids: [], context_ids: [], rule_ids: ['critical_zone'],
  } })
  return saved
}

function decision({ review, snapshot }) {
  return decisionModel(review, snapshot, overallEvidence(review, snapshot))
}

function inputGuideFor({ review, snapshot }, tab, compareOverall = false) {
  const source = snapshot.trade ? snapshot : review.score_context
  const signal = { category: 'primary_signal', scope: 'all', use: 'signal' }
  const context = { category: 'market_condition', scope: 'market', use: 'context' }
  source.evidence_classification = { version: 1, groups: {
    strategy: signal, score_history: { ...context, scope: 'all' },
    zone_history: { ...context, scope: 'all' }, zone_reaction: { ...signal, category: 'confirmation' },
    structure: { ...signal, scope: 'market' }, timeframes: { ...signal, scope: 'market' },
    swing_detail: context, choch: { ...context, category: 'warning' }, bos: context,
    volatility: context, range: context, forming: { ...context, scope: 'overall', category: 'provisional' },
    calendar: { scope: 'schedule', use: 'timing', category: 'timing_risk' },
  } }
  const guide = reviewInputGuide(review, snapshot, tab, overallEvidence(review, snapshot), [], compareOverall)
  const rows = Object.fromEntries(guide.sections.flatMap(s => s.items.map(row => [row.topic, row])))
  return { ...guide, rows }
}

test('weighted evidence separates selected zone reactions, overlapping averages and triggered rules', () => {
  for (const trade of [true, false]) {
    const saved = comparison(trade)
    const { review, snapshot, weighting } = saved
    const guide = inputGuideFor(saved, 'overall')
    const { groups } = (trade ? snapshot : review.score_context).evidence_classification
    groups.strategy.fact_ids = ['F1', 'average']
    groups.zone_reaction.fact_ids = ['strong', 'weak']
    groups.calendar.fact_ids = ['event']
    groups.swing_detail = { ...groups.swing_detail, context_ids: ['structure_detail'] }
    groups.challenge = { category: 'limitations', scope: 'market', use: 'context', context_ids: ['counterargument'] }
    const zones = weighting.components.find(c => c.key === 'zones')
    Object.assign(zones, { fact_ids: ['strong'], points: 15, event: 'retest_held' })
    weighting.coverage += 15
    weighting.score += 15
    const data = { weighting, overall_basis: { context_roles: { structure_detail: 'context' } },
      facts: [...snapshot.catalog.facts, { id: 'average', evidence: { score_window: 'full' }, text: 'Average' },
        ...['strong', 'weak', 'event'].map(id => ({ id, text: id }))] }
    const rows = inputRows(data, review.result, 'overall')
    const overall = overallEvidence(review, snapshot)
    const sections = evidenceSections(rows, review, snapshot, 'overall', overall)
    assert.deepEqual(sections.map(s => s.role), guide.sections.map(s => s.role))
    const ids = sections.map(s => s.items.map(r => r.id))
    assert.deepEqual(ids, [['F1', 'strong', 'structure_detail'], ['critical_zone'], ['counterargument', 'average', 'weak'], ['event']])
    assert.ok(sections[1].items[0].here)
    for (const tab of ['strategy', 'market']) {
      const list = evidenceSections(inputRows(data, review.result, tab), review, snapshot, tab, overall)
      assert.equal(list.flatMap(s => s.items).find(r => r.id === 'critical_zone').section, 'Additional evidence')
    }
    assert.ok(!evidenceSections(rows, review, snapshot, 'overall', null).some(s => s.role === 'Scoring inputs'))
  }
})

test('empty override evidence distinguishes older assessments from completed checks without matches', () => {
  for (const trade of [true, false]) {
    const { review, snapshot, weighting } = example(trade)
    const section = () => evidenceSections([], review, snapshot, 'overall', overallEvidence(review, snapshot))
      .find(group => group.role === 'Conditional overrides')
    assert.match(section().empty, /no saved override checks/)
    weighting.overrides = { version: 1, recent: [{ close_time: close, net_score: 5 }], critical_zones: [],
      severity: 'none', triggers: [], one_step: 'supported', final_verdict: weighting.verdict }
    assert.match(section().empty, /No override rule triggered/)
  }
})

test('trade and setup guides show Overall effects separately from each tab’s interpretation roles', () => {
  for (const trade of [false, true]) {
    const saved = comparison(trade)
    for (const tab of ['overall', 'strategy', 'market']) {
      const { rows, showImpact, hasOverrides } = inputGuideFor(saved, tab, true)
      assert.ok(showImpact && hasOverrides)
      assert.deepEqual(rows['Four factors'].impact, tab === 'overall' ? ['score'] : ['score', 'override'])
      assert.deepEqual(rows['Recent H4 scores']?.impact, tab === 'overall' ? ['override'] : undefined)
      assert.deepEqual(rows['Weighted periods']?.impact, tab === 'overall' ? ['score'] : undefined)
      assert.deepEqual(rows['Critical zones'].impact, ['override'])
      assert.match(rows['Critical zones'].description, /below critical support/)
      assert.deepEqual(rows['Zone history'].impact, ['ai'])
      assert.deepEqual(rows['Score history'].impact, ['ai'])
      assert.deepEqual(rows['Zone reactions'].impact, ['missing'])
      assert.deepEqual(rows['Scheduled events']?.impact, tab === 'market' ? undefined : ['ai'])
      assert.deepEqual(rows['Forming H4 candle']?.impact, tab === 'overall' ? ['ai'] : undefined)
      if (tab === 'strategy') continue
      assert.deepEqual(rows['H4 structure'].impact, ['score'])
      assert.deepEqual(rows['Swing context'].impact, ['score'])
      assert.deepEqual(rows['Change of character'].impact, ['override'])
      for (const topic of ['Break of structure', 'Consolidation check', 'Volatility']) {
        assert.deepEqual(rows[topic].impact, ['ai'])
      }
    }
  }
})

test('an override check can be present without a trigger, and a short checks critical resistance', () => {
  const saved = comparison(true)
  saved.snapshot.trade.direction = 'short'
  saved.weighting.side = 'short'
  saved.weighting.components[0].net_score = -5
  saved.weighting.overrides.recent[0].net_score = -5
  saved.review.result.overall_assessment.verdict = 'strongly_supported'
  delete saved.review.result.overall_assessment.second_opinion
  Object.assign(saved.weighting.overrides, { final_verdict: 'strongly_supported', severity: 'none',
    triggers: [], critical_zones: [{ id: 'Z1', status: 'intact' }] })
  const { rows } = inputGuideFor(saved, 'overall')
  assert.deepEqual(rows['Four factors'].impact, ['score'])
  assert.deepEqual(rows['Recent H4 scores'].impact, ['override'])
  assert.deepEqual(rows['Critical zones'].impact, ['override'])
  assert.match(rows['Critical zones'].description, /above critical resistance/)
  assert.match(rows['Critical zones'].tips.override.text, /above critical resistance.*below the lower edge/)
  assert.match(rows['Critical zones'].tips.override.detail, /No matching trigger/)
  assert.match(rows['Recent H4 scores'].tips.override.text, /≥ \+2.*\n.*positive.*≥ \+3/)
  assert.match(rows['Change of character'].tips.override.text, /Bullish.*positive latest net/)
  assert.match(rows['Four factors'].tips.score.text, /negative nets add points/)
  saved.weighting.overrides.critical_zones[0].status = 'pending'
  assert.match(inputGuideFor(saved, 'overall').rows['Critical zones'].tips.override.detail, /Awaiting/)
  saved.weighting.overrides.critical_zones = []
  assert.equal(inputGuideFor(saved, 'overall').rows['Critical zones'], undefined)
})

test('impact distinguishes zero and incomplete readings and respects earlier and unverifiable reviews', () => {
  for (const trade of [false, true]) {
    const saved = example(trade)
    const { weighting } = saved
    for (const key of ['daily', 'zones']) {
      const part = weighting.components.find(c => c.key === key)
      part.points = 0
      weighting.coverage += part.weight
    }
    const { rows, hasOverrides } = inputGuideFor(saved, 'overall')
    assert.equal(hasOverrides, false)
    assert.deepEqual(rows['Four factors'].impact, ['score'])
    assert.deepEqual(rows['Change of character'].impact, ['ai'])
    assert.deepEqual(rows['Daily & weekly'].impact, ['partial'])
    assert.deepEqual(rows['Zone reactions'].impact, ['score'])
    assert.match(rows['Daily & weekly'].tips.partial.detail, /Daily direction 0 \/ 7.*Weekly direction unavailable/)
    assert.match(rows['Zone reactions'].tips.score.detail, /0 \/ 15/)
    assert.match(rows['Change of character'].tips.ai.text, /no saved override/)
    weighting.side = 'short'
    for (const tab of ['overall', 'strategy', 'market']) {
      const guide = inputGuideFor(saved, tab)
      assert.equal(guide.showImpact, false)
      assert.ok(Object.values(guide.rows).every(row => row.impact === undefined))
    }
  }
})

test('impact tips use the saved rule, side and specific input on each assessment tab', () => {
  for (const trade of [false, true]) {
    const saved = comparison(trade)
    for (const tab of ['overall', 'strategy', 'market']) {
      const { rows } = inputGuideFor(saved, tab, true)
      for (const row of Object.values(rows)) {
        for (const effect of row.impact) assert.ok(row.tips[effect].text, row.topic + ' ' + effect)
      }
      const factors = rows['Four factors'].tips
      assert.match(factors.score.text, /average H4 net ÷ 5/)
      assert.equal(factors.score.detail, 'Latest H4 +55 / 55')
      const recent = tab === 'overall' ? rows['Recent H4 scores'].tips.override : factors.override
      assert.match(recent.text, /≤ −2.*\n.*negative.*≤ −3/)
      assert.match(recent.detail, tab === 'overall' ? /Awaiting two/ : /No matching trigger/)
      assert.match(rows['Critical zones'].tips.override.text, /below critical support.*above the upper edge/)
      assert.match(rows['Critical zones'].tips.override.detail, /Matched.*Critical zone broken/)
      assert.match(rows['Zone reactions'].tips.missing.detail, /Latest zone reaction unavailable/)
      assert.match(rows['Zone reactions'].tips.missing.text, /retest ±15.*rejection ±12.*breakout ±10/)
      assert.match(rows['Score history'].tips.ai.text, trade ? /since entry/ : /custom range/)
      if (tab === 'strategy') continue
      assert.match(rows['Change of character'].tips.override.text, /Bearish.*last two H4 closes.*negative latest net/)
      assert.match(rows['H4 structure'].tips.score.text, /higher give \+15.*lower give −15/)
      assert.match(rows['Swing context'].tips.score.text, /2.5.*±5/)
      assert.match(rows.Volatility.tips.ai.text, /ATR14/)
    }
  }
})

test('only relevant rule matches appear in each input tip, even with simultaneous triggers', () => {
  const saved = comparison(false)
  saved.weighting.overrides.triggers.push('opposing_choch', 'two_closes')
  const { rows } = inputGuideFor(saved, 'overall')
  assert.equal(rows['Four factors'].tips.override, undefined)
  assert.equal(rows['Recent H4 scores'].tips.override.detail, 'Matched · Two opposing closes')
  assert.doesNotMatch(rows['Recent H4 scores'].tips.override.text, /change of character/)
  const market = inputGuideFor(saved, 'market', true)
  assert.match(market.rows['Four factors'].tips.override.detail, /Two opposing closes.*Opposing change of character/)
  assert.equal(rows['Change of character'].tips.override.detail, 'Matched · Opposing change of character')
  assert.equal(rows['Critical zones'].tips.override.detail, 'Matched · Critical zone broken')
})

test('only weighted Overall separates scoring, override checks, interpretation and timing in both readers', () => {
  for (const trade of [false, true]) {
    const saved = comparison(trade)
    const { sections, grouped } = inputGuideFor(saved, 'overall')
    assert.equal(grouped, true)
    assert.deepEqual(sections.map(s => s.role), ['Scoring inputs', 'Conditional overrides', 'Interpretive context', 'Event timing'])
    const [score, rules, context, timing] = sections.map(s => s.items)
    assert.deepEqual(score.map(row => row.topic), ['Four factors', 'Weighted periods', 'H4 structure', 'Swing context', 'Zone reactions', 'Daily & weekly'])
    assert.deepEqual(rules.map(row => row.topic), ['Recent H4 scores', 'Change of character', 'Critical zones'])
    assert.ok(score.every(row => row.impact.length === 1 && ['score', 'partial', 'missing'].includes(row.impact[0])))
    assert.ok(rules.every(row => row.impact.length === 1 && row.impact[0] === 'override'))
    assert.equal(score[0].factors.length, 4)
    assert.ok(rules.every(row => !row.factors))
    assert.match(rules[0].description, trade ? /after entry/ : /custom range/)
    assert.ok(context.some(row => row.topic === 'Score history'))
    assert.ok(context.some(row => row.topic === 'Forming H4 candle'))
    assert.ok(context.every(row => row.impact[0] === 'ai'))
    assert.deepEqual(timing.map(row => row.topic), ['Scheduled events'])
    const pages = [{ type: 'overall', items: [{ id: 'scoring' }, { id: 'structure' }] }]
    const { review, snapshot } = saved
    const linked = reviewInputGuide(review, snapshot, 'overall', overallEvidence(review, snapshot), pages)
    assert.ok(linked.sections[1].items.every(row => row.page.id === 'scoring'))
    assert.equal(linked.sections[0].items.find(row => row.topic === 'Swing context').page.id, 'structure')
    for (const tab of ['strategy', 'market']) {
      const guide = inputGuideFor(saved, tab)
      assert.equal(guide.grouped, false)
      assert.equal(guide.canCompare, true)
      assert.equal(guide.showImpact, false)
      assert.ok(!guide.rows['Critical zones'] && !guide.rows['Forming H4 candle'])
      assert.ok(Object.values(guide.rows).every(row => row.usage.label && row.usage.text && !row.impact))
      assert.equal(guide.rows['Four factors'].factors.length, 4)
      const compared = inputGuideFor(saved, tab, true)
      assert.deepEqual(compared.sections.map(s => s.role), guide.sections.map(s => s.role))
      assert.deepEqual(compared.rows['Critical zones'].impact, ['override'])
      if (tab === 'market') {
        assert.match(guide.rows['Swing context'].description, /persistence/)
        assert.doesNotMatch(guide.rows['Swing context'].description, /points/)
        assert.equal(guide.rows['Change of character'].usage.label, 'Trend challenge')
        assert.doesNotMatch(guide.rows['Change of character'].description, /opposing latest/)
      }
    }
  }
})

test('Overall shows zero, missing and unavailable groups without inventing AI signals or calendar data', () => {
  for (const trade of [false, true]) {
    const saved = example(trade)
    const { review, snapshot, weighting } = saved
    const source = trade ? snapshot : review.score_context
    source.evidence_classification = { version: 1, groups: {
      strategy: { category: 'primary_signal', scope: 'all', use: 'signal' },
      news: { category: 'risk_context', scope: 'market', use: 'context' },
    } }
    Object.assign(weighting.components.find(part => part.key === 'zones'), { points: 0, event: 'no_match' })
    weighting.coverage += 15
    const before = structuredClone(saved)
    const groups = [{ type: 'overall', items: [{ id: 'scoring' }, { id: 'structure' }, { id: 'releases' }] }]
    const guide = reviewInputGuide(review, snapshot, 'overall', overallEvidence(review, snapshot), groups)
    const [score, checks, context, timing] = guide.sections
    const zone = score.items.find(row => row.topic === 'Zone reactions')
    assert.equal(zone.page.id, 'scoring')
    assert.equal(zone.category, undefined)
    assert.match(zone.tips.score.detail, /No rule match 0 \/ 15/)
    assert.equal(score.items.find(row => row.topic === 'Swing context').page.id, 'structure')
    assert.deepEqual(score.items.find(row => row.topic === 'Daily & weekly').impact, ['missing'])
    assert.equal(checks.items.length, 0)
    assert.match(checks.empty, /no saved override checks/)
    assert.deepEqual(context.items.map(row => row.topic), ['Official releases'])
    assert.equal(timing.items.length, 0)
    assert.match(timing.empty, /No event schedule was saved/)
    assert.deepEqual(saved, before)
  }
})

test('both decision pages keep the baseline, official cap and AI suggestion separate', () => {
  for (const trade of [false, true]) {
    const saved = comparison(trade)
    const before = structuredClone(saved)
    const model = decision(saved)
    assert.equal(model.kind, 'weighted')
    assert.equal(model.baseline, 'Strongly supported')
    assert.equal(model.official, 'Mixed evidence')
    assert.deepEqual(model.triggers, ['Critical zone broken'])
    assert.equal(model.opinion.title, 'Would lower to Supported')
    assert.deepEqual(model.groups.map(group => group.points), [55, 15, null, null])
    assert.equal(model.groups[0].partial, false)
    assert.deepEqual(saved, before)
    saved.review.result.overall_assessment.second_opinion.rule_ids = ['two_closes']
    assert.equal(decision(saved).opinion.title, 'Unavailable')
    assert.equal(decision(saved).official, model.official)
  }
})

test('review groups add signed hundredths across saved windows and skip redistributed weights', () => {
  for (const trade of [false, true]) {
    const saved = example(trade)
    const { weighting, review } = saved
    const latest = weighting.components[0]
    const earlier = weighting.components.find(part => part.key === (trade ? 'earlier_trade' : 'before_custom'))
    Object.assign(latest, { weight: trade ? 30 : 36.67, net_score: 2, points: trade ? 12 : 14.67 })
    Object.assign(earlier, { weight: trade ? 25 : 18.33, net_score: 2, points: trade ? 10 : 7.33, candle_count: 1,
      start: '2026-10-20T13:00:00Z', end: open })
    Object.assign(weighting.components.find(part => part.key === 'structure'), { points: -15, direction: 'falling' })
    Object.assign(weighting.components.find(part => part.key === 'persistence'), { points: -5, strength: 'persistent' })
    Object.assign(weighting, { score: 2, verdict: 'mixed' })
    review.result.overall_assessment.verdict = 'mixed'
    const { groups } = decision(saved)
    assert.deepEqual(groups.map(group => group.points), [22, -20, null, null])
    assert.equal(groups[0].partial, false)
    const { rows } = inputGuideFor(saved, 'overall')
    const windows = rows['Weighted periods'].tips.score
    assert.match(windows.text, trade ? /after entry/ : /custom range/)
    assert.equal(windows.detail, trade
      ? 'Latest H4 +12 / 30 · Earlier in trade +10 / 25'
      : 'Latest H4 +14.67 / 36.67 · Before custom range +7.33 / 18.33')
    assert.equal(rows['H4 structure'].tips.score.detail, 'Swing direction -15 / 15')
    assert.equal(rows['Swing context'].tips.score.detail, 'Persistence -5 / 5')
  }
})

test('the decision page preserves short-side signs and distinguishes neutral from missing inputs', () => {
  const saved = example(true)
  const { weighting, snapshot } = saved
  snapshot.trade.direction = weighting.side = 'short'
  weighting.components[0].net_score = -5
  weighting.components.find(part => part.key === 'structure').direction = 'falling'
  Object.assign(weighting.components.find(part => part.key === 'daily'), { points: 0, direction: 'mixed' })
  weighting.coverage = 82
  const model = decision(saved)
  assert.deepEqual(model.groups.map(group => group.points), [55, 15, null, 0])
  assert.equal(model.groups[3].partial, true)
  assert.equal(model.opinion, null)
})

test('an active trigger cannot lower a mixed baseline and tied zones explain the mixed score', () => {
  const saved = comparison(false)
  const { weighting } = saved
  Object.assign(weighting.components[0], { net_score: 0, points: 0 })
  Object.assign(weighting.components.find(part => part.key === 'zones'), { points: 0, event: 'opposed' })
  Object.assign(weighting, { score: 15, coverage: 90, verdict: 'mixed' })
  weighting.overrides.one_step = null
  const model = decision(saved)
  assert.equal(model.official, 'Mixed evidence')
  assert.match(model.band, /opposing zone/)
  assert.equal(componentReading(model.groups[2].parts[0]), 'Equally strong opposing matches')
  assert.match(model.ruleText, /baseline stands/)
  assert.equal(model.opinion.title, 'No downgrade available')
  const { rows } = inputGuideFor(saved, 'overall')
  assert.match(rows['Critical zones'].tips.override.detail, /Matched.*ineligible/)
  assert.match(rows['Zone reactions'].tips.score.detail, /Equally strong opposing matches 0 \/ 15/)
})

test('no decision is reconstructed from invalid, future or pre-verdict evidence', () => {
  const saved = comparison(true)
  saved.weighting.overrides.recent[0].close_time = '2027-01-01T00:00:00Z'
  assert.equal(decision(saved).kind, 'unavailable')
  delete saved.snapshot.weighting
  delete saved.review.result.overall_assessment
  assert.equal(decision(saved).kind, 'unavailable')
  saved.review.prompt_version = 'trade_coach_v7'
  assert.equal(decision(saved).kind, 'early')
})

test('both readers keep the baseline, Python cap and hypothetical one-step label separate', () => {
  for (const trade of [false, true]) {
    const { review, snapshot } = comparison(trade)
    const result = overallEvidence(review, snapshot)
    assert.equal(result.verdict, 'mixed')
    assert.equal(result.tone, 'mixed')
    assert.equal(result.label, 'Mixed evidence · Adjusted')
    assert.equal(result.weighting.verdict, 'strongly_supported')
    assert.equal(result.weighting.score, 70)
    assert.equal(result.advisory.hypothetical, 'supported')
    Object.assign(review.result.overall_assessment.second_opinion, {
      would_downgrade: false, fact_ids: ['F1'], rule_ids: [],
    })
    const kept = overallEvidence(review, snapshot)
    assert.equal(kept.advisory.hypothetical, 'strongly_supported')
    assert.deepEqual(kept.advisory.facts, ['Latest H4'])
    assert.equal(kept.verdict, 'mixed')
    review.result.overall_assessment.second_opinion.rule_ids = ['two_closes']
    assert.equal(overallEvidence(review, snapshot).advisory, null)
    assert.equal(overallEvidence(review, snapshot).verdict, 'mixed')
  }
})

test('the reader rejects changed official verdicts, missing rules and post-cutoff evidence', () => {
  for (const alter of [
    r => { r.final_verdict = 'supported' }, r => { r.triggers = ['opposing_choch'] },
    r => { r.one_step = 'mixed' }, r => { r.version = 2 },
    r => { r.recent[0].close_time = '2027-01-01T00:00:00Z' },
    r => { r.critical_zones[0].broken_at = '2027-01-01T00:00:00Z' },
  ]) {
    const { review, snapshot, weighting } = comparison(true)
    alter(weighting.overrides)
    assert.equal(overallEvidence(review, snapshot), null)
  }
  const { review, snapshot, weighting } = comparison(false)
  delete weighting.overrides
  review.result.overall_assessment.verdict = weighting.verdict
  assert.equal(overallEvidence(review, snapshot), null)
})

function treeFrom({ review, snapshot }, forming) {
  return overallTree({ review, snapshot, overall: overallEvidence(review, snapshot), forming })
}

test('baseline, official verdict and second opinion share one scoring destination in both readers', () => {
  for (const trade of [true, false]) {
    const tree = treeFrom(comparison(trade))
    const nodes = [...tree.calculation, ...tree.interpretation]
    assert.deepEqual(nodes.filter(n => n.target === 'scoring').map(n => n.id), ['baseline', 'official', 'advisory'])
    const earlier = treeFrom(example(trade))
    assert.deepEqual(earlier.calculation.filter(n => n.target === 'scoring').map(n => n.id), ['baseline'])
  }
})

test('the overall tree links the explanation and its citations to the same overview in both readers', () => {
  for (const trade of [true, false]) {
    for (const saved of [comparison(trade), example(trade)]) {
      const nodes = treeFrom(saved).interpretation
      assert.deepEqual(nodes.filter(node => node.target === 'overview').map(node => [node.id, node.subsection]), [
        ['explanation', undefined], ['citations', 'evidence'], ['context', 'evidence'],
      ])
    }
  }
})

test('the combined page can show saved checks with no score and no eligible H4 close', () => {
  const { review, snapshot, weighting } = comparison(true)
  const verdict = 'insufficient_evidence'
  snapshot.catalog.readout = { hold_closes: 0 }
  Object.assign(weighting, { components: [], score: null, coverage: 0, verdict, limitation: 'no_new_close' })
  Object.assign(weighting.overrides, { recent: [], critical_zones: [], triggers: [], one_step: null,
    severity: 'none', final_verdict: verdict })
  review.result.overall_assessment.verdict = verdict
  const saved = overallEvidence(review, snapshot)
  assert.equal(saved.weighting.score, null)
  assert.equal(saved.adjusted, false)
  assert.deepEqual(saved.weighting.overrides.recent, [])
  assert.equal(saved.advisory, null)
  assert.equal(treeFrom({ review, snapshot }).calculation[0].target, 'scoring')
})

test('merged walkthrough explains the right candle windows and plots the saved baseline before any override', () => {
  for (const trade of [true, false]) {
    const tree = treeFrom(comparison(trade))
    assert.match(tree.guide.calculation, trade ? /during the trade/ : /saved range/)
    assert.match(tree.guide.interpretation, /Python sets the official verdict/)
    assert.deepEqual(tree.calculation.filter(n => Number.isFinite(n.baselineScore)).map(n => n.baselineScore), [70])
    assert.equal(tree.calculation.find(n => n.id === 'official').summary, 'Mixed evidence')
    const earlier = treeFrom(example(trade)).calculation.find(n => n.id === 'baseline')
    assert.ok(earlier.rows.some(([, text]) => text.includes('without a saved override check')))
  }
})

test('each overall tree separates points, the Python adjustment, AI citations and the hypothetical label', () => {
  for (const trade of [true, false]) {
    const saved = comparison(trade)
    const before = structuredClone(saved)
    const tree = treeFrom(saved)
    assert.equal(tree.summary, 'Mixed evidence · +70/100')
    assert.deepEqual(tree.calculation.map(n => n.value), ['+55 / 55', '+15 / 20', '— / 15', '— / 10', '+70 / 100', '1 active'])
    assert.match(tree.calculation.find(n => n.id === 'baseline').summary, /Strongly supported · 75% coverage/)
    const official = tree.calculation.find(n => n.id === 'official')
    assert.equal(official.summary, 'Mixed evidence')
    assert.ok(official.rows.some(([label]) => label === 'Critical zone broken · Active'))
    assert.equal(tree.interpretation.find(n => n.id === 'advisory').summary, 'Would lower to Supported')
    assert.equal(tree.interpretation.find(n => n.id === 'citations').rows[0][1], 'Latest H4')
    assert.deepEqual(saved, before)
  }
})

test('the overall tree keeps short-side signs and separates an unfinished close from all scoring', () => {
  const saved = example(true)
  saved.snapshot.trade.direction = saved.weighting.side = 'short'
  saved.weighting.components[0].net_score = -5
  saved.weighting.components.find(p => p.key === 'structure').direction = 'falling'
  const tree = treeFrom(saved, { headline: 'Possible break', hasAlert: true, bar: { last: 1.10123, as_of: close } })
  assert.deepEqual(tree.calculation, treeFrom(saved).calculation)
  assert.match(tree.calculation[0].rows[0][1], /net -5.00.*\+55 of 55/)
  assert.match(tree.calculation[0].rows[0][1], /-5 ÷ 5 × 55 × −1 ≈ \+55 pts/)
  assert.equal(tree.interpretation.find(n => n.id === 'forming').value, 'Provisional')
  assert.ok(!tree.interpretation.some(n => n.id === 'advisory'))
})

test('the tree never fills in weights for pending, unverifiable or historical qualitative reviews', () => {
  const saved = example(true)
  const { weighting, review, snapshot } = saved
  weighting.components[0].end = '2027-02-01T00:00:00Z'
  assert.equal(treeFrom(saved).summary, 'Decision unavailable')
  assert.equal(treeFrom(saved).interpretation[0].id, 'unverified')
  Object.assign(weighting, { components: [], score: null, coverage: 0, verdict: 'insufficient_evidence', limitation: 'no_new_close' })
  snapshot.catalog.readout = { hold_closes: 0 }
  review.result.overall_assessment.verdict = weighting.verdict
  assert.equal(treeFrom(saved).summary, 'Awaiting H4 close')
  delete snapshot.weighting
  review.prompt_version = 'trade_coach_v15_classification'
  const tree = treeFrom(saved)
  assert.deepEqual(tree.calculation.map(n => n.id), ['status'])
  assert.equal(tree.calculation[0].target, 'record')
  assert.equal(tree.calculation[0].baselineScore, undefined)
  assert.match(tree.guide.calculation, /earlier method/)
  assert.doesNotMatch(JSON.stringify(tree), /\/100|Weighted baseline|Second opinion/)
})

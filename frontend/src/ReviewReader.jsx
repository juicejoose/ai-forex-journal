import { useId, useLayoutEffect, useRef, useState } from 'react'
import { formingEvidence, independentEvidence, overallEvidence } from './assessmentInputs.js'
import { savedMarketContext } from './reviewMarketContext.js'
import ReviewOverview from './ReviewOverview.jsx'
import ReviewDecision, { AssessmentMethod } from './ReviewDecision.jsx'
import AssessmentTimeline from './AssessmentTimeline.jsx'
import { reviewNavigation, reviewSectionId, reviewTabIndex } from './reviewNavigation.js'
import { AssessmentGuide, AssessmentRecord } from './ReviewAbout.jsx'
import FormingObservation from './FormingObservation.jsx'
import VerdictEvidence from './VerdictEvidence.jsx'
import AssessmentWeighting from './AssessmentWeighting.jsx'
import ConditionalOverrides from './ConditionalOverrides.jsx'
import './ReviewDetails.css'
import { NewsContext, TechnicalContext, Counterargument } from './ReviewMarketContext.jsx'

function navigate(event) {
  const tabs = Array.from(event.currentTarget.querySelectorAll('[role="tab"]'))
  const horizontal = event.currentTarget.getAttribute('aria-orientation') === 'horizontal'
  const next = reviewTabIndex(event.key, tabs.indexOf(event.target), tabs.length, horizontal)
  if (next === null) return
  event.preventDefault()
  tabs[next].focus()
  tabs[next].click()
}

function AssessmentTabs({ tabs, current, onSelect, trade, panelId }) {
  const labels = {
    overall: ['Overall', 'Overall'],
    strategy: trade ? ['Trade assessment', 'Trade'] : ['Setup assessment', 'Setup'],
    market: ['Independent market perspective', 'Market'],
  }
  return <div className="assessment-tabs" role="tablist" aria-label="Assessment type"
    aria-orientation="horizontal" onKeyDown={navigate}>
    {tabs.map(({ type, target }) => <button key={type} type="button" role="tab"
      id={panelId + '-' + type}
      aria-selected={type === current} tabIndex={type === current ? 0 : -1}
      aria-controls={panelId} aria-label={labels[type][0]} onClick={() => {
        if (type !== current) onSelect(target.id, target.timelineWindow)
      }}>
      <span>{labels[type][0]}</span><span>{labels[type][1]}</span>
    </button>)}
  </div>
}

function SectionPicker({ groups, current, onSelect, panelId }) {
  const menu = useRef(null)
  // A shortcut can select a tab below the fold while focus stays on the reading pane.
  useLayoutEffect(() => {
    const list = menu.current
    if (!list.clientHeight) return
    const tab = list.querySelector('[aria-selected="true"]').getBoundingClientRect()
    const bounds = list.getBoundingClientRect()
    if (tab.top < bounds.top) list.scrollTop += tab.top - bounds.top
    else if (tab.bottom > bounds.bottom) list.scrollTop += tab.bottom - bounds.bottom
  }, [current.id])

  return <>
    <div ref={menu} className="review-tabs" role="tablist" aria-label="Review sections" aria-orientation="vertical" onKeyDown={navigate}>
      {groups.map(({ name, items }) => <div key={name} role="presentation">
        <div className="review-group-name" aria-hidden="true">{name}</div>
        {items.map(({ id, label }) => <button key={id} type="button" role="tab"
          aria-selected={current.id === id} tabIndex={current.id === id ? 0 : -1}
          aria-controls={panelId} onClick={() => onSelect(id)}>{label}</button>)}
      </div>)}
    </div>
    <label className="review-picker">Section
      <select aria-label="Review section" value={current.id} onChange={event => onSelect(event.target.value)}>
        {groups.map(({ name, items }) => <optgroup key={name} label={name}>
          {items.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
        </optgroup>)}
      </select>
    </label>
  </>
}

export default function ReviewReader({ review, snapshot, sections, windows, children, initialSection = 'overview', outcome, onSectionChange }) {
  const panelId = useId()
  const panel = useRef(null)
  const focusDetail = useRef(false)
  const [selected, setSelected] = useState({ id: initialSection, remembered: {} })
  const { result } = review
  const completed = review.status === 'completed' && Boolean(result)
  const independent = independentEvidence(review, snapshot)
  const overall = overallEvidence(review, snapshot)
  const forming = result?.overall_assessment && formingEvidence(snapshot)
  const market = independent && savedMarketContext(review, snapshot)
  const primary = result?.overall_assessment ? 'overall' : 'strategy'

  const overview = (id, assessment) => ({
    id, label: 'Overview', view: ReviewOverview,
    props: { assessment, review, snapshot, windows, overall, forming, independent, children },
  })
  function about(assessment) {
    const shared = { review, snapshot, assessment }
    const combined = assessment === 'overall'
    const id = key => reviewSectionId(assessment, key)
    return { type: assessment, name: 'About this review', items: [
      completed && { id: id('decision'), label: 'How the AI decides',
        view: combined ? ReviewDecision : AssessmentMethod,
        props: combined ? { review, snapshot, overall, forming, independent }
          : { ...shared, windows, independent, market } },
      completed && { id: id('guide'), label: 'What the AI considers', content: <AssessmentGuide {...shared} /> },
      completed && { id: id('timeline'), label: 'Where the AI looks', timeline: true,
        content: <AssessmentTimeline {...shared} initialWindow={selected.timelineWindow} /> },
      combined && overall?.weighting && { id: 'weighting', label: 'Assessment weighting',
        content: <AssessmentWeighting overall={overall} /> },
      combined && overall?.weighting?.overrides && { id: 'overrides', label: 'Conditional overrides',
        content: <ConditionalOverrides overall={overall} snapshot={snapshot} /> },
      { id: id('record'), label: 'Assessment record', content: <AssessmentRecord {...shared} /> },
    ] }
  }
  const { groups, active, type, tabs } = reviewNavigation([
    { type: primary, name: 'Review', items: [
      overview('overview', primary),
      overall && { id: 'verdict', label: 'What shaped this verdict',
        view: VerdictEvidence, props: { overall, snapshot } },
      outcome && { id: 'outcome', label: 'Assessment outcome', content: outcome },
    ] },
    { type: 'strategy', name: snapshot.trade ? 'Trade evidence' : 'Setup evidence', items: [
      primary === 'overall' && overview('strategy', 'strategy'),
      ...sections,
    ] },
    { type: 'market', name: 'Market perspective', items: [
      result?.independent_review && overview('market', 'market'),
      independent && { id: 'citations', label: 'Cited facts', view: VerdictEvidence, props: { independent } },
      market && { id: 'structure', label: 'Structure & volatility', title: 'Structure, volatility & timeframes',
        view: TechnicalContext, props: { context: market, review, snapshot } },
      forming && { id: 'forming', label: 'Forming H4 candle', view: FormingObservation,
        props: { saved: forming, rules: snapshot.trade ? snapshot.rule_set : snapshot.rule_evaluation?.rule_set,
          cited: overall && result.overall_assessment.context_ids.includes('forming') } },
      market && { id: 'releases', label: 'Official releases',
        content: <NewsContext news={market.news} newsRead={market.newsRead} entryAt={snapshot.trade?.entry_at} /> },
      independent && { id: 'challenge', label: 'Counterargument & blind spots',
        content: <Counterargument evidence={independent} /> },
    ] },
    ...(primary === 'overall' ? [about('overall')] : []),
    about('strategy'),
    ...(result?.independent_review ? [about('market')] : []),
  ], selected.id, selected.remembered)

  function select(id, timelineWindow) {
    const previous = { id: active.id, timelineWindow: selected.timelineWindow }
    setSelected({ id, timelineWindow, remembered: { ...selected.remembered, [type]: previous } })
    onSectionChange?.(id)
  }
  function openDetail(id, timelineWindow) {
    focusDetail.current = true
    select(reviewSectionId(type, id), timelineWindow)
  }

  // Shortcuts replace the button that held focus. Normal tab navigation keeps focus on the tab.
  useLayoutEffect(() => {
    if (!focusDetail.current) return
    focusDetail.current = false
    panel.current.focus({ preventScroll: true })
  }, [active.id])

  const detail = active.view ? <active.view {...active.props} onOpen={openDetail} /> : active.content
  return <div className="review-reader">
    {tabs.length > 1 && <AssessmentTabs tabs={tabs} current={type} onSelect={select}
      trade={Boolean(snapshot.trade)} panelId={panelId + '-type'} />}
    <div className="review-workspace" id={panelId + '-type'} role={tabs.length > 1 ? 'tabpanel' : undefined}
      aria-labelledby={tabs.length > 1 ? panelId + '-type-' + type : undefined}>
      <SectionPicker key={'menu-' + type} groups={groups} current={active} onSelect={select} panelId={panelId} />
      <section ref={panel} className="review-content coach-review-details" key={active.id} id={panelId}
        role="tabpanel" aria-label={active.label} tabIndex={0}>
        {active.view && !active.title ? detail : <div className={active.timeline ? undefined : 'review-overview review-detail'}>
          <h4 className="review-title">{active.title ?? active.label}</h4>
          {detail}
        </div>}
      </section>
    </div>
  </div>
}

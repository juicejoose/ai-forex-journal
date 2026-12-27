import { useId, useLayoutEffect, useRef, useState } from 'react'
import { formingEvidence, independentEvidence, overallEvidence } from './assessmentInputs.js'
import { savedMarketContext } from './reviewMarketContext.js'
import ReviewOverview from './ReviewOverview.jsx'
import ReviewDecision, { AssessmentMethod } from './ReviewDecision.jsx'
import AssessmentTimeline from './AssessmentTimeline.jsx'
import { reviewNavigation, reviewSectionId, reviewTabIndex, reviewTarget } from './reviewNavigation.js'
import { reviewDataSections } from './reviewDataSections.jsx'
import { AssessmentGuide, AssessmentRecord } from './ReviewAbout.jsx'
import ReviewInputs from './ReviewInputs.jsx'
import VerdictEvidence from './VerdictEvidence.jsx'
import AssessmentWeighting, { ScoreContribution } from './AssessmentWeighting.jsx'
import ConditionalOverrides from './ConditionalOverrides.jsx'
import './ReviewDetails.css'
import { Counterargument } from './ReviewMarketContext.jsx'

function navigate(event) {
  const horizontal = event.currentTarget.getAttribute('aria-orientation') === 'horizontal'
  const tabs = Array.from(event.currentTarget.querySelectorAll(horizontal ? '[role="tab"]' : 'details[open] button'))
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
    const selected = list.querySelector('[aria-current="page"]')
    selected.closest('details').open = true
    if (!list.clientHeight) return
    const tab = selected.getBoundingClientRect()
    const bounds = list.getBoundingClientRect()
    if (tab.top < bounds.top) list.scrollTop += tab.top - bounds.top
    else if (tab.bottom > bounds.bottom) list.scrollTop += tab.bottom - bounds.bottom
  }, [current.id])

  return <>
    <nav ref={menu} className="review-tabs" aria-label="Review sections" onKeyDown={navigate}>
      {groups.map(({ name, items }, index) => <details key={name} open={index < 2}>
        <summary className="review-group-name">{name}</summary>
        <div>{items.map(({ id, label }) => <button key={id} type="button"
          aria-current={current.id === id ? 'page' : undefined}
          aria-controls={panelId} onClick={() => onSelect(id)}>{label}</button>)}</div>
      </details>)}
    </nav>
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
  const dataFor = reviewDataSections({ review, snapshot, sections, windows, overall, forming, market, independent })
  const strategyPages = sections.filter(page => ['premise', 'support', 'watch'].includes(page?.id))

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
      completed && { id: id('inputs'), label: 'Assessment inputs', view: ReviewInputs,
        props: { review, snapshot, overall } },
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
      ...(primary === 'strategy' ? strategyPages : []),
    ] },
    ...(primary === 'overall' ? [
      ...dataFor('overall'), about('overall'),
      { type: 'strategy', name: 'Review', items: [overview('strategy', 'strategy'), ...strategyPages] },
    ] : []),
    ...dataFor('strategy'),
    about('strategy'),
    { type: 'market', name: 'Market perspective', items: [
      result?.independent_review && overview('market', 'market'),
      independent && { id: 'citations', label: 'Cited facts', view: VerdictEvidence, props: { independent } },
      independent && { id: 'challenge', label: 'Counterargument & blind spots',
        content: <Counterargument evidence={independent} /> },
    ] },
    ...(result?.independent_review ? [...dataFor('market'), about('market')] : []),
  ], selected.id, selected.remembered)

  function select(id, timelineWindow) {
    const previous = { id: active.id, timelineWindow: selected.timelineWindow }
    setSelected({ id, timelineWindow, remembered: { ...selected.remembered, [type]: previous } })
    onSectionChange?.(id)
  }
  function openDetail(id, timelineWindow) {
    focusDetail.current = true
    select(reviewTarget(groups, type, id), timelineWindow)
  }

  // Shortcuts replace the button that held focus. Normal tab navigation keeps focus on the tab.
  useLayoutEffect(() => {
    if (!focusDetail.current) return
    focusDetail.current = false
    panel.current.focus({ preventScroll: true })
  }, [active.id])

  const detail = active.view ? <active.view {...active.props} assessment={type} onOpen={openDetail} /> : active.content
  return <div className="review-reader">
    {tabs.length > 1 && <AssessmentTabs tabs={tabs} current={type} onSelect={select}
      trade={Boolean(snapshot.trade)} panelId={panelId + '-type'} />}
    <div className="review-workspace" id={panelId + '-type'} role={tabs.length > 1 ? 'tabpanel' : undefined}
      aria-labelledby={tabs.length > 1 ? panelId + '-type-' + type : undefined}>
      <SectionPicker key={'menu-' + type} groups={groups} current={active} onSelect={select} panelId={panelId} />
      <section ref={panel} className="review-content coach-review-details" key={active.id} id={panelId}
        aria-label={active.label} tabIndex={0}>
        {active.view && !active.title ? detail : <div className={active.timeline ? undefined : 'review-overview review-detail'}>
          <h4 className="review-title">{active.title ?? active.label}</h4>
          {type === 'overall' && active.component && <ScoreContribution weighting={overall?.weighting} component={active.component} />}
          {detail}
          {type === 'strategy' && active.interpretation}
        </div>}
      </section>
    </div>
  </div>
}

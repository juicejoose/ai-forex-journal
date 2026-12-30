import { useId, useLayoutEffect, useRef, useState } from 'react'
import { formingEvidence, independentEvidence, overallEvidence } from './assessmentInputs.js'
import { savedMarketContext } from './reviewMarketContext.js'
import ReviewOverview from './ReviewOverview.jsx'
import ReviewDecision from './ReviewDecision.jsx'
import AssessmentTimeline from './AssessmentTimeline.jsx'
import { reviewNavigation, reviewTabIndex } from './reviewNavigation.js'
import { AssessmentGuide, AssessmentRecord } from './ReviewAbout.jsx'
import FormingObservation from './FormingObservation.jsx'
import VerdictEvidence from './VerdictEvidence.jsx'
import AssessmentWeighting from './AssessmentWeighting.jsx'
import ConditionalOverrides from './ConditionalOverrides.jsx'
import './ReviewDetails.css'
import { NewsContext, TechnicalContext, Counterargument } from './ReviewMarketContext.jsx'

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

  function navigate(event) {
    const tabs = Array.from(event.currentTarget.querySelectorAll('[role="tab"]'))
    const next = reviewTabIndex(event.key, tabs.indexOf(event.target), tabs.length)
    if (next === null) return
    event.preventDefault()
    tabs[next].focus()
    tabs[next].click()
  }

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
  const [selected, setSelected] = useState({ id: initialSection })
  const { result } = review
  const completed = review.status === 'completed' && Boolean(result)
  const independent = independentEvidence(review, snapshot)
  const overall = overallEvidence(review, snapshot)
  const forming = result?.overall_assessment && formingEvidence(snapshot)
  const market = independent && savedMarketContext(review, snapshot)
  function openDetail(id, timelineWindow) {
    focusDetail.current = true
    setSelected({ id, timelineWindow })
    onSectionChange?.(id)
  }

  const { groups, active } = reviewNavigation([
    { name: 'Review', items: [
      { id: 'overview', label: 'Overview', view: ReviewOverview,
        props: { review, snapshot, windows, overall, forming, independent, children } },
      (overall || independent) && { id: 'verdict', label: overall ? 'What shaped this verdict' : 'Cited facts',
        view: VerdictEvidence, props: { overall, independent, snapshot } },
      outcome && { id: 'outcome', label: 'Assessment outcome', content: outcome },
    ] },
    { name: snapshot.trade ? 'Trade evidence' : 'Setup evidence', items: sections },
    { name: 'Market perspective', items: [
      market && { id: 'structure', label: 'Structure & volatility', title: 'Structure, volatility & timeframes',
        content: <TechnicalContext context={market} review={review} snapshot={snapshot} onOpen={openDetail} /> },
      forming && { id: 'forming', label: 'Forming H4 candle', view: FormingObservation,
        props: { saved: forming, rules: snapshot.trade ? snapshot.rule_set : snapshot.rule_evaluation?.rule_set,
          cited: overall && result.overall_assessment.context_ids.includes('forming') } },
      market && { id: 'releases', label: 'Official releases',
        content: <NewsContext news={market.news} newsRead={market.newsRead} entryAt={snapshot.trade?.entry_at} /> },
      independent && { id: 'challenge', label: 'Counterargument & blind spots',
        content: <Counterargument evidence={independent} /> },
    ] },
    { name: 'About this review', items: [
      completed && { id: 'decision', label: 'How the AI decides', view: ReviewDecision,
        props: { review, snapshot, overall, forming, independent } },
      completed && { id: 'guide', label: 'What the AI considers',
        content: <AssessmentGuide review={review} snapshot={snapshot} /> },
      completed && { id: 'timeline', label: 'Where the AI looks',
        content: <AssessmentTimeline review={review} snapshot={snapshot} initialWindow={selected.timelineWindow} /> },
      overall?.weighting && { id: 'weighting', label: 'Assessment weighting',
        content: <AssessmentWeighting overall={overall} /> },
      overall?.weighting?.overrides && { id: 'overrides', label: 'Conditional overrides',
        content: <ConditionalOverrides overall={overall} snapshot={snapshot} /> },
      { id: 'record', label: 'Assessment record',
        content: <AssessmentRecord review={review} snapshot={snapshot} /> },
    ] },
  ], selected.id)

  // Shortcuts replace the button that held focus. Normal tab navigation keeps focus on the tab.
  useLayoutEffect(() => {
    if (!focusDetail.current) return
    focusDetail.current = false
    panel.current.focus({ preventScroll: true })
  }, [active.id])

  return <div className="review-reader">
    <SectionPicker groups={groups} current={active} onSelect={id => {
      setSelected({ id })
      onSectionChange?.(id)
    }} panelId={panelId} />
    <section ref={panel} className="review-content coach-review-details" key={active.id} id={panelId}
      role="tabpanel" aria-label={active.label} tabIndex={0}>
      {active.view ? <active.view {...active.props} onOpen={openDetail} /> : <div className={active.id === 'timeline' ? undefined : 'review-overview review-detail'}>
        <h4 className="review-title">{active.title ?? active.label}</h4>
        {active.content}
      </div>}
    </section>
  </div>
}

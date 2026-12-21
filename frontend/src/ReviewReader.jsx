import { useId, useState } from 'react'
import { formingEvidence, independentEvidence, overallEvidence } from './assessmentInputs.js'
import { savedMarketContext } from './reviewMarketContext.js'
import AssessmentTimeline from './AssessmentTimeline.jsx'
import { reviewNavigation, reviewTabIndex } from './reviewNavigation.js'
import { AssessmentGuide, AssessmentRecord, Counterargument, FormingObservation, OverallAssessment, VerdictEvidence } from './CoachEvidence.jsx'
import { NewsContext, TechnicalContext } from './ReviewMarketContext.jsx'

function SectionPicker({ groups, current, onSelect, panelId }) {
  function navigate(event) {
    const tabs = Array.from(event.currentTarget.querySelectorAll('[role="tab"]'))
    const next = reviewTabIndex(event.key, tabs.indexOf(event.target), tabs.length)
    if (next === null) return
    event.preventDefault()
    tabs[next].focus()
    tabs[next].click()
  }

  return <>
    <div className="review-tabs" role="tablist" aria-label="Review sections" aria-orientation="vertical" onKeyDown={navigate}>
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

export default function ReviewReader({ review, snapshot, sections, children, initialSection = 'overview' }) {
  const panelId = useId()
  const [selected, setSelected] = useState(initialSection)
  const { result } = review
  const independent = independentEvidence(review, snapshot)
  const overall = overallEvidence(review, snapshot)
  const forming = result?.overall_assessment && formingEvidence(snapshot)
  const market = independent && savedMarketContext(review, snapshot)
  const overview = <>
    {result?.overall_assessment && <OverallAssessment review={review} snapshot={snapshot} />}
    {children}
    {independent ? <section className="independent-review" aria-label="Independent market perspective">
      <h4>Independent market perspective <small>Unscored</small></h4>
      <p>{independent.perspective.explanation}</p>
    </section> : result?.independent_review && <p>Independent perspective unavailable because some saved evidence is missing.</p>}
  </>

  const { groups, active } = reviewNavigation([
    { name: 'Review', items: [
      { id: 'overview', label: 'Overview', content: overview },
      (overall || independent) && { id: 'verdict', label: overall ? 'What shaped this verdict' : 'Cited facts',
        content: <VerdictEvidence overall={overall} independent={independent} /> },
      forming && { id: 'forming', label: 'Forming H4 candle', title: 'Unconfirmed price action', content: <FormingObservation saved={forming} /> },
    ] },
    { name: snapshot.trade ? 'Trade evidence' : 'Setup evidence', items: sections },
    { name: 'Market perspective', items: [
      market && { id: 'structure', label: 'Structure & volatility', title: 'Structure, volatility & timeframes',
        content: <TechnicalContext context={market} /> },
      market && { id: 'releases', label: 'Official releases',
        content: <NewsContext news={market.news} newsRead={market.newsRead} entryAt={snapshot.trade?.entry_at} /> },
      independent && { id: 'challenge', label: 'Counterargument & blind spots',
        content: <Counterargument evidence={independent} /> },
    ] },
    { name: 'About this review', items: [
      { id: 'record', label: 'Assessment record',
        content: <AssessmentRecord review={review} snapshot={snapshot} ruleSet={snapshot.rule_set} /> },
      review.status === 'completed' && result && { id: 'guide', label: 'What the AI considers',
        content: <AssessmentGuide review={review} snapshot={snapshot} /> },
      review.status === 'completed' && result && { id: 'timeline', label: 'Where the AI looks',
        content: <AssessmentTimeline review={review} snapshot={snapshot} /> },
    ] },
  ], selected)

  return <div className="review-reader">
    <SectionPicker groups={groups} current={active} onSelect={setSelected} panelId={panelId} />
    <section className="review-content coach-review-details" key={active.id} id={panelId}
      role="tabpanel" aria-label={active.label} tabIndex={0}>
      {active.id !== 'overview' && <h4 className="review-title">{active.title ?? active.label}</h4>}
      {active.content}
    </section>
  </div>
}

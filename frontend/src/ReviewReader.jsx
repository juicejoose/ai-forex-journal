import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { formingEvidence, independentEvidence, overallEvidence } from './assessmentInputs.js'
import { savedMarketContext } from './reviewMarketContext.js'
import { marketAssessmentName } from './reviewDetails.js'
import ReviewOverview from './ReviewOverview.jsx'
import AssessmentTimeline from './AssessmentTimeline.jsx'
import { reviewNavigation, reviewSectionId, reviewTabIndex, reviewTarget } from './reviewNavigation.js'
import { reviewDataSections } from './reviewDataSections.jsx'
import { AssessmentRecord } from './ReviewAbout.jsx'
import AssessmentInfo from './AssessmentInfo.jsx'
import ReviewInputs from './ReviewInputs.jsx'
import ReviewTree from './ReviewTree.jsx'
import { ScoreContribution } from './AssessmentWeighting.jsx'
import ScoringBreakdown from './ScoringBreakdown.jsx'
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
    market: [marketAssessmentName, marketAssessmentName],
    info: ['About the assessments'],
  }
  return <div className="assessment-tabs" role="tablist" aria-label="Assessment type"
    aria-orientation="horizontal" onKeyDown={navigate}>
    {tabs.map(({ type, target }) => <button key={type} type="button" role="tab"
      id={panelId + '-' + type}
      className={type === 'info' ? 'assessment-info-tab' : undefined}
      title={type === 'info' ? labels.info[0] : undefined}
      aria-selected={type === current} tabIndex={type === current ? 0 : -1}
      aria-controls={panelId} aria-label={labels[type][0]} onClick={() => {
        if (type !== current) onSelect(target.id, target.subsection)
      }}>
      {type === 'info' ? <svg aria-hidden="true" width="21" height="21" viewBox="0 0 20 20" fill="none"
        stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
        <circle cx="10" cy="10" r="8" />
        <path d="M10 9v5M10 6h.01" />
      </svg> : <>
        <span>{labels[type][0]}</span><span>{labels[type][1]}</span>
      </>}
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

export default function ReviewReader({ review, snapshot, sections, windows, children, initialSection = 'overview', outcome, onSectionChange, infoDialog }) {
  const panelId = useId()
  const panel = useRef(null)
  const focusDetail = useRef(false)
  const [selected, setSelected] = useState({
    id: initialSection, subsection: initialSection === 'facts' ? 'evidence' : undefined, remembered: {},
  })
  // Keep the last chart window or inputs view with its own assessment tab.
  const setSubsection = useCallback(subsection => {
    setSelected(current => ({ ...current, subsection }))
  }, [])
  const { result } = review
  const completed = review.status === 'completed' && Boolean(result)
  const independent = independentEvidence(review, snapshot)
  const overall = useMemo(() => overallEvidence(review, snapshot), [review, snapshot])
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
    const id = key => reviewSectionId(assessment, key)
    return { type: assessment, name: 'About this review', items: [
      completed && { id: id('tree'), label: 'Assessment tree', view: ReviewTree,
        props: { review, snapshot, windows, overall, forming, market, independent } },
      completed && { id: id('timeline'), label: 'Where the AI looks', timeline: true,
        content: <AssessmentTimeline {...shared} overall={overall} selected={selected.subsection}
          onSelect={setSubsection} onOpen={openDetail} /> },
      (completed || (assessment === 'strategy' && snapshot.catalog)) && {
        id: id('inputs'), label: 'Assessment inputs', view: ReviewInputs,
        props: { review, snapshot, overall, inputView: selected.subsection, onView: setSubsection },
      },
    ] }
  }
  const { groups, active, type, tabs } = reviewNavigation([
    { type: primary, name: 'Review', items: [
      overview('overview', primary),
      overall?.weighting && { id: 'scoring', label: 'Scoring breakdown',
        content: <ScoringBreakdown review={review} overall={overall} snapshot={snapshot} /> },
      outcome && { id: 'outcome', label: 'Assessment outcome', content: outcome },
      ...(primary === 'strategy' ? strategyPages : []),
    ] },
    ...(primary === 'overall' ? [
      ...dataFor('overall'), about('overall'),
      { type: 'strategy', name: 'Review', items: [overview('strategy', 'strategy'), ...strategyPages] },
    ] : []),
    ...dataFor('strategy'),
    about('strategy'),
    { type: 'market', name: 'Review', items: [
      result?.independent_review && overview('market', 'market'),
      independent && { id: 'challenge', label: 'Counterargument & blind spots',
        content: <Counterargument evidence={independent} /> },
    ] },
    ...(result?.independent_review ? [...dataFor('market'), about('market')] : []),
    { type: 'info', items: [result?.independent_review && {
      id: 'assessment-info', label: 'About the assessments', view: AssessmentInfo, props: { review, snapshot, overall },
    }] },
  ], selected.id, selected.remembered)

  function select(id, subsection) {
    const previous = { id: active.id, subsection: selected.subsection }
    setSelected({ id, subsection, remembered: { ...selected.remembered, [type]: previous } })
    onSectionChange?.(id)
  }
  function openDetail(id, subsection) {
    if (id === 'record') {
      infoDialog.current.showModal()
      return
    }
    focusDetail.current = true
    select(reviewTarget(groups, type, id), subsection)
  }

  // Shortcuts can lead to a heading within the current page. Normal tab
  // navigation keeps focus on the tab.
  useLayoutEffect(() => {
    if (!focusDetail.current) return
    focusDetail.current = false
    const heading = selected.subsection === 'evidence' && panel.current.querySelector('[data-review-evidence]')
    const target = heading || panel.current
    target.focus({ preventScroll: true })
    if (heading) heading.scrollIntoView({ block: 'start' })
  }, [selected])

  const detail = active.view ? <active.view {...active.props} assessment={type} groups={groups} onOpen={openDetail} /> : active.content
  return <div className="review-reader">
    {tabs.length > 1 && <AssessmentTabs tabs={tabs} current={type} onSelect={select}
      trade={Boolean(snapshot.trade)} panelId={panelId + '-type'} />}
    <div className={'review-workspace' + (type === 'info' ? ' is-info' : '')} id={panelId + '-type'} role={tabs.length > 1 ? 'tabpanel' : undefined}
      aria-labelledby={tabs.length > 1 ? panelId + '-type-' + type : undefined}>
      {type !== 'info' && <SectionPicker key={'menu-' + type} groups={groups} current={active} onSelect={select} panelId={panelId} />}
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
    <AssessmentRecord dialog={infoDialog} review={review} snapshot={snapshot} />
  </div>
}

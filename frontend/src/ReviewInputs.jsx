import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { API } from './api.js'
import { EvidenceDisclosure, EvidenceFields, FactDetails } from './CoachEvidence.jsx'
import { AssessmentGuide } from './ReviewAbout.jsx'
import { marketAssessmentName, reviewStamp } from './reviewDetails.js'
import { breakImpact, earlierEvidence, inputPath, inputRows, inputGroups, inputViews, filterInputs, readInputArchive } from './reviewInputData.js'
import { evidenceSections } from './reviewEvidenceSections.js'
import { useInputSections } from './useInputSections.js'
import ReviewInputScoring from './ReviewInputScoring.jsx'
import ReviewCalculation from './ReviewCalculations.jsx'
import './ReviewInputs.css'

const zoneSources = {
  saved_entry_setup: 'Saved entry setup', trade_entry_zones: 'Recorded with the trade',
  setup_and_trade_entry_zones: 'Linked setup and trade entry', saved_trade_zones: 'Saved trade zones, including later edits',
  review_annotations: 'Supplied at this review',
}

function SavedContext({ snapshot, data, completed }) {
  const { entry, catalog = {} } = snapshot
  const trade = data.trade ?? snapshot.trade
  const source = data.zone_source ?? snapshot.zone_source
  const custom = data.score_windows?.custom
  const fields = trade ? {
    direction: trade.direction, entry_at: trade.entry_at, entry_price: trade.entry_price,
    entry_reason: trade.entry_reason, entry_observations: trade.entry_observations,
    review_observations: data.review_observations ?? snapshot.review_observations,
    zone_source: zoneSources[source] ?? source,
    trade_revision: data.trade_revision ?? snapshot.trade_revision,
    trade_edited_at: data.trade_edited_at ?? snapshot.trade_edited_at,
    annotation_provenance: data.annotation_provenance ?? snapshot.annotation_provenance,
  } : {
    direction: data.direction ?? entry?.direction, chart_observations: data.observations ?? entry?.observations,
    mode: data.mode ?? snapshot.mode, assessment_mode: data.assessment_mode,
    ...(custom && { custom_range_start: custom.start, custom_range_end: custom.end }),
    price_action_version: data.price_action_version ?? snapshot.price_action_version,
    zone_pattern_version: data.zone_pattern_version ?? snapshot.zone_pattern_version,
  }
  const extras = Object.fromEntries(Object.entries(catalog)
    .filter(([key]) => !['facts', 'conditions', 'limitations'].includes(key) && !(key === 'readout' && completed && data.readout && data.trade)))
  const closure = data.market_closure ?? snapshot.market_closure
  return <div className="ri-context">
    <EvidenceDisclosure summary={trade ? 'Trade notes & zone sources' : 'Setup notes & saved range'}>
      <EvidenceFields value={{ ...fields, data_through: snapshot.data_through, ...(closure && { market_closure: closure }) }} />
      {snapshot.entry_zones_corrected && <p className="rd-help">Entry checks use the original zones. Checks since entry use the corrected levels.</p>}
      {Object.keys(extras).length > 0 && <EvidenceDisclosure summary="Additional review data">
        <EvidenceFields value={extras} />
      </EvidenceDisclosure>}
    </EvidenceDisclosure>
  </div>
}

function StructureChecks({ detail, overrides, cited }) {
  const { persistence, breaks, break_count: count, range_check: range } = detail
  return <>
    {cited && <p className="rd-help">The AI cited these checks as a group. The citation does not identify an individual check.</p>}
    {persistence ? <EvidenceDisclosure summary={'Swing persistence · ' + persistence.strength}>
      <EvidenceFields value={persistence} />
    </EvidenceDisclosure> : <p>No directional swing sequence recorded.</p>}
    {Array.isArray(breaks) && <p className="rd-help">{count === 0 ? 'No swing breaks in this window.'
      : 'Swing breaks · ' + breaks.length + ' of ' + count + ' saved'}</p>}
    {breaks?.map(event => <EvidenceDisclosure key={event.break_close}
      summary={breakImpact(event, overrides) + ' · ' + reviewStamp(event.break_close)}>
      <EvidenceFields value={event} />
    </EvidenceDisclosure>)}
    {range ? <EvidenceDisclosure summary="Consolidation check · Context only">
      <EvidenceFields value={range} />
    </EvidenceDisclosure> : <p>Consolidation check unavailable.</p>}
  </>
}

function ItemDetails({ detail }) {
  if (!detail.evidence) return <EvidenceFields value={detail} />
  const { evidence, ...metadata } = detail
  return <><EvidenceFields value={metadata} /><FactDetails evidence={evidence} /></>
}

const allEvidence = { query: '', group: 'all', scope: 'all' }

function EvidenceList({ rows, data, review, snapshot, assessment, overall, names, completed, filters, setFilters, cited }) {
  const { query, group, scope } = filters
  const sections = useMemo(() => evidenceSections(rows, review, snapshot, assessment, overall),
    [rows, review, snapshot, assessment, overall])
  const filtering = Boolean(query || group !== 'all' || scope !== 'all')
  const visible = filtering ? sections.map(section => ({
    ...section, items: filterInputs(section.items, query, group, scope),
  })).filter(section => section.items.length) : sections
  return <>
    <div className="ri-filters">
      <input type="search" aria-label="Search evidence" placeholder="Search section, text, ID or date" value={query}
        onChange={event => setFilters({ ...filters, query: event.target.value })} />
      <select aria-label="Evidence type" value={group} onChange={event => setFilters({ ...filters, group: event.target.value })}>
        <option value="all">All types</option>
        {Object.entries(inputGroups).map(([key, label]) => rows.some(row => row.group === key) &&
          <option key={key} value={key}>{label}</option>)}
      </select>
      {completed && <select aria-label="Citation filter" value={scope} onChange={event => setFilters({ ...filters, scope: event.target.value })}>
        <option value="all">All ({rows.length})</option>
        <option value="here">Cited here ({cited})</option>
        <option value="uncited">No citation</option>
      </select>}
    </div>
    <EvidenceResults key={[assessment, scope, group, query].join(':')} sections={visible} total={rows.length}
      {...{ names, assessment, completed, cited, filtering, data, snapshot }} onClear={() => setFilters(allEvidence)} />
  </>
}

function EvidenceResults({ sections, total, names, assessment, completed, cited, filtering, onClear, data, snapshot }) {
  const { details, toggleAll, toggleLabel } = useInputSections(sections, filtering)
  const count = sections.reduce((sum, section) => sum + section.items.length, 0)
  return <>
    <div className="ri-results">
      <p className="rd-help" role="status">
        {count} of {total} items{completed && ' · ' + cited + ' cited in ' + names[assessment]}
      </p>
      {filtering && <button type="button" onClick={onClear}>Clear filters</button>}
      {sections.length > 1 && <button type="button" onClick={toggleAll}>{toggleLabel}</button>}
    </div>
    {!sections.length && <p className="rd-empty" role="status">No matching evidence.</p>}
    {sections.map(({ role: label, tone, items, empty, extra }) => {
      const citedHere = items.filter(row => row.here).length
      return <details key={label} className="ri-group" data-role={label} data-tone={tone} {...details(label)}>
        <summary>
          <b>{label}</b>
          <span>{items.length} {items.length === 1 ? 'item' : 'items'}
            {citedHere > 0 && <span className="ri-count"> · {citedHere} cited here</span>}
          </span>
        </summary>
        {extra && <div className="ig-empty">Shared records outside this guide or without a matching topic.</div>}
        {!items.length && <div className="ig-empty">{empty || 'No separate evidence items were saved for this section.'}</div>}
        {items.map(({ id, text, detail, role, citations, here, topic, group: type, impact, overrides, calc }, i) =>
          <div key={type + ':' + (id ?? calc ?? i)} data-calculation={calc} className={'ri-item' + (here ? ' ri-cited' : '')}>
            <div className="ri-meta">
              {id && <b>{id}</b>}
              {completed && <span className="ri-topic">{topic || inputGroups[type]}</span>}
              {calc ? <span>Saved calculation · No citation ID</span>
                : topic && type !== 'facts' && type !== 'contexts' && <span>{inputGroups[type]}</span>}
              {impact && <span className="ri-badge">{impact}</span>}
              {role && <span>{impact && 'AI role · '}{role.replaceAll('_', ' ')}</span>}
              {citations.filter(c => c.assessment === assessment).map(c =>
                <span key={c.label} className="ri-badge">Cited · {c.label}</span>)}
              {detail?.through && <span>{reviewStamp(detail.through)}</span>}
              {completed && !here && id && <span>{citations.length ? 'Cited in another tab' : 'No explicit citation'}</span>}
            </div>
            <p>{text}</p>
            {detail && <EvidenceDisclosure summary="Show details">
              {citations.map(c => <small key={c.assessment + c.label}>{names[c.assessment]} · {c.label}</small>)}
              {calc ? <ReviewCalculation {...{ calc, detail, data, snapshot }} />
                : type === 'contexts' && id === 'structure_detail'
                ? <StructureChecks detail={detail} overrides={overrides} cited={here} />
                : <ItemDetails detail={detail} />}
            </EvidenceDisclosure>}
          </div>)}
      </details>
    })}
  </>
}

function RequestView({ request, data }) {
  const [full, setFull] = useState(false)
  return <>
    <div className="rd-filter">
      <button type="button" aria-pressed={!full} onClick={() => setFull(false)}>Formatted input</button>
      <button type="button" aria-pressed={full} onClick={() => setFull(true)}>Original request</button>
    </div>
    <p className="rd-help">{full
      ? 'These are the application arguments supplied to OpenAI, including the input string, instructions, response schema and settings.'
      : 'The shared input is formatted for reading. Choose Original request for the exact input string and request settings.'}
      {' '}This can include private notes and prices.</p>
    <pre key={String(full)} tabIndex={0}>{JSON.stringify(full ? request : data, null, 2)}</pre>
  </>
}

// Only a completed review can have a verified AI request. A failed lookup
// must remain distinguishable from an earlier review with no archive.
function useArchive(review, snapshot, path) {
  const [archive, setArchive] = useState(null)
  const [error, setError] = useState(false)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    if (!path) return
    const controller = new AbortController()
    const { signal } = controller
    async function load() {
      try {
        const response = await fetch(API + path, { cache: 'no-store', signal })
        if (!response.ok) throw new Error('Saved request unavailable')
        const body = await response.json()
        if (!signal.aborted) setArchive(readInputArchive(body, review, snapshot))
      } catch {
        if (!signal.aborted) setError(true)
      }
    }
    load()
    return () => controller.abort()
  }, [path, retry, review, snapshot])
  return { archive, error, reload() { setError(false); setRetry(value => value + 1) } }
}

// The reader is keyed by review ID. All views use the same frozen review.
export default function ReviewInputs({ review, snapshot, assessment, overall, groups, onOpen, inputView, onView }) {
  const completed = review.status === 'completed' && Boolean(review.result)
  const path = completed ? inputPath(review) : null
  const { archive, error, reload } = useArchive(review, snapshot, path)
  const loading = path && !archive && !error
  const request = archive?.request
  const data = useMemo(() => archive?.data ?? earlierEvidence(review, snapshot), [archive, review, snapshot])
  const rows = useMemo(() => inputRows(data, review.result, assessment, overall), [data, review.result, assessment, overall])
  const names = { overall: 'Overall', strategy: snapshot.trade ? 'Trade assessment' : 'Setup assessment',
    market: marketAssessmentName }
  const { available, view } = inputViews(completed, request, inputView)
  const [filters, setFilters] = useState(allEvidence)
  const controls = useRef(null)
  useLayoutEffect(() => {
    const list = controls.current
    if (!list || list.scrollWidth <= list.clientWidth) return
    const selected = list.querySelector('[aria-pressed=true]').getBoundingClientRect()
    const visible = list.getBoundingClientRect()
    if (selected.left < visible.left) list.scrollLeft += selected.left - visible.left - 4
    if (selected.right > visible.right) list.scrollLeft += selected.right - visible.right + 4
  }, [view])
  const cited = rows.filter(row => row.here).length
  function showCitations() {
    setFilters({ ...allEvidence, scope: 'here' })
    onView('evidence')
    controls.current.querySelector('[data-view=evidence]').focus()
  }
  return <div className="review-overview review-detail review-inputs">
    <h4 className="review-title">Assessment inputs</h4>
    <div className="ri-status">
      <b>{loading ? 'Loading archive…' : request ? 'Saved request' : 'Saved evidence only'}</b>
      <span>Cutoff · {reviewStamp(snapshot.cutoff_at)}</span>
      {review.prompt_version && <span>{review.prompt_version}</span>}
    </div>
    {error ? <div role="alert">
      Could not load or verify the saved request. Only the review snapshot is available.{' '}
      <button type="button" onClick={reload}>Retry</button>
    </div> : !request && !loading && <p className="ri-missing">{completed
      ? 'This review has no archived request. The original instructions and complete input cannot be verified.'
      : 'This assessment is incomplete. You can still inspect the captured evidence.'}</p>}
    {completed && <div className="ri-view-scroll" ref={controls}>
      <div className="ri-views" role="group" aria-label="Assessment input views">
        {available.map(([id, label]) =>
          <button type="button" key={id} data-view={id}
            aria-pressed={view === id} onClick={() => onView(id)}>{label}</button>)}
      </div>
    </div>}
    <div className="ri-evidence" hidden={view !== 'evidence'}>
      {loading ? <p role="status">Loading saved inputs…</p> : <>
        {completed && <p className="rd-help">
          Sections follow the Input guide. Highlights show citations for {names[assessment]}. Some citations are required.
        </p>}
        <SavedContext snapshot={snapshot} data={data} completed={completed} />
        <EvidenceList {...{ rows, data, review, snapshot, overall, names, assessment, completed, cited, filters, setFilters }} />
      </>}
    </div>
    {view === 'guide' && <AssessmentGuide key={assessment} {...{ review, snapshot, assessment, overall, groups, onOpen }}
      cited={loading ? null : cited} onCited={showCitations} />}
    {view === 'scoring' && <ReviewInputScoring {...{ review, snapshot, assessment, overall, onOpen }} />}
    {view === 'instructions' && <pre className="ri-instructions" tabIndex={0}>{request.instructions}</pre>}
    {view === 'request' && <RequestView request={request} data={data} />}
  </div>
}

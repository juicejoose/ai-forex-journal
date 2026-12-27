import { useEffect, useMemo, useState } from 'react'
import { API } from './api.js'
import { EvidenceDisclosure, EvidenceFields, FactDetails } from './CoachEvidence.jsx'
import { AssessmentGuide } from './ReviewAbout.jsx'
import { reviewStamp } from './reviewDetails.js'
import { earlierEvidence, inputPath, inputRows, inputGroups, filterInputs, readInputArchive } from './reviewInputData.js'
import ReviewInputScoring from './ReviewInputScoring.jsx'
import './ReviewInputs.css'

const zoneSources = {
  saved_entry_setup: 'Saved entry setup', trade_entry_zones: 'Recorded with the trade',
  setup_and_trade_entry_zones: 'Linked setup and trade entry', saved_trade_zones: 'Saved trade zones, including later edits',
  review_annotations: 'Supplied at this review',
}

function SavedContext({ snapshot, review }) {
  const { trade, entry, catalog = {}, zone_source: source } = snapshot
  const custom = review.score_context?.custom
  const fields = trade ? {
    entry_reason: trade.entry_reason, entry_observations: trade.entry_observations,
    review_observations: snapshot.review_observations, zone_source: zoneSources[source] ?? source,
  } : {
    direction: entry?.direction, chart_observations: entry?.observations,
    ...(custom && { custom_range_start: custom.start, custom_range_end: custom.end }),
  }
  const extras = Object.fromEntries(Object.entries(catalog)
    .filter(([key]) => !['facts', 'conditions', 'limitations'].includes(key)))
  return <div className="ri-context">
    <EvidenceDisclosure summary={trade ? 'Trade notes & zone sources' : 'Setup notes & saved range'}>
      <EvidenceFields value={fields} />
      {snapshot.entry_zones_corrected && <p className="rd-help">Entry checks use the original zones. Checks since entry use the corrected levels.</p>}
      {Object.keys(extras).length > 0 && <EvidenceDisclosure summary="Additional review data">
        <EvidenceFields value={extras} />
      </EvidenceDisclosure>}
    </EvidenceDisclosure>
  </div>
}

function ItemDetails({ detail }) {
  if (!detail.evidence) return <EvidenceFields value={detail} />
  const { evidence, ...metadata } = detail
  return <><EvidenceFields value={metadata} /><FactDetails evidence={evidence} /></>
}

function EvidenceList({ rows, names, assessment, completed }) {
  const [query, setQuery] = useState('')
  const [group, setGroup] = useState('all')
  const [scope, setScope] = useState('all')
  const filtered = filterInputs(rows, query, group, scope)
  const cited = rows.filter(row => row.here).length
  function clearFilters() {
    setQuery('')
    setGroup('all')
    setScope('all')
  }
  return <>
    <div className="ri-filters">
      <input type="search" aria-label="Search evidence" placeholder="Search text, ID or date" value={query}
        onChange={event => setQuery(event.target.value)} />
      <select aria-label="Evidence type" value={group} onChange={event => setGroup(event.target.value)}>
        <option value="all">All types</option>
        {Object.entries(inputGroups).map(([key, label]) => rows.some(row => row.group === key) &&
          <option key={key} value={key}>{label}</option>)}
      </select>
      {completed && <select aria-label="Citation filter" value={scope} onChange={event => setScope(event.target.value)}>
        <option value="all">All ({rows.length})</option>
        <option value="here">Cited here ({cited})</option>
        <option value="uncited">No citation</option>
      </select>}
    </div>
    <div className="ri-results">
      <p className="rd-help" role="status">
        {filtered.length} of {rows.length} items shown{completed && ' · ' + cited + ' cited in ' + names[assessment]}
      </p>
      {(query || group !== 'all' || scope !== 'all') &&
        <button type="button" onClick={clearFilters}>Clear filters</button>}
    </div>
    {filtered.length === 0 && <p className="rd-empty" role="status">No matching evidence.</p>}
    {Object.entries(inputGroups).map(([key, label]) => {
      const items = filtered.filter(row => row.group === key)
      if (!items.length) return null
      return <section key={key} className="rd-panel" data-tone="market">
        <h5>{label} <span>{items.length}</span></h5>
        {items.map(({ id, text, detail, role, citations, here }) =>
          <div key={id ?? text} className={'ri-item' + (here ? ' ri-cited' : '')}>
            <div className="ri-meta">
              {id && <b>{id}</b>}
              {role && <span>{role.replaceAll('_', ' ')}</span>}
              {citations.filter(c => c.assessment === assessment).map(c =>
                <span key={c.label} className="ri-badge">Cited · {c.label}</span>)}
              {detail?.through && <span>{reviewStamp(detail.through)}</span>}
              {completed && !here && id && <span>{citations.length ? 'Cited in another tab' : 'No explicit citation'}</span>}
            </div>
            <p>{text}</p>
            {detail && <EvidenceDisclosure summary="Show details">
              {citations.map(c => <small key={c.assessment + c.label}>{names[c.assessment]} · {c.label}</small>)}
              <ItemDetails detail={detail} />
            </EvidenceDisclosure>}
          </div>)}
      </section>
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

const views = [
  ['evidence', 'Evidence'], ['guide', 'Input guide'], ['scoring', 'Scoring & exclusions'],
  ['instructions', 'Instructions'], ['request', 'Full request'],
]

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
export default function ReviewInputs({ review, snapshot, assessment, overall, onOpen, inputView, onView }) {
  const completed = review.status === 'completed' && Boolean(review.result)
  const path = completed ? inputPath(review) : null
  const { archive, error, reload } = useArchive(review, snapshot, path)
  const loading = path && !archive && !error
  const request = archive?.request
  const data = useMemo(() => archive?.data ?? earlierEvidence(review, snapshot), [archive, review, snapshot])
  const rows = useMemo(() => inputRows(data, review.result, assessment), [data, review.result, assessment])
  const names = { overall: 'Overall', strategy: snapshot.trade ? 'Trade assessment' : 'Setup assessment',
    market: 'Market perspective' }
  const available = views.filter(([id]) => id === 'evidence' ||
    (completed && (id === 'guide' || id === 'scoring' || request)))
  const view = available.some(([id]) => id === inputView) ? inputView : 'evidence'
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
    {completed && <div className="ri-views" role="group" aria-label="Assessment input views">
      {available.map(([id, label]) =>
        <button type="button" key={id} aria-pressed={view === id} onClick={() => onView(id)}>{label}</button>)}
    </div>}
    <div className="ri-evidence" hidden={view !== 'evidence'}>
      {loading ? <p role="status">Loading saved inputs…</p> : <>
        {request && review.result?.independent_review && <p className="rd-help">
          All tabs share one request. Highlights show citations for {names[assessment]}. Some citations are required.
        </p>}
        <SavedContext snapshot={snapshot} review={review} />
        <EvidenceList rows={rows} names={names} assessment={assessment} completed={completed} />
      </>}
    </div>
    {view === 'guide' && <AssessmentGuide {...{ review, snapshot, assessment }} />}
    {view === 'scoring' && <ReviewInputScoring {...{ review, snapshot, assessment, overall, onOpen }} />}
    {view === 'instructions' && <pre className="ri-instructions" tabIndex={0}>{request.instructions}</pre>}
    {view === 'request' && <RequestView request={request} data={data} />}
  </div>
}

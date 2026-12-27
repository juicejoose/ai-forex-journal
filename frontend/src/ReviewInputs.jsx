import { useEffect, useMemo, useState } from 'react'
import { API } from './api.js'
import { EvidenceDisclosure, EvidenceFields } from './CoachEvidence.jsx'
import { reviewStamp } from './reviewDetails.js'
import { inputPath, inputRows, inputGroups, filterInputs, readInputArchive } from './reviewInputData.js'
import ReviewInputScoring from './ReviewInputScoring.jsx'
import './ReviewInputs.css'

function EvidenceList({ rows, names, assessment }) {
  const [query, setQuery] = useState('')
  const [group, setGroup] = useState('all')
  const [scope, setScope] = useState('all')
  const filtered = filterInputs(rows, query, group, scope)
  const cited = rows.filter(row => row.here).length
  return <>
    <div className="ri-filters">
      <input type="search" aria-label="Search evidence" placeholder="Search text or ID" value={query}
        onChange={event => setQuery(event.target.value)} />
      <select aria-label="Evidence type" value={group} onChange={event => setGroup(event.target.value)}>
        <option value="all">All types</option>
        {Object.entries(inputGroups).map(([key, label]) => rows.some(row => row.group === key) &&
          <option key={key} value={key}>{label}</option>)}
      </select>
      <select aria-label="Citation filter" value={scope} onChange={event => setScope(event.target.value)}>
        <option value="all">All ({rows.length})</option>
        <option value="here">Cited here ({cited})</option>
        <option value="uncited">No citation</option>
      </select>
    </div>
    <p className="rd-help">{cited} of {rows.length} items cited in {names[assessment]}. Some citations are required.</p>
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
              {!here && id && <span>{citations.length ? 'Cited in another tab' : 'No explicit citation'}</span>}
            </div>
            <p>{text}</p>
            {detail && <EvidenceDisclosure summary="Show details">
              {citations.map(c => <small key={c.assessment + c.label}>{names[c.assessment]} · {c.label}</small>)}
              <EvidenceFields value={detail} />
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

const views = [['evidence', 'Evidence'], ['scoring', 'Scoring & exclusions'],
  ['instructions', 'Instructions'], ['request', 'Full request']]

function InputContent({ archive, review, snapshot, assessment, overall, onOpen }) {
  const [view, setView] = useState('evidence')
  const { request, data } = archive
  const names = { overall: 'Overall', strategy: snapshot.trade ? 'Trade assessment' : 'Setup assessment',
    market: 'Market perspective' }
  const rows = useMemo(() => inputRows(data, review.result, assessment), [data, review.result, assessment])
  return <>
    <div className="ri-status">
      <b>{request ? 'Saved request' : 'Saved evidence only'}</b>
      <span>Cutoff · {reviewStamp(snapshot.cutoff_at)}</span>
      {review.prompt_version && <span>{review.prompt_version}</span>}
    </div>
    {!request && <p className="ri-missing">This review has no archived request. The evidence comes from the saved review.
      The original instructions and complete input cannot be verified.</p>}
    {review.result?.independent_review && <p className="rd-help">All tabs share one request. Highlights show citations for {names[assessment]}.</p>}
    <div className="ri-views" role="group" aria-label="Assessment input views">
      {views.map(([id, label]) => (request || id === 'evidence' || id === 'scoring') &&
        <button type="button" key={id} aria-pressed={view === id} onClick={() => setView(id)}>{label}</button>)}
    </div>
    {view === 'evidence' && <EvidenceList rows={rows} names={names} assessment={assessment} />}
    {view === 'scoring' && <ReviewInputScoring {...{ review, snapshot, assessment, overall, onOpen }} />}
    {view === 'instructions' && <pre className="ri-instructions" tabIndex={0}>{request.instructions}</pre>}
    {view === 'request' && <RequestView request={request} data={data} />}
  </>
}

// Mounted only while this submenu is visible. The reader is keyed by review ID.
export default function ReviewInputs(props) {
  const { review, snapshot } = props
  const path = inputPath(review)
  const [archive, setArchive] = useState(null)
  const [error, setError] = useState(false)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    async function load() {
      try {
        let body = { request: null }
        if (path) {
          const response = await fetch(API + path, { cache: 'no-store', signal })
          if (!response.ok) throw new Error('Saved request unavailable')
          body = await response.json()
        }
        if (!signal.aborted) setArchive(readInputArchive(body, review, snapshot))
      } catch {
        if (!signal.aborted) setError(true)
      }
    }
    load()
    return () => controller.abort()
  }, [path, retry, review, snapshot])
  return <div className="review-overview review-detail review-inputs">
    <h4 className="review-title">Assessment inputs</h4>
    {error ? <div role="alert">Could not load or verify this review’s saved inputs.{' '}
      <button type="button" onClick={() => { setError(false); setRetry(retry + 1) }}>Retry</button>
    </div> : archive ? <InputContent archive={archive} {...props} /> : <p role="status">Loading saved inputs…</p>}
  </div>
}

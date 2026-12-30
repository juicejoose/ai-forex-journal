import { CriticalZoneInput } from './ZoneCard.jsx'
import { useEffect,useRef,useState } from 'react'
import { savedTradeZones } from './tradeZones.js'
import { API } from './api.js'
import { reviewStamp } from './reviewDetails.js'
import { priceBeforeEntry } from './reviewPrices.js'
import { coachLabels,coachReadoutLabels,holdAlignmentText,coachZones,coachRequest,newerCoachEvidence,runningReview,validCoachReview } from './tradeCoach.js'
import { coachAttempt, coachPageSize, loadCoachPage, resolvedCoachAttempt, selectCoachReview } from './coachHistory.js'
import TradeCoachReview, { CoachSignals } from './TradeCoachReview.jsx'
import { ReviewInfoButton } from './ReviewAbout.jsx'
import { OverallPreview } from './CoachEvidence.jsx'
import { SHOW_ASSESSMENT_OUTCOMES } from './assessmentOutcome.js'
import './TradeCoach.css'

async function api(path,options={}) {
  const response=await fetch(`${API}${path}`,{cache:'no-store',...options})
  const value=await response.json().catch(()=>null)
  if(!response.ok) throw new Error(typeof value?.detail==='string' ? value.detail : 'The coach request could not be completed.')
  return value
}

export default function TradeCoach({record,active,latestClose,onBusyChange,onDirtyChange}) {
  const [history, setHistory] = useState({ items: [], total: 0, offset: 0, review: null })
  const { review, offset } = history
  // Keep the currently displayed page intact until both history requests succeed.
  const [pageRequest, requestPage] = useState({ offset: 0 })
  const [form,setForm]=useState(()=>({inherit:true,zones:coachZones(record),observations:''}))
  const [dirty,setDirty]=useState(false),[generating,setGenerating]=useState(false),[loading,setLoading]=useState(false)
  const [error,setError]=useState(''),[notice,setNotice]=useState('')
  const [editing,setEditing]=useState(false)
  const [opened, setOpened] = useState(null)
  const dialog=useRef(null),returnFocus=useRef(null),controller=useRef(null),request=useRef(null)
  const infoDialog = useRef(null)
  const selectSequence=useRef(0),alive=useRef(true)
  const id=record.id,isOpen=record.status==='open',running=runningReview(review)
  function presentHistory(page) {
    setHistory(page)
    setError('')
    if (resolvedCoachAttempt(request.current, page.review)) {
      if (!request.current.edited) {
        setDirty(false)
        if (page.review.status === 'completed') setEditing(false)
      }
      request.current = null
      setNotice(page.review.status === 'completed'
        ? 'Recovered the saved review. Refreshing again will request a new assessment.'
        : 'The previous review failed. You can request a new assessment.')
    }
  }
  useEffect(()=>{onBusyChange?.(generating)},[generating,onBusyChange])
  useEffect(()=>{onDirtyChange?.(dirty)},[dirty,onDirtyChange])
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();onBusyChange?.(false);onDirtyChange?.(false)}},[onBusyChange,onDirtyChange])
  useEffect(()=>{
    if(!active)return
    const abort=new AbortController();let disposed=false
    const sequence=++selectSequence.current
    async function load() {
      setLoading(true)
      try {
        const page = await loadCoachPage(api, id, pageRequest.offset, abort.signal, request.current?.id ?? pageRequest.requestId)
        if(disposed || sequence!==selectSequence.current)return
        presentHistory(page)
      }catch(err){if(!disposed && sequence===selectSequence.current)setError(err.message)}
      finally{if(!disposed)setLoading(false)}
    }
    load()
    return()=>{disposed=true;abort.abort()}
  },[id,active,record.status,pageRequest])
  useEffect(()=>{
    if(!active || !running || generating || loading)return
    const timer=setInterval(()=>{if(document.visibilityState==='visible')requestPage({offset})},5000)
    return()=>clearInterval(timer)
  },[active,running,generating,loading,offset])
  function show(event, edit=false, section='overview'){
    setOpened({ section, reviewId:review?.id })
    returnFocus.current=event.currentTarget
    setEditing(edit)
    dialog.current.showModal()
    dialog.current.scrollTop=0
  }
  function showPremise(event){show(event, false, 'premise')}
  function closeDialog(){setOpened(null);setEditing(false);dialog.current.close();returnFocus.current?.focus()}
  function edit(patch){
    if (request.current) request.current.edited = true
    setForm(current=>({...current,...patch}));setDirty(true);setNotice('')
  }
  async function select(reviewId){
    const sequence=++selectSequence.current;setLoading(true);setError('')
    try{
      const page = await selectCoachReview(api, id, history, reviewId)
      if(alive.current && sequence===selectSequence.current){
        presentHistory(page)
        setEditing(false)
        setOpened(current => current && { section: SHOW_ASSESSMENT_OUTCOMES && current.section === 'outcome' && page.review.status === 'completed'
          ? 'outcome' : 'overview', reviewId })
        dialog.current.scrollTop=0
      }
    }
    catch(err){if(alive.current && sequence===selectSequence.current)setError(err.message)}finally{if(alive.current)setLoading(false)}
  }
  async function generate(event){
    event.preventDefault();if(generating || loading || running)return
    let body
    try{body=coachRequest(form)}catch(err){setError(err.message);return}
    const attempt = coachAttempt(request.current, body)
    const retry = attempt === request.current
    request.current = attempt
    setGenerating(true);setError('');setNotice('Saving evidence and requesting the coach review…')
    controller.current=new AbortController();const timeout=setTimeout(()=>controller.current?.abort(),240000)
    ++selectSequence.current
    try{
      const value=await api(`/trades/${id}/coach-reviews`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,request_id:attempt.id}),signal:controller.current.signal})
      if(!validCoachReview(value,id) || value.request_id !== attempt.id)throw new Error('The review response is unsupported. Reload history before retrying.')
      if(!alive.current)return
      // The saved review may be missing from the old page, even if reloading it fails.
      setHistory({ items: [value], total: null, offset: 0, review: value })
      setDirty(false)
      if(value.status==='completed' && dialog.current){setEditing(false);dialog.current.scrollTop=0}
      if(resolvedCoachAttempt(request.current, value))request.current=null
      const success = retry ? 'Review retrieved for this request. Check its saved cutoff.' : 'Coach review saved with its evidence.'
      setNotice(value.status==='completed' ? success : value.error_message || 'Review running. Reload history to check progress.')
      requestPage({offset:0, requestId:attempt.id})
    }catch(err){if(alive.current){setError(err.name==='AbortError' ? 'The request timed out. Reload history before retrying in case it is still running.' : err.message);setNotice('')}}
    finally{clearTimeout(timeout);if(alive.current)setGenerating(false)}
  }
  const stale=newerCoachEvidence(review,latestClose),snapshot=review?.snapshot,result=review?.result
  const labels = coachReadoutLabels(snapshot)
  const alignment = snapshot && holdAlignmentText(review.hold_alignment, snapshot.trade.direction, snapshot.covers_latest_close)
  const previousVersion = snapshot && (snapshot.trade_revision ?? 0) !== (record.revision ?? 0)
  const priceWarning = snapshot && priceBeforeEntry(snapshot) && <p className="coach-stale">
    Pips unavailable. The reference price predates entry.
    {snapshot.unrealized?.pips != null && ' Disregard any pip result in the original review or request.'}
  </p>
  const afterExit=record.exit && snapshot && Date.parse(snapshot.cutoff_at)>Date.parse(record.exit.exit_at)
  return <div className="trade-coach-card">
    <div className="trade-score-heading"><h4>AI Coach</h4>
      <button className="trade-score-evidence-link" type="button" onClick={e=>show(e)}
        aria-haspopup="dialog" aria-label="Expand AI Coach">Expand <span aria-hidden="true">↗</span></button>
    </div>
    <div className="coach-card-body" role="region" aria-label="Coach review summary" tabIndex={0}>
      {generating || running ? <strong>Review in progress</strong> :
        previousVersion ? <><strong>Trade edited since review</strong><p>Expand to see the earlier review.</p></> :
        result ? <>
          {priceWarning}
          {result.overall_assessment && <OverallPreview review={review} snapshot={snapshot} />}
          {labels || alignment ? <CoachSignals review={review} labels={labels} alignment={alignment} compact /> :
            <strong>{coachLabels[result.assessment]}</strong>}
          {!result.overall_assessment && <p className="coach-excerpt">{result.summary}</p>}
          <div className="coach-card-meta">
            {review.cutoff_at && <small>Cutoff {reviewStamp(review.cutoff_at)}</small>}
            {SHOW_ASSESSMENT_OUTCOMES && <button type="button" className="trade-score-evidence-link" aria-haspopup="dialog"
              onClick={event=>show(event,false,'outcome')}>Outcome ↗</button>}
            {result.premise_checks?.length > 0 && <button type="button" className="trade-score-evidence-link" aria-haspopup="dialog"
              onClick={showPremise}>Your trade premise ↗</button>}
          </div>
        </> : <>
          <strong>{loading ? 'Loading review…' : review?.status==='failed' ? 'Review unavailable' : 'No review yet'}</strong>
          {isOpen && !loading && <p>Review the factors, zones and changes since entry.</p>}
        </>}
      {!isOpen && stale && <p className="coach-stale">Newer completed candles outside this review</p>}
      {!isOpen && <p>{review ? 'Historical open-trade review · trade now closed' : 'No open-trade review was saved.'}</p>}
      {error && <p className="trade-error" role="alert">{error}</p>}
    </div>
    {isOpen && <div className="coach-refresh-row">
      <button type="button" disabled={generating || running} onClick={e=>show(e,true)}>{result ? 'Refresh coach' : 'Review trade'}</button>
      {stale && <span className="coach-stale">New H4 closes available</span>}
    </div>}
    <dialog ref={dialog} className="coach-dialog trade-review-dialog" onCancel={event=>{event.preventDefault();closeDialog()}} aria-label="AI coach review">
      <header>
        <div>
          <h3 title={record.entry.title}>AI Coach · {record.entry.title || 'EUR/USD trade'}</h3>
          <span>{snapshot?.trade.direction ?? record.entry.direction}{snapshot && ` · Cutoff ${reviewStamp(snapshot.cutoff_at)}`}</span>
        </div>
        {snapshot && opened && !editing && <ReviewInfoButton dialog={infoDialog} />}
        {isOpen && <button type="button" aria-expanded={editing} onClick={()=>{setEditing(!editing);dialog.current.scrollTop=0}}>
          {editing ? 'Hide draft' : 'New review inputs'}{dirty && ' · Unsaved'}
        </button>}
        <button type="button" onClick={closeDialog}>Close</button>
      </header>
      {error && <p className="trade-error" role="alert">{error}</p>}{notice && <p className="trade-notice" role="status">{notice}</p>}
      {isOpen && editing && <form onSubmit={generate} className="trade-form"><fieldset disabled={generating || running}>
          <p className="trade-help">Review trade requests a paid AI review. It sends your notes, zones, trade evidence and the economic calendars saved at entry and review. Chart refreshes never call the coach.</p>
          <label><span>Current observations (optional)</span><textarea rows={3} maxLength={5000} value={form.observations} onChange={e=>edit({observations:e.target.value})} placeholder="What changed or concerns you? These notes are separate from entry reasoning." /></label>
          <label className="coach-checkbox"><input type="checkbox" checked={form.inherit} onChange={e=>edit({inherit:e.target.checked})} />Use zones saved with trade ({savedTradeZones(record.context).length})</label>
          {!form.inherit && <><p className="trade-help">These zones apply to this review only. Add an origin for historical patterns. Without one, critical zones use every completed close since entry.</p>
            {form.zones.map((zone,index)=><div className="coach-zone" key={zone.key}><label>Name<input maxLength={80} value={zone.label} onChange={e=>edit({zones:form.zones.map((z,i)=>i===index ? {...z,label:e.target.value}:z)})} /></label>
              <label>Type<select value={zone.kind} onChange={e=>edit({zones:form.zones.map((z,i)=>i===index ? {...z,kind:e.target.value}:z)})}><option value="support">Support</option><option value="resistance">Resistance</option></select></label>
              {['lower','upper'].map(key=><label key={key}>{key==='lower' ? 'Lower price':'Upper price'}<input inputMode="decimal" value={zone[key]} onChange={e=>edit({zones:form.zones.map((z,i)=>i===index ? {...z,[key]:e.target.value}:z)})} /></label>)}
              <label>Origin · {Intl.DateTimeFormat().resolvedOptions().timeZone}<input type="datetime-local" value={zone.originAt} onChange={e=>edit({zones:form.zones.map((z,i)=>i===index ? {...z,originAt:e.target.value}:z)})} /></label>
              <CriticalZoneInput zone={zone} onChange={patch=>edit({zones:form.zones.with(index, {...zone, ...patch})})} />
              <button type="button" onClick={()=>edit({zones:form.zones.filter((_,i)=>i!==index)})}>Remove zone</button></div>)}
            <button type="button" disabled={form.zones.length>=8} onClick={()=>edit({zones:[...form.zones,{key:crypto.randomUUID(),label:'',kind:'support',timeframe:'H4',lower:'',upper:'',originAt:''}]})}>Add zone</button></>}
          <p className="trade-help">Recorded stop and target are initial levels, not confirmed current levels. The coach cannot infer a stop change from price movement.</p>
          <button type="submit" className="trade-primary" disabled={loading}>{generating ? 'Reviewing…' : 'Review trade'}</button>
        </fieldset></form>}
      {running && !generating && <p role="status">Review in progress</p>}
      {review?.error_message && <p className="trade-error">{review.error_message}</p>}
      {snapshot && opened && !editing && <>
        {priceWarning}
        {!isOpen && <p className="coach-stale">This trade has closed. The coach reviewed it while it was marked open.</p>}
        {previousVersion && <p className="coach-stale">Earlier trade details · {snapshot.trade.direction} · revision {snapshot.trade_revision ?? 0}</p>}
        {stale && <p className="coach-stale">Newer completed candles are available. This review does not cover them.</p>}
        {dirty && <p className="coach-stale">Draft inputs differ from the saved review.</p>}
        {afterExit && <p className="coach-stale">This review was captured after the recorded exit. Its evidence includes post-exit context.</p>}
        <TradeCoachReview key={review.id} review={review} record={record} labels={labels} alignment={alignment} infoDialog={infoDialog}
          onSectionChange={section=>setOpened({section,reviewId:review.id})}
          initialSection={opened.reviewId === review.id ? opened.section : undefined} />
      </>}
      <section className="coach-history">
        <div className="trade-row">
          <h4>Saved reviews{history.total != null && ` (${history.total})`}</h4>
          {history.items.length>0 && <select aria-label="Choose review" value={review?.id ?? ''} disabled={generating || loading} onChange={e=>select(e.target.value)}>
            {!review && <option value="" disabled>Choose a review</option>}
            {history.items.map(item=><option key={item.id} value={item.id}>{reviewStamp(item.created_at)} · {item.status}</option>)}
          </select>}
          <button type="button" disabled={generating || loading} onClick={()=>requestPage({offset: request.current ? 0 : offset})}>Reload history</button>
        </div>
        {running && <p className="trade-help">An interrupted review expires after five minutes. You can start a new review then; it captures fresh evidence.</p>}
        {running && isOpen && <button type="button" disabled={generating || loading} onClick={()=>{request.current=null;setHistory({...history, review:null});setNotice('Start a new review using the form above. The server will reject it if the previous request has not expired.');setEditing(true);dialog.current.scrollTop=0}}>New request after interruption</button>}
        {history.total > coachPageSize && <div className="trade-row">
          <button type="button" disabled={!offset || generating || loading} onClick={()=>requestPage({offset:offset-coachPageSize})}>Newer</button>
          <span>{offset+1}–{Math.min(offset+coachPageSize,history.total)}</span>
          <button type="button" disabled={offset+coachPageSize>=history.total || generating || loading} onClick={()=>requestPage({offset:offset+coachPageSize})}>Older</button>
        </div>}
      </section>
    </dialog>
  </div>
}

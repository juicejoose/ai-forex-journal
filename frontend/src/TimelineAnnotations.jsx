import { useEffect, useRef } from 'react'
import { chartStamp } from './marketChartData.js'
import { inputGroups } from './reviewInputData.js'
import './TimelineAnnotations.css'

const summaries = {
  news: 'News summary only', schedule: 'Calendar as a whole',
  structure_detail: 'Structure summary', critical_zone: 'Combined zone check',
}

function References({ items, onPick }) {
  return <ul className="se-records">
    {items.map(({ group, id, uses, text, target, label, summary }) => <li key={group + '-' + id}>
      <div>
        <div className="se-record-meta"><b className="se-cited">{uses.join(' · ')}</b>
          <span>{inputGroups[group]} · {id}</span>{summary && <span>{summaries[summary]}</span>}
        </div>
        {text}
      </div>
      {target && onPick && <button type="button" onClick={event => onPick(target, event)}>Show {label}</button>}
    </li>)}
  </ul>
}

function EventList({ items, onPick }) {
  if (!items.length) return null
  return <ul className="se-records">
    {items.map(item => {
      const schedule = item.kind === 'schedule'
      const status = item.cited ? 'Cited here' : item.groupCited
        ? (schedule ? 'Calendar cited' : 'Summary cited') : 'Available'
      return <li key={item.id}>
        <div>
          <div className="se-record-meta">
            <b>{item.at === null ? 'Publication time unknown' : chartStamp(item.at)}</b>
            <span>{schedule ? 'Schedule · timing only' : 'Official result'}</span>
            <span className={item.cited ? 'se-cited' : ''}>{status}</span>
          </div>
          <b>{item.currency}</b>{' '}<a href={item.url} target="_blank" rel="noreferrer">{item.title}</a>
          {item.result && <div>{item.result}</div>}
          <div className="se-record-meta">{item.origins.join(' · ')}
            {item.upcomingAtEntry && ' · Upcoming at entry'}
            {!item.target && !item.upcoming && item.at !== null && ' · No matching saved H4'}
          </div>
        </div>
        {item.target && onPick && <button type="button" onClick={event => onPick(item.target, event)}>Show H4</button>}
      </li>
    })}
  </ul>
}

function Economics({ events, notes, onPick }) {
  const upcoming = events.filter(item => item.upcoming)
  const past = events.filter(item => !item.upcoming)
  return <>
    <p>New York time at the saved cutoff. A schedule shows timing only. Calendar and summary citations apply to the group as a whole.</p>
    {upcoming.length > 0 && <><h5>Upcoming at cutoff · off chart</h5><EventList items={upcoming} /></>}
    {past.length > 0 && <><h5>Past events and available results</h5><EventList items={past} onPick={onPick} /></>}
    {notes.map(note => <p key={note}>{note}</p>)}
  </>
}

export default function TimelineAnnotations({ annotations, active, panel, setPanel, onPick, onOpen }) {
  const { citations, events, markers } = annotations
  const tools = useRef(null)
  useEffect(() => {
    if (!panel) return
    const toolbar = tools.current
    const content = toolbar.closest('.review-content')
    // Make the first result visible even in a short phone popup.
    if (content && toolbar.getBoundingClientRect().bottom + 120 > content.getBoundingClientRect().bottom) {
      toolbar.scrollIntoView({ block: 'center' })
    }
  }, [panel, active?.id])
  function toggle(id) {
    setPanel(panel === id ? null : id)
  }
  return <div className="se-annotations">
    <div className="se-annotation-tools" ref={tools}>
      <button type="button" aria-expanded={panel === 'citations'} onClick={() => toggle('citations')}>
        <i className="se-citation-key" />AI citations <b>{citations.length}</b>
      </button>
      <button type="button" aria-expanded={panel === 'events'} onClick={() => toggle('events')}>
        <i className="se-event-key" />Economic events <b>{events.length}</b>
      </button>
      {active?.events ? <button type="button" aria-expanded={panel === 'point'} onClick={() => toggle('point')}>
        Selected H4
      </button> : markers.length > 0 && <span>Select a marked candle for details</span>}
    </div>
    {panel && <div className="se-annotation-panel" key={panel + active?.id}>
      {panel === 'citations' && <>
        <p>Only explicit references in this tab count, including required ones. The AI may have considered other inputs.
          Squares mark citations tied to one H4. A cited range does not single out each candle.</p>
        {!citations.length && <p>No explicit citations could be verified for this assessment.</p>}
        <References items={citations} onPick={onPick} />
        {onOpen && <button type="button" onClick={() => onOpen('inputs', 'evidence')}>View all assessment inputs</button>}
      </>}
      {panel === 'events' && <Economics {...annotations} onPick={onPick} />}
      {panel === 'point' && active?.events && <>
        {active.events.length > 0 && <><h5>Economic events</h5><EventList items={active.events} /></>}
        {active.citations.length > 0 && <><h5>Cited here</h5><References items={active.citations} /></>}
      </>}
    </div>}
  </div>
}

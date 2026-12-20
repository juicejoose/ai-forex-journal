import { chartStamp, chartTime } from './marketChartData.js'
import './TradeEventCard.css'

function EventTable({events}) {
  return <table><thead><tr><th scope="col">New York time</th><th scope="col">Currency</th><th scope="col">Event</th></tr></thead>
      <tbody>{events.map(e=><tr key={e.at+e.title}><td><time dateTime={e.at}>{chartStamp(chartTime(e.at))}</time></td>
        <td>{e.currency}</td><td><a href={e.url} target="_blank" rel="noreferrer">{e.title}</a></td></tr>)}</tbody></table>
}

export default function TradeEventCard({calendar, title = 'Upcoming events'}) {
  const {data,error,cutoff,archived} = calendar
  const sources = data?.sources.filter(s=>s.scope === 'schedule' && s.in_window) ?? []
  const allAvailable = sources.length > 0 && sources.every(s=>s.status === 'current')
  const checks = sources.map(s=>chartTime(s.checked_at)).filter(Number.isFinite)
  const gaps = sources.filter(s=>s.status !== 'current')
  const events = data?.upcoming ?? []
  return <section className="trade-event-card" aria-label="Upcoming economic events" tabIndex={0}>
    <h4>{title}{cutoff != null && <span>Fed · ECB · BLS</span>}</h4>
    {cutoff != null
      ? <p className="trade-help">7 days from {chartStamp(cutoff)}{archived && data && ' · Archived schedule'}</p>
      : <p className="trade-help">Next 7 days · Fed, ECB &amp; BLS{gaps.length > 0 && ' · Limited coverage'}</p>}
    {error && <p role="status">{error} {data && 'Showing the last calendar received.'}</p>}
    {!data && !error && <p role="status">{cutoff != null
      ? 'No calendar records were available at this cutoff. Upcoming events are unknown.'
      : 'Loading calendar…'}</p>}
    {events.length > 0 && <EventTable events={events} />}
    {data && !events.length && <p>{allAvailable && !error ? 'No events scheduled in the next 7 days.' : 'No upcoming events in the available data.'}</p>}
    {data?.recent?.length > 0 && <details><summary>Past 7 days · scheduled events ({data.recent.length})</summary>
      <EventTable events={[...data.recent].reverse()} /></details>}
    {gaps.map(s=><p className="trade-help" key={s.source}>{s.source.includes('bls.gov') ? 'BLS CPI' : s.source.includes('ecb.europa.eu') ? 'ECB' : 'Fed'} calendar {s.status}{s.reference_verified_at && ' · using published schedule verified '+chartStamp(chartTime(s.reference_verified_at))}{s.checked_at && ' · last verified '+chartStamp(chartTime(s.checked_at))}.</p>)}
    {checks.length > 0 && <small>Oldest schedule check · {chartStamp(Math.min(...checks))}</small>}
  </section>
}

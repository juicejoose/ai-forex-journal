import { ZoneHistoryDetails } from './CoachEvidence.jsx'
import { assessmentTimeline } from './assessmentTimeline.js'
import { chartStamp, chartTime } from './marketChartData.js'
import { patternLabel, patternNames } from './setupPatterns.js'
import { capturedZoneMatch, patternReading, savedZonePeriods, tradeZoneNotice, tradeZoneReading } from './reviewZoneComparison.js'
import ZoneRolePanel, { RoleBadge } from './ZoneRolePanel.jsx'
import { savedRole } from './zoneRoles.js'
import './ReviewZoneEvidence.css'

const stamp = value => chartTime(value) === null ? 'Unavailable' : chartStamp(chartTime(value))
const position = value => ({ above: 'Above', below: 'Below', inside: 'Inside' })[value] ?? 'Unavailable'
const plural = (n, label) => n + ' ' + label + (n === 1 ? '' : 's')

function MatchStatus({ reading, side }) {
  const { match, message } = reading
  if (match) return <span data-relation={match.relation}>
    {match.relation === 'supports' ? 'Supports your ' : 'Challenges your '}{side}
  </span>
  return <span>{message}</span>
}

function ZonePicker({ readings, active, onSelect, side }) {
  if (readings.length < 2) return null
  return <div className="zc-picker" role="group" aria-label="Choose a saved zone">
    {readings.map(({ zone, reading }) => <button type="button" key={zone.id} data-zone={zone.kind}
      aria-pressed={zone.id === active.id} onClick={() => onSelect(zone.id)}>
      <b>{zone.label}</b>
      <span>{savedRole(zone) && 'Original '}{zone.kind} · {zone.lower}–{zone.upper}</span>
      <RoleBadge value={savedRole(zone)} />
      <MatchStatus reading={reading} side={side} />
    </button>)}
  </div>
}

function ZoneSnapshot({ zone, reading, side, onChart, notice, trade }) {
  const { history, patterns, price_position: at, distance_pips: distance } = zone
  const pending = patterns.recent_breakouts?.find(item => item.status === 'pending')
  const limit = patterns.rules?.retest_window_candles
  const reference = ['above', 'below'].includes(at) && Number.isFinite(distance)
    ? plural(distance, 'pip') + ' ' + at : position(at)
  return <section className="zc-snapshot" data-zone={zone.kind} aria-label="Selected zone">
    <div className="zc-level">
      <span>{savedRole(zone) && 'Original '}{zone.kind}</span><h5>{zone.label}</h5><span>{zone.lower} – {zone.upper}</span>
      {onChart && <button type="button" onClick={onChart}>View on chart <span aria-hidden="true">→</span></button>}
    </div>
    <dl>
      <div>
        <dt>Latest H4 pattern{savedRole(zone) && ' · Original role'}</dt>
        <dd>
          {reading.match && <strong>{patternLabel(reading.match)}</strong>}
          <MatchStatus reading={reading} side={side} />
        </dd>
      </div>
      <div><dt>H4 close</dt><dd>{position(zone.last_close_position)}</dd></div>
      <div><dt>Reference price</dt><dd>{reference}</dd></div>
      <div><dt>Zone history</dt><dd>{history.coverage_start ? plural(history.visit_count, 'visit') : 'Unavailable'}</dd></div>
    </dl>
    {notice && <small>{notice}</small>}
    {pending && <small>Retest pending at {trade ? 'review' : 'capture'}{Number.isInteger(limit) && Number.isInteger(pending.observed_candles) &&
      ` · ${pending.observed_candles} of ${limit} H4 candles observed since the breakout`}</small>}
    {history.status === 'partial_history' && <small>Partial history · Totals cover observed candles only.</small>}
  </section>
}

function Frequency({ period, kind }) {
  const reading = patternReading(period, kind)
  if (!reading) return <td aria-label="Unavailable">—</td>
  return <td>
    <div className="zc-reading">
      <b>{reading.count}</b>
      <span aria-hidden="true"><span style={{ width: reading.rate + '%' }} /></span>
      <span>{reading.rate} / 100</span>
    </div>
  </td>
}

function ZonePatterns({ zone, match, trade }) {
  const { history } = zone
  if (!history.coverage_start) return <p>{history.status === 'not_requested'
    ? 'No zone origin was recorded.' : 'No H4 candle had closed since this zone’s origin.'}</p>
  const periods = savedZonePeriods(zone, trade)
  return <>
    <table className="zc-table" aria-label={'H4 pattern comparison for ' + zone.label}>
      <thead><tr>
        <th scope="col">Pattern <small>{savedRole(zone) ? 'Original role' : 'Count and rate'}</small></th>
        {periods.map(period => <th key={period.name} scope="col">
          {period.name}<small>{plural(period.eligible_closes, 'eligible close')}</small>
        </th>)}
      </tr></thead>
      <tbody>{Object.entries(patternNames).map(([kind, label]) => <tr key={kind}>
        <th scope="row">{label}</th>
        {periods.map(period => <Frequency key={period.name} period={period} kind={kind} />)}
      </tr>)}</tbody>
    </table>
    <small className="zc-note">Bars show matches per 100 H4 closes with a preceding candle. {trade
      ? 'A close at entry counts toward “Through entry”. '
      : 'A close at the range start counts toward “Before range”. '}
      {periods.some(p => !p.eligible_closes) && 'A dash means no eligible closes. '}Visits and patterns add no strategy points.</small>
    <div className="zc-history">
      <h5>Saved history</h5>
      <small>{stamp(history.coverage_start)} – {stamp(history.coverage_end)}</small>
      <ZoneHistoryDetails setup={!trade} history={history} periods={periods} matches={match ? [match] : []} formatTime={stamp} />
    </div>
  </>
}

function TradeIntro({ summary, snapshot, priceAction }) {
  const { trade, cutoff_at, data_through } = snapshot
  return <>
    <small>Entry · {stamp(trade.entry_at)} → Review · {stamp(cutoff_at)}</small>
    <div className="zc-price">
      <b>Price action · {priceAction}</b>
      <small>Last saved H4 close · {stamp(data_through)}</small>
    </div>
    {summary && <div className="zc-analysis">
      <h5>AI Coach · Trade summary</h5>
      <p>{summary}</p>
    </div>}
  </>
}

function SetupIntro({ review, snapshot, count, showAnalysis }) {
  const { custom } = review.score_context
  return <>
    <small>Custom range · {stamp(custom.start)} → {stamp(custom.end)}</small>
    {snapshot.zones?.length > count && <small>Only zones with a saved origin and history are included.</small>}
    {snapshot.prior_session_context && <small>The latest H4 belongs to the previous completed session.</small>}
    {showAnalysis && review.result.zone_comparison && <div className="zc-analysis">
      <h5>AI comparison{count > 1 && ' · All reviewed zones'}</h5>
      <p>{review.result.zone_comparison}</p>
    </div>}
  </>
}

export default function ReviewZoneEvidence({ review, snapshot, zones, zoneId, onSelect, onOpen, priceAction, assessment }) {
  const trade = Boolean(snapshot.trade)
  const showAnalysis = assessment === 'strategy'
  const side = (snapshot.trade ?? snapshot.entry).direction
  const readings = zones.map(zone => ({
    zone,
    reading: trade ? tradeZoneReading(zone, snapshot) : {
      match: capturedZoneMatch(zone, snapshot.data_through),
      message: zone.patterns.windows.in_range.eligible_closes ? 'No directional match' : 'No eligible closes',
    },
  }))
  const { zone, reading } = readings.find(item => item.zone.id === zoneId) ?? readings[0]
  const chartId = 'zone-' + zone.id
  const canShowPrice = review.status === 'completed' &&
    assessmentTimeline(review, snapshot, assessment)?.rows.some(row => row.id === chartId && row.band)
  return <div className="review-overview se-zone-comparison">
    <div className="zc-heading">
      <h4 className="review-title">Zone comparison</h4>
      <span>{plural(zones.length, 'zone')} reviewed</span>
    </div>
    {trade ? <TradeIntro summary={showAnalysis && review.result?.summary} snapshot={snapshot} priceAction={priceAction} />
      : <SetupIntro review={review} snapshot={snapshot} count={zones.length} showAnalysis={showAnalysis} />}
    <ZonePicker readings={readings} active={zone} onSelect={onSelect} side={side} />
    <ZoneSnapshot zone={zone} reading={reading} side={side} trade={trade} notice={trade && tradeZoneNotice(zone, snapshot)}
      onChart={canShowPrice ? () => onOpen('timeline', chartId) : null} />
    <ZoneRolePanel key={'roles-' + zone.id} zone={zone} boundaryLabel={trade ? 'At entry' : 'At range start'} />
    <ZonePatterns key={zone.id} zone={zone} match={reading.match} trade={trade} />
  </div>
}

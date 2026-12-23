import { ageLabel, breakName } from './reviewMarketContext.js'
import { reviewStamp } from './reviewDetails.js'
import { EvidenceDisclosure } from './CoachEvidence.jsx'

const labels = {
  higher: { high: 'Higher high', low: 'Higher low' },
  lower: { high: 'Lower high', low: 'Lower low' },
  equal: { high: 'Equal highs', low: 'Equal lows' },
}

export function SwingPairs({ structure }) {
  const sequence = structure.persistence
  return <>
    {['high', 'low'].map(key => {
      const points = structure[key + 's']
      const latest = points.at(-1)
      const label = labels[latest?.comparison]?.[key]
      return <div key={key}>
        <div className="rd-swing">
          <span>{label ?? (key === 'high' ? 'Highs' : 'Lows')}</span>
          <b>{points.length === 2 ? points.map(p => p.price.toFixed(5)).join(' → ') : 'Awaiting a pair'}</b>
        </div>
        {latest && <small>Confirmed {ageLabel(latest.confirmed_bars_ago)}</small>}
      </div>
    })}
    {sequence && <div className="rd-swing rd-persistence">
      <span>Persistence</span>
      <b className="rd-pill" data-tone="market">{sequence.strength}</b>
    </div>}
  </>
}

export function StructureBreaks({ structure }) {
  const event = structure.breaks.at(-1)
  return <section className="rd-metric">
    <h5>Latest swing break {event && <span className="rd-pill" data-tone={event.direction === 'up' ? 'positive' : 'negative'}>
      {breakName(event)}
    </span>}</h5>
    {event ? <>
      <b>{event.kind === 'bos' ? 'Break of structure' : 'Change of character'}</b>
      <small>{reviewStamp(event.break_close)} · {ageLabel(event.bars_ago)}</small>
      <div className="rd-swing">
        <span>{event.direction === 'up' ? 'Swing high' : 'Swing low'}</span>
        <b>{event.level.toFixed(5)}</b>
      </div>
      <div className="rd-swing"><span>Breaking close</span><b>{event.close.toFixed(5)}</b></div>
      <small>{event.kind === 'bos' ? 'Continued' : 'Challenged'} the {event.prior_direction} structure at that close.
        {event.kind === 'choch' && ' A reversal remains unconfirmed.'}</small>
    </> : <small>No classified break in this window. A break requires a clear prior trend and an H4 close beyond a confirmed swing.</small>}
  </section>
}

export function RangeCheck({ check }) {
  return <section className="rd-metric">
    <h5>Six-candle range {check && <span className="rd-pill" data-tone={check.possible_range ? 'caution' : 'muted'}>
      {check.possible_range ? 'Possible consolidation' : 'Above threshold'}
    </span>}</h5>
    {check ? <>
      <div className="rd-swing"><span>High to low</span><b>{check.range_pips.toFixed(1)} pips</b></div>
      <div className="rd-swing"><span>2 × prior ATR14</span><b>{check.limit_pips.toFixed(1)} pips</b></div>
      <small>{check.low.toFixed(5)} – {check.high.toFixed(5)} · Includes wicks</small>
      <small>ATR14 was {check.prior_atr_pips.toFixed(1)} pips before the first of these six closes.</small>
    </> : <small>Insufficient completed history or no positive prior ATR14.</small>}
  </section>
}

export function StructureRules({ structure }) {
  const sequence = structure.persistence
  return <EvidenceDisclosure summary="Structure rules and recent breaks">
    <ul className="rd-lines">
      <li><b>Swing persistence</b>
        {sequence && <small>Consecutive moves in the same direction · Highs {sequence.high_steps} · Lows {sequence.low_steps}</small>}
        <small>The shorter of the two runs sets the label. One step is emerging, two are established and three or more are persistent. Mixed swings have no persistence label.</small>
      </li>
      <li><b>Breaks of structure (BOS) and changes of character (CHoCH)</b>
        <small>Only the first H4 close strictly beyond the latest confirmed high or low counts. A break with the prior direction is BOS. A break against it is CHoCH. Both require a clear prior direction.</small>
      </li>
      <li><b>Possible consolidation</b>
        <small>The high-to-low range of six completed H4 candles must be at most twice the ATR14 immediately before the window. This check adds no directional points.</small>
      </li>
      {structure.break_count > 0 && <li><b>Latest {structure.breaks.length} of {structure.break_count} classified breaks</b></li>}
      {structure.breaks.slice().reverse().map(event => <li key={event.break_close}>
        <b>{breakName(event)} · {reviewStamp(event.break_close)}</b>
        <small>Close {event.close.toFixed(5)} · Level {event.level.toFixed(5)} · Prior structure {event.prior_direction}</small>
        <small>Swing {reviewStamp(event.swing_close)} · Confirmed {reviewStamp(event.confirmed_at)}</small>
      </li>)}
    </ul>
  </EvidenceDisclosure>
}

import { componentNames, signedPoints } from './assessmentWeighting.js'
import { overallLabels } from './assessmentInputs.js'
import { reviewStamp } from './reviewDetails.js'
import './AssessmentWeighting.css'

const families = [
  ['Four-factor strategy', 55, ['latest', 'earlier_trade', 'earlier_custom', 'before_custom']],
  ['H4 structure', 20, ['structure', 'persistence']],
  ['Zone reactions', 15, ['zones']],
  ['Higher timeframes', 10, ['daily', 'weekly']],
]

const eventNames = { retest_held: 'Held retest', rejection: 'Rejection', breakout: 'Breakout',
  opposed: 'Equally strong opposing matches', no_match: 'No rule match' }

function reading(part, maximum) {
  if (part.candle_count === 0) return 'Empty period · weight redistributed'
  if (part.points === null) return 'Unavailable'
  if (part.candle_count) {
    const count = part.candle_count
    return count + ' H4 · ' + (count === 1 ? 'net ' : 'avg net ') +
      (part.net_score > 0 ? '+' : '') + part.net_score.toFixed(2) + '/' + maximum
  }
  if (part.key === 'zones') return eventNames[part.event]
  if (part.key === 'persistence') {
    if (!part.strength) return 'Mixed swings'
    const age = part.confirmed_bars_ago
    return part.strength + ' · ' + (age === 0 ? 'just confirmed' : age + (age === 1 ? ' close ago' : ' closes ago'))
  }
  return part.direction
}

function Family({ title, weight, parts, maximum }) {
  const available = parts.filter(p => p.points !== null)
  const subtotal = available.length ? Number(available.reduce((total, p) => total + p.points, 0).toFixed(2)) : null
  return <section className="weight-family">
    <h5>{title}<span>{weight}%</span>
      <b data-tone={subtotal > 0 ? 'positive' : subtotal < 0 ? 'negative' : 'muted'}>{signedPoints(subtotal)}</b>
    </h5>
    {parts.map(p => <div className="weight-row" key={p.key}
      data-tone={p.points > 0 ? 'positive' : p.points < 0 ? 'negative' : 'muted'}>
      <div>{componentNames[p.key]}<small>{reading(p, maximum)}</small></div>
      <span className="weight-track" aria-hidden="true">
        {p.points !== null && <i style={{ width: (Math.abs(p.points) / 55 * 50) + '%',
          [p.points < 0 ? 'right' : 'left']: '50%' }} />}
      </span>
      <span>{p.weight}%</span>
      <b>{signedPoints(p.points)}</b>
    </div>)}
  </section>
}

export default function AssessmentWeighting({ overall }) {
  const { components, score, side, coverage, max_points: maximum, limitation } = overall.weighting
  if (limitation) return <div className="rd-insight">
    <h5>{overall.label}</h5>
    <p>{limitation === 'no_new_close'
      ? 'No H4 candle closed during the trade before this review. The entry score is only a baseline.'
      : 'The required completed strategy reading was unavailable at the cutoff. No score was assigned.'}</p>
  </div>
  return <div className="weighting">
    <div className="weight-head">
      <strong>{overall.weighting.overrides
        ? 'Baseline · ' + overallLabels[overall.weighting.verdict] + ' · ' + signedPoints(score) + '/100' : overall.label}</strong>
      <span>Evidence coverage <b>{coverage}%</b></span>
    </div>
    {overall.adjusted && <p>Official verdict · <b>{overallLabels[overall.verdict]}</b>. See Conditional overrides for the rule that changed the label.</p>}
    <p>Positive points support your {side}. Negative points challenge it. This measures evidence alignment and does not predict win probability.</p>
    <div className="weight-row weight-key"><span>Input</span><span>Opposes · Supports</span><span>Weight</span><span>Points</span></div>
    {families.map(([title, weight, keys]) => <Family key={title} title={title} weight={weight}
      parts={components.filter(p => keys.includes(p.key))} maximum={maximum} />)}
    <div className="weight-total">Total alignment <b>{signedPoints(score)} / 100</b></div>
    <details>
      <summary>Calculation and candle ranges</summary>
      <p>Each completed H4 close counts once. The market net divided by {maximum} is multiplied by the period weight.
        A short reverses the sign. Empty periods share their weight across the other strategy periods.</p>
      {components.filter(c => c.candle_count > 0).map(c => <p key={c.key}><b>{componentNames[c.key]}</b> · {reviewStamp(c.start)} – {reviewStamp(c.end)}
        {c.points !== null && <> · {c.weight} × {side === 'short' ? '−(' : ''}{c.net_score.toFixed(3)}{side === 'short' ? ')' : ''} ÷ {maximum} ≈ {signedPoints(c.points)} pts</>}
      </p>)}
      <p>Fresh swing sequences earn up to five extra points in the swing direction. A persistent sequence earns five, an established sequence earns two and a half.
        The latest confirmation must be among the last six closes.</p>
      <p>Only the strongest zone reaction at the latest close counts. A held retest earns up to 15, a rejection 12 and a breakout 10.
        Equal opposing matches cancel. Daily and weekly direction contribute up to seven and three points.</p>
      <p>Coverage counts the weights with usable evidence, including neutral readings. Missing inputs show a dash. The total stays on the same scale.</p>
      <p>Support starts at +25 and strong support at +60. Opposition starts at −25 and strong opposition at −60.
        Between −25 and +25, opposing contributions give mixed evidence. Otherwise the reading is neutral.</p>
    </details>
  </div>
}

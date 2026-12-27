import { componentNames, componentReading, signedPoints } from './assessmentWeighting.js'
import { reviewStamp } from './reviewDetails.js'
import './AssessmentWeighting.css'

const families = [
  ['Four-factor strategy', 55, ['latest', 'earlier_trade', 'earlier_custom', 'before_custom']],
  ['H4 structure', 20, ['structure', 'persistence']],
  ['Zone reactions', 15, ['zones']],
  ['Higher timeframes', 10, ['daily', 'weekly']],
]

function Family({ title, weight, parts, maximum }) {
  const available = parts.filter(p => p.points !== null)
  const subtotal = available.length ? Number(available.reduce((total, p) => total + p.points, 0).toFixed(2)) : null
  return <section className="weight-family">
    <h5>{title}<span>{weight}%</span>
      <b data-tone={subtotal > 0 ? 'positive' : subtotal < 0 ? 'negative' : 'muted'}>{signedPoints(subtotal)}</b>
    </h5>
    {parts.map(p => <div className="weight-row" key={p.key}
      data-tone={p.points > 0 ? 'positive' : p.points < 0 ? 'negative' : 'muted'}>
      <div>{componentNames[p.key]}<small>{componentReading(p, maximum)}</small></div>
      <span className="weight-track" aria-hidden="true">
        {p.points !== null && <i style={{ width: (Math.abs(p.points) / 55 * 50) + '%',
          [p.points < 0 ? 'right' : 'left']: '50%' }} />}
      </span>
      <span>{p.weight}%</span>
      <b>{signedPoints(p.points)}</b>
    </div>)}
  </section>
}

function WeightHeader() {
  return <div className="weight-row weight-key"><span>Input</span><span>Opposes · Supports</span><span>Weight</span><span>Points</span></div>
}

export function ScoreContribution({ weighting, component }) {
  if (!weighting || weighting.limitation) return null
  const [title, weight, keys] = families.find(([, , keys]) => keys.includes(component))
  const parts = weighting.components.filter(p => keys.includes(p.key))
  return <div className="weighting">
    <p>Contribution to the saved Overall score · Positive points support your {weighting.side}.</p>
    <WeightHeader />
    <Family title={title} weight={weight} parts={parts} maximum={weighting.max_points} />
    {parts.filter(p => p.candle_count > 0).map(p =>
      <p key={p.key}><b>{componentNames[p.key]}</b> · {reviewStamp(p.start)} – {reviewStamp(p.end)}</p>)}
  </div>
}

export default function AssessmentWeighting({ weighting }) {
  const { components, score, side, max_points: maximum } = weighting
  return <div className="weighting">
    <small>Positive points support your {side}. Negative points challenge it. The score measures alignment and cannot predict win probability.</small>
    <WeightHeader />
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

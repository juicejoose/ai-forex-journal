import { useId, useLayoutEffect, useRef, useState } from 'react'
import { reviewInputGuide } from './reviewInputGuide.js'
import { reviewRecord, reviewStamp } from './reviewDetails.js'

function FactorEvidence({ evidence }) {
  const { description, role, category } = evidence
  return <div className="rd-rule-evidence">
    <span className="evidence-class">{category}</span>
    <span data-role={role}><span>{role}</span></span>
    <span>{description}</span>
  </div>
}

function FactorRules({ factors }) {
  return <ol className="rd-rules" aria-label="Scoring rules per completed H4 candle">
    {factors.map(({ id, name, points, bullish, bearish, evidence }) =>
      <li key={id}>
        <div className="rd-rule-heading">
          <strong>{name}</strong>
          {Number.isFinite(points) && <span>Up to {points} {points === 1 ? 'point' : 'points'} per candle</span>}
        </div>
        {bullish && bearish ? <div className="rd-rule-sides">
          <div><b data-tone="positive">Bullish</b> {bullish}</div>
          <div><b data-tone="negative">Bearish</b> {bearish}</div>
        </div> : 'Rule details were not saved with this review.'}
        {evidence && <FactorEvidence evidence={evidence} />}
      </li>
    )}
  </ol>
}

function GuideMethod({ method, cited, onCited }) {
  return <div className="ig-method">
    <div className="ig-title">
      <h5>{method.title} <span>{method.source}</span></h5>
      <div className="ig-citations">
        {cited > 0 ? <button type="button" onClick={onCited}>
          {cited} cited here <span aria-hidden="true">→</span>
        </button> : cited === 0 && 'No explicit citations'}
      </div>
    </div>
    <p>{method.text}</p>
    {method.weights && <div className="ig-weights">
      <div className="ig-weight-label">Maximum weights
        {method.weights.some(group => group.partial || group.points === null) && <span>Some readings unavailable</span>}
      </div>
      <div className="ig-bar" aria-hidden="true">
        {method.weights.map(group => <span key={group.key} data-weight={group.key} style={{ flex: group.max }} />)}
      </div>
      <div className="ig-key">
        {method.weights.map(group => <span data-weight={group.key} key={group.key}>
          {group.name} <b>{group.max}%</b>
        </span>)}
      </div>
    </div>}
  </div>
}

const impactLabels = {
  score: ['Score', 'Python uses this input in the −100 to +100 Overall score. A measured zero counts.'],
  override: ['Override check', 'This input can trigger a rule that lowers the verdict without changing the score.'],
  ai: ['AI only', 'The AI can explain risks or context here. This input cannot change the score or trigger an override.'],
  partial: ['Partial score', 'Some readings were missing. Only the available readings contributed to the score.'],
  missing: ['Score unavailable', 'This input normally counts toward the score. There was no usable reading at the cutoff.'],
}

function ImpactLabel({ effect, help }) {
  const [label, fallback] = impactLabels[effect] ?? [help.label]
  const id = useId()
  const button = useRef(null)
  const tip = useRef(null)
  const [open, setOpen] = useState(false)

  // Use the dialog's top layer so the scrolling guide cannot clip the tip.
  useLayoutEffect(() => {
    if (!open) return
    const panel = tip.current
    function position() {
      const anchor = button.current.getBoundingClientRect()
      const { width, height } = panel.getBoundingClientRect()
      // Keep stacked badges accessible. On narrow screens open above or below.
      const beside = anchor.left >= width + 10
      const left = beside ? anchor.left - width : anchor.left + (anchor.width - width) / 2
      const top = beside ? anchor.top + (anchor.height - height) / 2
        : anchor.top >= height + 10 ? anchor.top - height : anchor.bottom
      panel.style.left = Math.max(10, Math.min(left, window.innerWidth - width - 10)) + 'px'
      panel.style.top = Math.max(10, Math.min(top, window.innerHeight - height - 10)) + 'px'
    }
    position()
    const dismiss = () => panel.hidePopover()
    window.addEventListener('scroll', dismiss, true)
    window.addEventListener('resize', position)
    return () => {
      window.removeEventListener('scroll', dismiss, true)
      window.removeEventListener('resize', position)
    }
  }, [open])

  return <span className="ig-impact-label" onPointerLeave={event => {
    if (event.pointerType !== 'touch' && !button.current.matches(':focus-visible')) tip.current.hidePopover?.()
  }}>
    <button ref={button} type="button" data-impact={effect} aria-describedby={id} popoverTarget={id}
      onPointerEnter={event => { if (event.pointerType !== 'touch') tip.current.showPopover?.() }}
      onFocus={event => { if (event.currentTarget.matches(':focus-visible')) tip.current.showPopover?.() }}
      onBlur={() => tip.current.hidePopover?.()}>{label}</button>
    <span id={id} ref={tip} role="tooltip" popover="auto" className="ig-impact-tip"
      onToggle={event => setOpen(event.newState === 'open')}>
      {help.text || fallback}
      {help.detail && <span className="ig-impact-result">{help.detail}</span>}
    </span>
  </span>
}

function GuideRow({ item, onOpen, column }) {
  const [expanded, setExpanded] = useState(false)
  const rulesId = useId()
  const { topic, description, category, factors, page } = item
  return <div className="ig-row">
    <div className="ig-name">
      {factors ? <div className="rd-rule-row">
        <button type="button" aria-expanded={expanded} aria-controls={rulesId}
          onClick={() => setExpanded(open => !open)}>
          <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="m6 3 5 5-5 5" />
          </svg>
          {topic}
        </button>
      </div> : topic}
      {category && <small>{category}</small>}
    </div>
    <div className="ig-description">{description}</div>
    {column && <div className="ig-impact" role="group" aria-label={item.impact ? 'Overall impact of ' + topic : 'How this assessment uses ' + topic}>
      <span className="ig-impact-caption">{column}</span>
      {item.impact
        ? item.impact.map(effect => <ImpactLabel key={effect} effect={effect} help={item.tips[effect]} />)
        : <ImpactLabel effect="use" help={item.usage} />}
    </div>}
    {page && <button type="button" className="ig-link" aria-label={'View ' + page.label + ' for ' + topic}
      title={page.label} onClick={() => onOpen(page.id)}>View <span aria-hidden="true">→</span></button>}
    {factors && <div id={rulesId} className="ig-rules" hidden={!expanded}>
      {expanded && <FactorRules factors={factors} />}
    </div>}
  </div>
}

export function AssessmentGuide({ review, snapshot, assessment, overall, groups, onOpen, cited, onCited }) {
  const [compare, setCompare] = useState(false)
  const { method, sections, grouped, individual, canCompare, glossary, showImpact, hasOverrides, impactNotice } =
    reviewInputGuide(review, snapshot, assessment, overall, groups, compare)
  const column = showImpact ? 'Overall impact' : individual ? 'Use here' : null
  return <div className="coach-guide">
    <GuideMethod method={method} cited={cited} onCited={onCited} />
    {individual && <div className="ig-usage">
      {canCompare && <div className="ig-switch" role="group" aria-label="Input guide column">
        <button type="button" aria-pressed={!compare} onClick={() => setCompare(false)}>Use here</button>
        <button type="button" aria-pressed={compare} onClick={() => setCompare(true)}>Overall impact</button>
      </div>}
      <span>{showImpact ? 'Compare these inputs with the separate Overall score and verdict.'
        : 'Hover or tap a label to see how this assessment uses the input.'}</span>
    </div>}
    {impactNotice && <p className="rd-help">{impactNotice}</p>}
    {grouped && <p className="rd-help">
      Hover or tap a label for the rule and saved result.
      {hasOverrides && ' Only Supported and Strongly supported can be lowered. The strongest matching rule applies once, without changing the score.'}</p>}
    {!glossary.length && <p className="rd-help">This earlier review has no saved input classification. The guide describes the method. The Evidence list shows what was saved.</p>}
    {(glossary.length > 0 || showImpact) && <details className="rd-legend">
      <summary>How to read the labels</summary>
      {showImpact && <dl className="ig-impact-key">
        {Object.entries(impactLabels).map(([effect, [label, description]]) =>
          (hasOverrides || effect !== 'override') && <div key={effect}>
            <dt data-impact={effect}>{label}</dt><dd>{description}</dd>
          </div>)}
      </dl>}
      <p className="rd-help">{individual
        ? 'Use here describes the role in this assessment. The category below each name comes from the saved evidence classification.'
        : grouped
        ? 'Sections show how each input affects the Overall result. Labels under input names describe how the AI classifies the evidence.'
        : 'The section tells you how this assessment can use an input. The label below each name describes its purpose.'}
        {' '}Counts show the number of topics. A topic can explain a calculation without earning separate points.</p>
      <p className="rd-help">Citations count the items explicitly referenced in this tab, including required references.
        Other inputs may also have informed the explanation.</p>
      {glossary.length > 0 && <dl>{glossary.map(([name, meaning]) => <div key={name}><dt>{name}</dt><dd>{meaning}</dd></div>)}</dl>}
    </details>}
    {sections.map(({ role, meaning, items, empty, tone }) => <details className="ig-group" key={role}
      data-role={role} data-tone={tone} data-impact-column={Boolean(column)} open>
      <summary>
        <b>{role}<span className={column ? 'ig-topic-count' : undefined}>{column ? ' ' : ' · '}{items.length} {items.length === 1 ? 'topic' : 'topics'}</span></b>
        <span>{meaning}</span>
        {column && <span className="ig-impact-heading">{items.length > 0 && column}</span>}
      </summary>
      {!items.length && <div className="ig-empty">{empty}</div>}
      {items.map(item => <GuideRow key={item.topic} item={item} onOpen={onOpen} column={column} />)}
    </details>)}
  </div>
}

export function ReviewInfoButton({ dialog }) {
  return <button type="button" className="review-info-button" title="Review info" aria-label="Review info"
    aria-haspopup="dialog" onClick={() => dialog.current.showModal()}>
    <svg aria-hidden="true" width="17" height="17" viewBox="0 0 20 20" fill="none"
      stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 2h8l4 4v12H4zM12 2v5h4M7 10h6M7 14h4" />
    </svg>
    <span>Review info</span>
  </button>
}

export function AssessmentRecord({ dialog, review, snapshot }) {
  const titleId = useId()
  const { timing, versions } = reviewRecord(review, snapshot)
  const complete = review.status === 'completed'
  return <dialog ref={dialog} aria-labelledby={titleId} className="review-info review-overview review-detail"
    onCancel={event => event.stopPropagation()}>
    <header className="rd-record">
      <div>
        <h4 id={titleId}>Assessment record</h4>
        <span>{snapshot.trade ? 'Trade review' : 'Setup assessment'}</span>
        <span className="rd-pill" data-tone={complete ? 'positive' : 'caution'}>{review.status}</span>
      </div>
      <button type="button" onClick={() => dialog.current.close()} aria-label="Close review info">Done</button>
    </header>
    {snapshot.market_closure && <p className="rd-help">Market closed at cutoff — {snapshot.market_closure.name}. Prices through {reviewStamp(snapshot.data_through)}.</p>}
    <dl className="rd-stats rd-times">{timing.map(([label, time]) => <div key={label}>
      <dt>{label}</dt><dd>{reviewStamp(time)}</dd>
    </div>)}</dl>
    <section className="rd-panel" data-tone="market">
      <h5>Model and strategy</h5>
      <dl className="rd-versions">{versions.map(([label, value]) =>
        <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    </section>
    <p className="rd-help">Times are in New York.
      {complete && ' The AI used evidence saved at the cutoff. Its interpretation leaves the strategy scores unchanged.'}
      {complete && (review.result?.overall_assessment || review.result?.independent_review) && ' All tabs share this review, model and cutoff.'}</p>
  </dialog>
}

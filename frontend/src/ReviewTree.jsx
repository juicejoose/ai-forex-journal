import { useId, useState } from 'react'
import { overallTree } from './overallTree.js'
import { strategyTree } from './strategyTree.js'
import { marketTree } from './marketTree.js'
import { reviewStamp } from './reviewDetails.js'
import { reviewTarget } from './reviewNavigation.js'
import { BaselineScale } from './ReviewDecision.jsx'
import './ReviewTree.css'

const builders = { overall: overallTree, strategy: strategyTree, market: marketTree }

function savedResult({ title, summary }, review, snapshot) {
  const { trade, entry } = snapshot
  const side = (trade ?? entry)?.direction
  const direction = side === 'short' ? 'Short' : side === 'long' ? 'Long' : 'Saved'
  return {
    id: 'result', title, value: summary, targets: ['timeline', 'inputs', 'record'],
    summary: direction + (trade ? ' trade' : ' setup') + ' · Cutoff ' + reviewStamp(snapshot.cutoff_at),
    lastClose: reviewStamp(snapshot.data_through),
    rows: [
      ['Evidence at the cutoff', 'The review uses the evidence saved at this time. Later prices shown on the chart are excluded.'],
      ...(trade?.entry_at ? [['Entry', reviewStamp(trade.entry_at)]] : []),
      ...(!trade && review.score_context?.custom?.start
        ? [['Custom range start', reviewStamp(review.score_context.custom.start)]] : []),
    ],
  }
}

function TreeNode({ node, open, toggle, links, onOpen }) {
  const id = useId()
  return <div className="tree-node">
    <button type="button" className="tree-toggle" aria-expanded={open} aria-controls={id} onClick={toggle}>
      {node.id === 'result' && <span className="tree-step">1</span>}
      <span className="tree-caption">
        <span className="tree-name">
          <strong>{node.title}</strong>
          {node.value && <span className="tree-value" data-tone={node.tone}>{node.value}</span>}
        </span>
        <span className="tree-description">{node.summary}</span>
        {node.lastClose && <span className="tree-description">Last completed H4 · {node.lastClose}</span>}
        {Number.isFinite(node.baselineScore) && <BaselineScale score={node.baselineScore} />}
      </span>
      <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="m5 3 5 5-5 5" />
      </svg>
    </button>
    <div className="tree-detail" id={id} hidden={!open}>
      {open && <>
        <dl>{node.rows.map(([label, text], i) =>
          <div key={i}><dt>{label}</dt><dd>{text}</dd></div>
        )}</dl>
        {links.length > 0 && <div className="tree-links">
          {links.map(page => <button key={page.id} type="button" className="tree-link" aria-haspopup={page.popup}
            onClick={() => onOpen(page.id, node.subsection)}>
            {page.popup ? page.label : 'View ' + page.label}<span aria-hidden="true">{page.popup ? '↗' : '→'}</span>
          </button>)}
        </div>}
      </>}
    </div>
  </div>
}

function BranchTitle({ kind, assessment, description }) {
  const python = kind === 'calculation'
  const topic = python
    ? { overall: 'Scoring rules', strategy: 'Strategy evidence', market: 'Market readings' }
    : { overall: 'Verdict interpretation', strategy: 'Strategy review', market: 'Independent review' }
  return <div className="tree-guide">
    <h5><span className="tree-step">{python ? 2 : 3}</span>{python ? 'Python' : 'AI'} · {topic[assessment]}</h5>
    <p>{description}</p>
  </div>
}

export default function ReviewTree({ assessment, groups, onOpen, ...data }) {
  const [expanded, setExpanded] = useState(new Set())
  const tree = builders[assessment](data)
  const root = savedResult(tree, data.review, data.snapshot)
  const kinds = ['calculation', 'interpretation']
  const keys = ['result', ...kinds.flatMap(kind => tree[kind].map(node => kind + '-' + node.id))]
  const pages = groups.flatMap(group => group.items)

  function renderNode(node, key) {
    const links = (node.targets ?? [node.target]).map(target => {
      if (target === 'record') return { id: 'record', label: 'Review info', popup: 'dialog' }
      const id = reviewTarget(groups, assessment, target)
      return pages.find(item => item.id === id)
    }).filter(Boolean)
    function toggle() {
      const next = new Set(expanded)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      setExpanded(next)
    }
    return <TreeNode key={key} node={node} open={expanded.has(key)} toggle={toggle} links={links} onOpen={onOpen} />
  }

  return <div className="review-overview review-detail review-tree">
    <div className="review-line">
      <h4>
        <svg aria-hidden="true" width="19" height="19" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="1.5" fill="none">
          <rect x="7" y="1.5" width="6" height="5" rx="1" />
          <path d="M10 6.5V10M4 13.5V10h12v3.5" />
          <rect x="1" y="13.5" width="6" height="5" rx="1" /><rect x="13" y="13.5" width="6" height="5" rx="1" />
        </svg>
        Assessment tree
      </h4>
      <div className="tree-actions">
        <button type="button" disabled={expanded.size === keys.length} onClick={() => setExpanded(new Set(keys))}>Expand all</button>
        <button type="button" disabled={!expanded.size} onClick={() => setExpanded(new Set())}>Collapse all</button>
      </div>
    </div>
    <div className="tree-root">{renderNode(root, 'result')}</div>
    <div className="tree-fork">
      {kinds.map(kind => <div className={'tree-branch tree-' + kind} key={kind}>
        <BranchTitle kind={kind} assessment={assessment} description={tree.guide[kind]} />
        {tree[kind].length ? tree[kind].map(node => renderNode(node, kind + '-' + node.id))
          : <p>No details were saved for this branch.</p>}
      </div>)}
    </div>
  </div>
}

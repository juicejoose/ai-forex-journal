export default function SplitBar({ stats }) {
  const { n, favorable, flat, adverse } = stats
  const label = n ? `${favorable} favorable, ${flat} flat, ${adverse} adverse` : 'No completed outcomes'
  return <span className="pf-bar" role="img" aria-label={label} title={label}>
    {n > 0 && <>
      <i style={{ width: favorable / n * 100 + '%' }} />
      <i style={{ width: flat / n * 100 + '%' }} />
      <i style={{ width: adverse / n * 100 + '%' }} />
    </>}
  </span>
}

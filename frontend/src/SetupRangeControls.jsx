import { useMemo } from 'react'
import { chartStamp, chartTick, chartTime } from './marketChartData.js'
import { rangeChoices, rangeDay } from './setupRange.js'

export default function SetupRangeControls({ range, candles, onChange, onClose, picking, onTogglePick, invalidPick }) {
  const days = useMemo(() => rangeChoices(candles), [candles])
  const date = rangeDay(range.start)
  return <section className="se-range-controls se-card" aria-label="Custom range settings"
    onKeyDown={event => {
      if (event.key === 'Escape') onClose()
    }}>
    <label>Start date · New York
      <select value={date} onChange={e => onChange(days.get(e.target.value)[0])}>
        {[...days.keys()].map(day => <option key={day}>{day}</option>)}
      </select>
    </label>
    <label>H4 open
      <select value={range.start} onChange={e => onChange(e.target.value)}>
        {days.get(date).map(time => <option key={time} value={time}>{chartTick(chartTime(time), 3)}</option>)}
      </select>
    </label>
    <div className="se-range-end">Last captured close<strong>{chartStamp(chartTime(range.end))}</strong></div>
    <div className="se-range-actions">
      <button type="button" aria-pressed={picking} onClick={onTogglePick}>{picking ? 'Cancel pick' : 'Pick on chart'}</button>
      <button type="button" onClick={() => onChange(candles.at(-1).open_time)}>Latest H4</button>
      <button type="button" className="se-primary" onClick={onClose}>Done</button>
    </div>
    {picking && <p role="status" className={invalidPick ? 'se-error' : 'se-help'}>{invalidPick
      ? 'That candle is outside the captured setup. Choose a completed candle at or before the last captured close.'
      : 'Select a candle on the chart to start the range at its open.'}</p>}
  </section>
}

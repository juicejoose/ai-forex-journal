import assert from 'node:assert/strict'
import test from 'node:test'
import { allZoneMarkers, setupChartSnapshot, zoneBoundaryLines, zoneChartMarkers, zoneHistoryBands, zoneLineData, zoneEventLabel, zonePriceFacts } from '../src/setupHistory.js'
import { ZoneBands } from '../src/ZoneBands.js'
import { savedSetupBands } from '../src/setupDrawing.js'
import { buildChartData, chartMarkerDisplay, chartTime } from '../src/marketChartData.js'
import { setupRequest } from '../src/setupEvaluation.js'

const candle = hour => ({ open_time: `2020-10-20T${String(hour).padStart(2,'0')}:00:00Z`,
  close_time: `2020-10-20T${String(hour+4).padStart(2,'0')}:00:00Z`, open: 1.1, high: 1.12, low: 1.09, close: 1.11 })
const old = candle(1), recent = { ...candle(5), indicators: { ema20: 1.1 } }, current = candle(9), future = candle(13)
const zone = { id: 'Z1', lower: '1.10000', upper: '1.10100',
  history: { origin_at: old.open_time, coverage_start: old.open_time, coverage_end: current.close_time, events: [
    { id: 'Z1-V1', kind: 'visit_start', visit_number: 1, boundary_start: true, ...old },
    { id: 'Z1-C2', kind: 'close_position', position: 'above', previous_position: 'inside', ...recent },
    { id: 'Z1-C4', kind: 'close_position', position: 'below', ...future },
  ] } }

test('zone summary keeps practice midpoint distance separate from the last H4 close and range', () => {
  const saved = {price_position:'below', distance_pips:4.34, last_close_position:'above', last_candle_overlaps:true}
  assert.deepEqual(zonePriceFacts(saved, {basis:'quote_midpoint', value:1.09956}, 1.1012), [
    ['Practice midpoint · 1.09956', '4.3 pips below'],
    ['Last H4 close · 1.10120', 'Above zone'],
    ['Last H4 range', 'Overlapped zone'],
  ])
})

test('a close-based reference appears once and an inside price is not presented as distance from an edge', () => {
  const saved = {price_position:'inside', distance_pips:0, last_close_position:'inside', last_candle_overlaps:true}
  assert.deepEqual(zonePriceFacts(saved, {basis:'last_completed_close', value:1.1005}, 1.1005), [
    ['Last H4 close · 1.10050', 'Inside zone'],
    ['Last H4 range', 'Overlapped zone'],
  ])
})

test('zones without a saved origin retain price facts and missing evidence stays unknown', () => {
  const reference = {basis:'last_completed_close', value:1.1023}
  const saved = {last_close_position:'above', distance_pips:13, last_candle_overlaps:false}
  assert.deepEqual(zonePriceFacts(saved, reference, 1.1023).map(([, value])=>value), ['13.0 pips above', 'No overlap'])
  assert.deepEqual(zonePriceFacts({}, reference, 1.1023).map(([, value])=>value), ['Unavailable', 'Unavailable'])
})

test('setup charts extend only from saved past candles and preserve recent indicators and scoring scope', () => {
  const market = { candles: [current], chart_context: { candles: [recent] } }
  const setup = { market_data: market, cutoff_at: current.close_time, source_candles: [old, candle(5), current, future], zones: [zone] }
  const before = structuredClone(setup)
  const projected = setupChartSnapshot(setup)
  assert.deepEqual(projected.chart_context.candles, [old, recent])
  assert.deepEqual(projected.candles, market.candles)
  const model = buildChartData(projected, { candles: [{ ...old, candle_id: 'wrong' }, { ...current, candle_id: 'C1' }] })
  assert.equal(model.rows[0].score, undefined)
  assert.equal(model.rows[0].candle.indicators, undefined)
  assert.equal(model.rows[1].candle.indicators.ema20, 1.1)
  assert.equal(model.rows[2].score.candle_id, 'C1')
  assert.deepEqual(setup, before)
})
test('legacy and undated setups retain their original chart history', () => {
  const market = { candles: [current], chart_context: { candles: [recent] } }
  assert.equal(setupChartSnapshot({ market_data: market, source_candles: [old], zones: [{ id: 'Z1' }] }), market)
  assert.equal(setupChartSnapshot(undefined), undefined)
})
test('markers use saved visible candle events, optional close changes and boundary labels', () => {
  const rows = buildChartData({ candles: [current], chart_context: { candles: [old, recent] } }).rows
  assert.deepEqual(zoneChartMarkers(zone, rows).map(m => m.text), ['V1*','Zone history'])
  assert.deepEqual(zoneChartMarkers(zone, rows, true).map(m => m.text), ['V1*','Zone history','above'])
  assert.equal(zoneChartMarkers(zone, rows, true)[2].time, chartTime(recent.open_time))
  assert.equal(zoneChartMarkers({ history: { events: [{ ...zone.history.events[0], close_time: future.close_time }] } }, rows).length, 0)
})
test('zone price lines cover the observed window and never add future chart candles', () => {
  const rows = buildChartData({ candles: [current], chart_context: { candles: [old, recent] } }).rows
  assert.deepEqual(zoneLineData(zone, rows, 'lower'), [{ time: chartTime(old.open_time), value: 1.1 }, { time: chartTime(current.open_time), value: 1.1 }])
  assert.deepEqual(zoneLineData({ ...zone, history: {} }, rows, 'lower'), [])
  assert.deepEqual(zoneLineData({ ...zone, lower: 'NaN' }, rows, 'lower'), [])
})
test('All zones identifies each marker, respects filters and excludes unobserved or later candles', () => {
  const model = buildChartData({ candles:[current], chart_context:{ candles:[old,recent] }, chart_followup:{ candles:[future] } })
  const levels = [
    { ...zone, label:'Floor' },
    { id:'Z2', label:'Ceiling', history:{coverage_start:recent.open_time, coverage_end:current.close_time,
      events:[{ kind:'visit_start', visit_number:1, ...recent }]},
      patterns:{events:[{kind:'rejection',direction:'bearish',...current},{kind:'breakout',direction:'bullish',...future}]} },
    { id:'Z3', label:'Undated', history:{status:'not_requested'} },
  ]
  const before = structuredClone(levels)
  const { markers, byTime } = allZoneMarkers(levels, model, false, true)
  assert.deepEqual(markers.map(marker=>marker.text), ['Z1 V1*','Z1 start','Z2 V1','Z2 start','Z2 REJ'])
  assert.deepEqual(byTime.get(chartTime(current.open_time)), ['Z2 · Ceiling · REJ'])
  assert.equal(byTime.has(chartTime(future.open_time)), false)
  const filtered = allZoneMarkers(levels, model, true, false)
  assert.ok(filtered.markers.some(marker=>marker.text==='Z1 above'))
  assert.equal(filtered.byTime.has(chartTime(current.open_time)), false)
  assert.equal(filtered.byTime.has(chartTime(future.open_time)), false)
  assert.deepEqual(levels, before)
})
test('crowded zone markers retain every event in the candle readout', () => {
  const model = buildChartData({candles:[old]})
  const levels = [1,2,3,4].map(i=>({...zone,id:`Z${i}`,label:`Level ${i}`}))
  const { markers, byTime } = allZoneMarkers(levels,model,false,true)
  assert.deepEqual(markers.map(marker=>marker.text), ['Z1 V1* +3','Z1 start +3'])
  assert.equal(byTime.get(chartTime(old.open_time)).length, 8)
  assert.ok(byTime.get(chartTime(old.open_time)).includes('Z4 · Level 4 · V1*'))
})
test('All zones keeps the full single-zone markers when different events share a candle', () => {
  const model = buildChartData({ candles:[old, recent, current] })
  const level = { ...zone, label:'Floor',
    history:{ ...zone.history, events:[zone.history.events[0], { kind:'close_position', position:'above', ...old }] },
    patterns:{events:[{ kind:'rejection', direction:'bullish', ...old }]},
  }
  const single = zoneChartMarkers(level, model.rows, true, true)
  const {markers} = allZoneMarkers([level], model, true, true)
  assert.equal(single.length, 4)
  assert.deepEqual(markers, single.map(marker => ({ ...marker, text:marker.text === 'Zone history' ? 'Z1 start' : 'Z1 ' + marker.text })))
})
test('only the history start belongs on the bottom in both single and all-zone views', () => {
  const model = buildChartData({ candles: [old, recent, current] })
  const level = { ...zone, label: 'Floor', patterns: { events: [
    { kind: 'rejection', direction: 'bullish', ...old },
    { kind: 'breakout', direction: 'bearish', ...recent },
    { kind: 'retest_held', direction: 'bearish', ...current },
  ] } }
  const single = zoneChartMarkers(level, model.rows, true, true)
  const all = allZoneMarkers([level], model, true, true).markers.map(marker => ({ ...marker, text: '' }))
  for (const markers of [single, all]) {
    const { symbols, bottom } = chartMarkerDisplay(markers)
    assert.deepEqual(bottom.map(marker => [marker.time, marker.shape]), [[chartTime(old.open_time), 'square']])
    assert.deepEqual(symbols.map(marker => [marker.shape, marker.position]), [
      ['circle', 'belowBar'], ['arrowUp', 'belowBar'], ['square', 'belowBar'],
      ['arrowDown', 'aboveBar'], ['arrowDown', 'aboveBar'],
    ])
  }
})

test('zone boundaries use the same lines alone and together, including single-price levels', () => {
  const model = buildChartData({ candles:[current], chart_context:{ candles:[old,recent] }, chart_followup:{ candles:[future] } })
  const point = {lower:'1.12000', upper:'1.12000', history:{coverage_start:recent.open_time, coverage_end:future.close_time}}
  const lines = zoneBoundaryLines([zone], model)
  assert.deepEqual(lines, ['lower','upper'].map(side => zoneLineData(zone, model.rows, side)))
  const combined = zoneBoundaryLines([zone,point,{...zone,history:{}}], model)
  assert.deepEqual(combined, [...lines, [{time:chartTime(recent.open_time),value:1.12}, {time:chartTime(current.open_time),value:1.12}]])
  assert.deepEqual(zoneBoundaryLines(undefined, model), [])
})
test('all zones use individual observed windows and stop before later review candles', () => {
  const model = buildChartData({ candles:[current], chart_context:{ candles:[old,recent] }, chart_followup:{ candles:[future] } })
  const levels = [
    { ...zone, kind:'support', label:'Floor' },
    { kind:'resistance', label:'Ceiling', lower:'1.12', upper:'1.13',
      history:{ coverage_start:recent.open_time, coverage_end:future.close_time } },
  ]
  const saved = structuredClone(levels)
  const bands = zoneHistoryBands(levels, model)
  assert.deepEqual(bands, [
    { kind:'support', label:'Floor', lower:1.1, upper:1.101, start:0, end:2 },
    { kind:'resistance', label:'Ceiling', lower:1.12, upper:1.13, start:1, end:2 },
  ])
  assert.deepEqual(levels, saved)
  assert.deepEqual(zoneHistoryBands(undefined, model), [])
  assert.deepEqual(zoneHistoryBands([{ ...levels[0], upper:'bad' }, { ...levels[0], lower:'1.2' }], model), [])
  const renderer = new ZoneBands()
  renderer.setBands(bands, { history:true })
  assert.deepEqual(renderer.autoscaleInfo(0, 2).priceRange, { minValue:1.1, maxValue:1.13 })
  assert.equal(renderer.autoscaleInfo(0, 0).priceRange.maxValue, 1.101)
  assert.equal(renderer.autoscaleInfo(3, 4), null)
  renderer.setBands(bands)
  assert.equal(renderer.autoscaleInfo(0, 2), null)
})
test('manual levels without history are reference bands only, with no invented markers', () => {
  const level = { kind:'support', label:'Manual', lower:1.1, upper:1.101 }
  const model = buildChartData({ candles:[recent,current], chart_context:{ candles:[old] }, chart_followup:{ candles:[future] } })
  const pending = { ...level, origin_at:current.open_time, history:{status:'no_completed_candles'} }
  assert.deepEqual(zoneHistoryBands([level,pending],model), [
    { ...level, referenceOnly:true, start:1, end:2 },
    { ...level, referenceOnly:true, start:2, end:2 },
  ])
  assert.deepEqual(zoneChartMarkers(level,model.rows,true,true), [])
  assert.deepEqual(zoneHistoryBands([level],buildChartData(null)), [])
  assert.deepEqual(zoneHistoryBands([{ ...level, history:{coverage_start:old.open_time, coverage_end:old.close_time} }],
    buildChartData({candles:[current]})), [])
})
test('setup boxes follow the selected origins and future candle toggle independently of saved history', () => {
  const model = buildChartData({ candles:[current], chart_context:{ candles:[old,recent] }, chart_followup:{ candles:[future] } })
  const support = { ...zone, kind:'support', label:'Floor' }
  const resistance = { kind:'resistance', label:'Ceiling', lower:'1.12', upper:'1.13', origin_at:recent.open_time,
    history:{ coverage_start:recent.open_time, coverage_end:current.close_time } }
  const levels = [support,resistance]
  const original = structuredClone(levels)
  const boxes = savedSetupBands(levels, model.rows)
  assert.deepEqual(boxes, [
    { kind:'support', label:'Floor', lower:1.1, upper:1.101, start:0, end:3 },
    { kind:'resistance', label:'Ceiling', lower:1.12, upper:1.13, start:1, end:3 },
  ])
  assert.deepEqual(savedSetupBands([resistance], model.rows), [boxes[1]])
  assert.deepEqual(savedSetupBands([support], model.rows.slice(0, 3)), [{ ...boxes[0], end:2 }])
  assert.deepEqual(savedSetupBands([{ ...support, history:null }], model.rows), [{ ...boxes[0], referenceOnly:true }])
  assert.deepEqual(savedSetupBands([{ ...support, origin_at:future.close_time }], model.rows), [])
  assert.deepEqual(savedSetupBands([], model.rows), [])
  assert.ok(zoneBoundaryLines(levels, model).every(line => line.at(-1).time === chartTime(current.open_time)))
  assert.deepEqual(levels, original)
})
test('saved setup boxes match the editor and trades, with dashed borders for unobserved levels', () => {
  const renderer = new ZoneBands()
  const labels = [], colors = [], dashes = [], fills = []
  const context = {
    save() {}, restore() {}, fillRect() { fills.push(this.fillStyle) },
    strokeRect() { colors.push(this.strokeStyle) },
    fillText(label, x, y) { labels.push({ label, x, y }) },
    setLineDash(pattern) { dashes.push(pattern) },
  }
  renderer.attached({ chart:{timeScale:()=>({logicalToCoordinate:index=>index*10})},
    series:{priceToCoordinate:price=>200-price*100}, requestUpdate() {} })
  const floor = { kind:'support', label:'Floor', start:0, end:15, lower:1.11, upper:1.113 }
  const ceiling = { kind:'resistance', label:'Ceiling', start:0, end:15, lower:1.112, upper:1.114 }
  const target = { useMediaCoordinateSpace:draw=>draw({context,mediaSize:{width:300,height:200}}) }
  renderer.setBands([floor, { ...ceiling, referenceOnly:true }], { history:true })
  renderer.draw(target)
  assert.deepEqual(fills, ['#249c7924','#d65e7024'])
  assert.deepEqual(colors, ['#249c79','#d65e70'])
  assert.deepEqual(labels.map(item => item.label), ['Floor', 'Ceiling'])
  assert.ok(labels[0].y > 200 - floor.lower * 100)
  assert.ok(labels[1].y < 200 - ceiling.upper * 100)
  assert.ok(labels.every(item => item.x === 5))
  assert.deepEqual(dashes, [[3,3]])
  fills.length = 0
  const savedLabels = labels.splice(0)
  renderer.setBands([floor, ceiling])
  renderer.draw(target)
  assert.deepEqual(fills, ['#249c7924','#d65e7024'])
  assert.deepEqual(labels, savedLabels)
})
test('zoomed zone labels stay inside the pane and nearby support labels do not overlap in history', () => {
  const renderer = new ZoneBands()
  const labels = []
  const context = { save() {}, restore() {}, fillRect() {}, strokeRect() {},
    fillText(label, x, y) { labels.push({label, x, y}) } }
  renderer.attached({ chart:{timeScale:()=>({logicalToCoordinate:index=>index*10})},
    series:{priceToCoordinate:price=>200-price*100}, requestUpdate() {} })
  const floor = { kind:'support', label:'Floor', start:3, end:15, lower:0.01, upper:0.1 }
  renderer.setBands([floor, { ...floor, label:'Nearby', lower:0.02 },
    { ...floor, kind:'resistance', label:'Ceiling', lower:1.9, upper:1.99 }], { history:true })
  renderer.draw({useMediaCoordinateSpace:draw=>draw({context,mediaSize:{width:300,height:200}})})
  assert.deepEqual(labels, [{label:'Floor', x:30, y:192}, {label:'Ceiling', x:30, y:8}])
})
test('event descriptions distinguish initial states and gaps from a close-position change', () => {
  assert.equal(zoneEventLabel(zone.history.events[0]), 'Visit V1 · boundary group')
  assert.equal(zoneEventLabel(zone.history.events[1]), 'Close changed to above')
  assert.equal(zoneEventLabel({ kind: 'close_position', position: 'inside', previous_position: null }), 'First observed close inside')
  assert.equal(zoneEventLabel({ kind: 'close_position', position: 'below', after_gap: true }), 'First close after gap below')
})
test('origin timestamps are explicit and cannot be after the historical cutoff', () => {
  const form = { title: '', direction: 'long', mode: 'historical', asOf: '2020-10-20T10:00',
    observations: '', zones: [{ label: 'Support', kind: 'support', timeframe: 'H4', lower: '1.1', upper: '1.2', originAt: '2020-10-10T17:00' }] }
  assert.equal(setupRequest(form, 'id').zones[0].origin_at, new Date('2020-10-10T17:00').toISOString())
  assert.throws(() => setupRequest({ ...form, zones: [{ ...form.zones[0], originAt: '2020-10-20T11:00' }] }, 'id'), /origin/)
  assert.throws(() => setupRequest({ ...form, zones: [{ ...form.zones[0], originAt: 'bad' }] }, 'id'), /origin/)
})

test('the full setup includes 160 earlier scores and only saved session closes, even after chart refresh', async () => {
  const { validFullSetupScore } = await import('../src/setupEvaluation.js')
  const { withChartContext } = await import('../src/chartContext.js')
  const stamp = index => new Date(Date.UTC(2026, 0, 1, index * 4)).toISOString()
  const prices = Array.from({ length: 164 }, (_, i) => ({
    ...current, open_time: stamp(i), close_time: stamp(i + 1), complete: true,
  }))
  const rows = prices.slice(0, 163).map(({ open_time, close_time }) => ({
    open_time, close_time, bullish_points: 1, bearish_points: 2, net_score: -1, direction: 'bearish',
  }))
  const session = rows.slice(160).map((row, i) => ({ ...row, candle_id: 'C' + (i+1) }))
  const score = { candles: rows, history_count: 160, summary: { method: 'full_setup_average', candle_count: 163 } }
  const setup = {
    market_data: { candles: prices.slice(160, 163), chart_context: { candles: prices.slice(0, 160) } },
    rule_evaluation: { candles: session }, full_setup_score: score, data_through: stamp(163), cutoff_at: stamp(163),
  }
  assert.ok(validFullSetupScore(score, setup))
  assert.equal(validFullSetupScore({ ...score, candles: rows.slice(1) }, setup), false)
  assert.equal(validFullSetupScore(score, { ...setup, cutoff_at: stamp(162) }), false)
  assert.equal(validFullSetupScore({ ...score, candles: [...rows.slice(0, -1), { ...rows.at(-1), net_score: 3 }] }, setup), false)
  assert.equal(validFullSetupScore({ ...score, candles: [rows[1], ...rows.slice(1)] }, setup), false)
  const chart = withChartContext(setupChartSnapshot(setup), {
    preceding: [{ ...prices[0], close: 1.09 }], following: [prices[163]],
  })
  const model = buildChartData(chart, setup.rule_evaluation)
  assert.equal(model.historyCount, 160)
  assert.equal(model.reviewedCount, 3)
  assert.equal(model.rows[0].candle.close, prices[0].close)
  assert.equal(model.rows[0].score, rows[0])
  assert.equal(model.rows[159].score, rows[159])
  assert.equal(model.rows[160].score.candle_id, 'C1')
  assert.equal(model.rows[162].score.candle_id, 'C3')
  assert.equal(model.rows[163].score, null)
})

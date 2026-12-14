import test from 'node:test'
import assert from 'node:assert/strict'
import {entryChartPosition,entryChartWindow,pickTradeField,tradePriceLevels} from '../src/tradeEntryChart.js'
import {drawnZone, draftBands} from '../src/setupDrawing.js'
import {tradeRequest,blankTrade} from '../src/tradeLog.js'
import {chartZones,savedTradeZones} from '../src/tradeZones.js'
import {buildChartData} from '../src/marketChartData.js'

const start='2026-11-20T14:00:00Z'
const candle={open_time:start,close_time:'2026-11-20T18:00:00Z',open:1.1,high:1.12,low:1.09,close:1.105,complete:false}
const previous={...candle,open_time:'2026-11-20T10:00:00Z',close_time:start,complete:true}
const context={schema_version:1,purpose:'display_only',instrument:'EUR_USD',timeframe:'H4',target_count:160,
  before_at:start,after_at:start,retrieved_at:'2026-11-20T15:00:00Z',preceding:[previous],following:[{...candle,timeline_phase:'after_review'}]}

test('draft entry follows the exact fill time within completed and forming H4 candles',()=>{
  const now = Date.parse(context.retrieved_at)
  const locate = value => entryChartPosition([previous,candle],value,now)
  const before = locate('2026-11-20T08:59:00-05:00')
  assert.equal(before.time,Date.parse(previous.open_time)/1000)
  assert.equal(locate(start).time,Date.parse(start)/1000)
  const local = new Date(2026,10,20,9,39)
  const localCandle = {...candle,open_time:new Date(local.getTime()-60000).toISOString(),close_time:new Date(local.getTime()+60000).toISOString()}
  assert.equal(entryChartPosition([localCandle],'2026-11-20T09:39',local.getTime()).at,local.getTime()/1000)
  assert.deepEqual(locate('2026-11-20T09:39:00-05:00'),{
    at:Date.parse('2026-11-20T14:39:00Z')/1000,time:Date.parse(start)/1000,outside:false,
  })
  for (const value of ['', 'invalid', '2026-11-20T15:01:00Z', '1999-01-01T00:00:00Z']) assert.equal(locate(value),null)
})

test('a gap has no entry marker and only an out-of-window time needs more candles',()=>{
  const later = {...candle,open_time:'2026-11-22T22:00:00Z',close_time:'2026-11-23T02:00:00Z'}
  const locate = value => entryChartPosition([previous,later],value,Date.parse('2026-11-24T00:00:00Z'))
  for (const value of [previous.close_time,'2026-11-21T12:00:00Z']) {
    assert.equal(locate(value).time,null)
    assert.equal(locate(value).outside,false)
  }
  for (const value of ['2026-10-01T12:00:00Z', later.close_time]) {
    assert.equal(locate(value).time,null)
    assert.equal(locate(value).outside,true)
  }
})

test('entry line uses the actual fill and follows changes to direction and price',()=>{
  const [long] = tradePriceLevels({direction:'long',entryPrice:'1.12345'})
  const [short] = tradePriceLevels({direction:'short',entryPrice:'1.12367'})
  assert.equal(long.title,'Long entry')
  assert.equal(long.price,1.12345)
  assert.equal(short.title,'Short entry')
  assert.equal(short.price,1.12367)
  assert.notEqual(long.color,short.color)
  assert.deepEqual(tradePriceLevels({direction:'neutral',entryPrice:'1.12345'}),[])
})

test('draft stop and target survive an empty or invalid entry without a phantom line',()=>{
  const form = {direction:'long',stopLoss:'1.09900',takeProfit:'1.12000'}
  for (const entryPrice of [undefined,null,'','0','-1','NaN','1.','1.123456','101']) {
    const levels = tradePriceLevels({...form,entryPrice})
    assert.deepEqual(levels.map(level=>[level.title,level.price]),[['Initial stop',1.099],['Initial target',1.12]])
  }
  assert.equal(tradePriceLevels({...form,entryPrice:'1.10000'}).length,3)
})

test('only stop and target can be picked from a chart price',()=>{
  for(const field of ['stopLoss','takeProfit']){
    assert.deepEqual(pickTradeField(field,1.123456),{[field]:'1.12346'})
    assert.deepEqual(pickTradeField(field,1.1),{[field]:'1.10000'})
  }
  for(const price of [NaN,0,-1,0.000001]) assert.throws(()=>pickTradeField('stopLoss',price))
  for(const field of ['entryPrice','entryAt','direction']) assert.throws(()=>pickTradeField(field,1.1))
})

test('two boundaries become ordered, distinctly named saved zones without changing execution fields',()=>{
  const linked = [{label:'Support 1',kind:'support',lower:'1.08000',upper:'1.09000',origin_at:null}]
  const drafted = drawnZone('support',1.092,1.091,linked,'draft')
  const form = {...blankTrade(),entryAt:start,entryPrice:'1.10000',reason:'Manual fill',entryZones:[drafted]}
  const body = tradeRequest(form, Date.parse(start), linked)
  assert.equal(body.entry_price,'1.10000')
  assert.equal(Date.parse(body.entry_at),Date.parse(start))
  assert.deepEqual(body.entry_zones,[{label:'Support 2',kind:'support',lower:'1.09100',upper:'1.09200',timeframe:'H4',origin_at:null}])
  const saved = savedTradeZones({setup:{snapshot:{zones:linked}},entry_zones:body.entry_zones})
  assert.deepEqual(draftBands(chartZones(saved),[{time:Date.parse(start)/1000}]).map(b=>b.label),['Support 1','Support 2'])
  assert.throws(()=>tradeRequest({...form,zoneBoundary:1.09}),/Finish drawing/)
  assert.throws(()=>tradeRequest(form,Date.parse(start),[{label:'support 2'}]),/distinct names/)
  assert.throws(()=>tradeRequest({...form,entryZones:[{...drafted,originAt:'2026-11-20T15:00:00Z'}]},Date.parse(start)),/entry time/)
})

test('display window selects the requested candle including a forming bar and never marks rows as scored',()=>{
  const {snapshot,selected}=entryChartWindow(context,null)
  assert.equal(selected,Date.parse(start)/1000)
  assert.equal(snapshot.candles.length,2)
  assert.equal(snapshot.candles[1].complete,false)
  assert.notEqual(snapshot.candles[1].timeline_phase,'after_review')
  assert.equal(buildChartData(snapshot).reviewedCount,0)
  assert.equal(entryChartWindow(context,previous.open_time).selected,Date.parse(previous.open_time)/1000)
  assert.throws(()=>entryChartWindow({...context,purpose:'evidence'},null))
})

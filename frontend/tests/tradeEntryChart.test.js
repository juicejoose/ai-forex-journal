import test from 'node:test'
import assert from 'node:assert/strict'
import {entryChartPosition,entryChartWindow,exitChartPosition,tradeEditWindow,previewTradeExit,pickTradeField,pickTradeOrigin,tradePriceLevels} from '../src/tradeEntryChart.js'
import {drawnZone, draftBands} from '../src/setupDrawing.js'
import {tradeRequest,blankTrade} from '../src/tradeLog.js'
import {chartZones,savedTradeZones,tradeZoneEdits,zoneDrafts} from '../src/tradeZones.js'
import {buildChartData} from '../src/marketChartData.js'

const start='2026-11-20T14:00:00Z'
const candle={open_time:start,close_time:'2026-11-20T18:00:00Z',open:1.1,high:1.12,low:1.09,close:1.105,complete:false}
const previous={...candle,open_time:'2026-11-20T10:00:00Z',close_time:start,complete:true}
const context={schema_version:1,purpose:'display_only',instrument:'EUR_USD',timeframe:'H4',target_count:160,
  before_at:start,after_at:start,retrieved_at:'2026-11-20T15:00:00Z',preceding:[previous],following:[{...candle,timeline_phase:'after_review'}]}

test('record trade saves a picked H4 origin only on the selected entry zone',()=>{
  const now=Date.parse(candle.close_time)
  const form={...blankTrade(),entryAt:start,entryPrice:'1.105',reason:'Reaction near support',entryZones:[
    drawnZone('resistance',1.11,1.12,[],'top'),drawnZone('support',1.095,1.10,[],'base'),
  ]}
  const patch=pickTradeOrigin(form,'base',previous,start,now)
  const body=tradeRequest({...form,...patch},now)
  assert.deepEqual(Object.keys(patch),['entryZones'])
  assert.equal(form.entryZones[1].originAt,'')
  assert.equal(body.entry_zones[0].origin_at,null)
  assert.equal(body.entry_zones[1].origin_at,new Date(previous.open_time).toISOString())
  assert.throws(()=>pickTradeOrigin(form,'base',{...candle,complete:true},start,now),/entry time/)
  assert.throws(()=>pickTradeOrigin(form,'base',candle,start,now),/completed/)
  assert.throws(()=>pickTradeOrigin(form,'missing',previous,start,now),/again/)
})

test('origin picks change only the targeted draft and save the H4 open time in the correct zone group',()=>{
  const floor={kind:'support',label:'Floor',timeframe:'H4',lower:'1.1',upper:'1.11'}
  const saved={entry_zones:[floor,{...floor,label:'Second floor'}],review_zones:[{...floor,label:'Later'}]}
  const form={entryZoneCorrections:zoneDrafts(saved.entry_zones),reviewZones:zoneDrafts(saved.review_zones)}
  const before=structuredClone(form)
  const now=Date.parse(candle.close_time)
  const patch=pickTradeOrigin(form,form.entryZoneCorrections[1].key,previous,start,now)
  assert.equal(patch.entryZoneCorrections[0],form.entryZoneCorrections[0])
  const entryEdit=tradeZoneEdits(saved,{...form,...patch},start,now)
  assert.equal(entryEdit.review_zones,undefined)
  assert.equal(entryEdit.entry_zone_corrections[0].origin_at,null)
  assert.equal(Date.parse(entryEdit.entry_zone_corrections[1].origin_at),Date.parse(previous.open_time))
  const next=pickTradeOrigin(form,form.reviewZones[0].key,{...candle,complete:true},start,now)
  const laterEdit=tradeZoneEdits(saved,{...form,...next},start,now)
  assert.equal(laterEdit.entry_zone_corrections,undefined)
  assert.equal(Date.parse(laterEdit.review_zones[0].origin_at),Date.parse(start))
  assert.deepEqual(form,before)
})

test('trade chart rejects forming or future candles, missing zones and post-entry evidence for entry corrections',()=>{
  const form={entryZoneCorrections:[null,{key:'entry'}],reviewZones:[{key:'later'}]}
  const now=Date.parse(candle.close_time)
  assert.throws(()=>pickTradeOrigin(form,'later',candle,start,now),/completed/)
  assert.throws(()=>pickTradeOrigin(form,'later',{...candle,complete:true},start,now-1),/completed/)
  assert.throws(()=>pickTradeOrigin(form,'entry',{...candle,complete:true},start,now),/entry time/)
  assert.throws(()=>pickTradeOrigin(form,'entry',previous,'',now),/entry time/)
  assert.throws(()=>pickTradeOrigin(form,'gone',previous,start,now),/again/)
})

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

test('the trade editor keeps preceding and post-exit candles for display only',()=>{
  const after={...candle, timeline_phase:'after_exit'}
  const view={chart_context:{candles:[previous]}, candles:[after], as_of:context.retrieved_at}
  const snapshot=tradeEditWindow(view)
  assert.deepEqual(snapshot.candles,[previous,after])
  assert.equal(snapshot.as_of,view.as_of)
  assert.equal(buildChartData(snapshot).reviewedCount,0)
  assert.deepEqual(view.candles,[after])
  assert.equal(tradeEditWindow(null),null)
  assert.equal(tradeEditWindow({...view,chart_context:{candles:[]},candles:[]}),null)
})

test('edit chart marks a boundary exit on the closing H4 and ignores gaps and invalid exits',()=>{
  const now=Date.parse(context.retrieved_at)
  const rows=[previous,candle]
  const exit=(value,entry=previous.open_time)=>exitChartPosition(rows,value,entry,now)
  assert.equal(exit(start).time,Date.parse(previous.open_time)/1000)
  assert.equal(exit(start,start).time,Date.parse(start)/1000)
  assert.equal(exit('2026-11-20T14:17:00Z').time,Date.parse(start)/1000)
  assert.equal(exit('2026-11-20T14:17:00Z','2026-11-20T14:18:00Z'),null)
  assert.equal(exit('2026-11-20T17:00:00Z'),null)
  assert.equal(exit(null),null)
  assert.equal(exitChartPosition([previous],'2026-11-20T14:17:00Z',previous.open_time,now).time,null)
})

test('moving a recorded exit updates later candle labels without modifying the saved timeline',()=>{
  const rows=[{...previous,contains_post_exit_prices:true},{...candle,timeline_phase:'after_exit'}]
  const chart=tradeEditWindow({chart_context:{candles:[]},candles:rows,as_of:context.retrieved_at})
  const moved=previewTradeExit(chart,'2026-11-20T14:30:00Z')
  assert.equal(moved.candles[0].contains_post_exit_prices,false)
  assert.equal(moved.candles[1].contains_post_exit_prices,true)
  assert.equal(moved.candles[1].timeline_phase,'entry_chart')
  const boundary=previewTradeExit(chart,start)
  assert.equal(boundary.candles[1].timeline_phase,'after_exit')
  assert.equal(boundary.candles[1].contains_post_exit_prices,false)
  assert.equal(rows[0].contains_post_exit_prices,true)
  assert.equal(rows[1].timeline_phase,'after_exit')
  assert.equal(previewTradeExit(chart,null),chart)
})

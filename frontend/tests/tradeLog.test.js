import { localInputTime } from '../src/setupDrawing.js'
import { savedTradeZones, zoneDrafts } from '../src/tradeZones.js'
import { coachZones } from '../src/tradeCoach.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { blankTrade, formFromSetup, tradeRequest, tradeEditRequest, exitRequest, reviewChanged, disciplineLabels, tradeDuration } from '../src/tradeLog.js'
const now=Date.parse('2026-11-01T12:00:00Z')
const form={...blankTrade(),entryPrice:'1.10000',stopLoss:'1.09800',takeProfit:'1.10400',entryAt:'2026-10-20T09:00:00-04:00',reason:'Entered at support.'}

test('setup handoff prefills proposed prices but requires an explicit actual entry time and reason',()=>{
 const record={id:'setup-id',snapshot:{entry:{title:'Support',direction:'long'},trade_plan:{entry_price:'1.1',stop_loss:'1.098',take_profit:'1.104'}}}
 const before=structuredClone(record), draft=formFromSetup(record)
 assert.equal(draft.setupId,'setup-id'); assert.equal(draft.entryPrice,'1.1'); assert.equal(draft.entryAt,''); assert.equal(draft.reason,'')
 assert.throws(()=>tradeRequest(draft,now)); assert.deepEqual(record,before)
})
test('entry sends decimal input and setup identifier, never client-supplied evidence or results',()=>{
 const body=tradeRequest({...form,setupId:'setup-id',context:{invented:true}},now)
 assert.equal(body.entry_price,'1.10000'); assert.equal(body.entry_at,'2026-10-20T13:00:00.000Z'); assert.equal(body.setup_id,'setup-id')
 assert.equal('context' in body,false); assert.equal('result' in body,false)
})
test('manual missing initial levels stay absent rather than becoming zero',()=>{
 const body=tradeRequest({...form,stopLoss:' ',takeProfit:''},now)
 assert.equal(body.initial_stop_loss,null); assert.equal(body.initial_take_profit,null); assert.equal(body.setup_id,null)
})
test('invalid actual prices, wrong-side levels, missing reason and future entry are rejected',()=>{
 for (const change of [{entryPrice:'0'},{entryPrice:'NaN'},{entryPrice:'1e0'},{entryPrice:'1.123456'},{stopLoss:'1.1'},{takeProfit:'1.1'},{reason:' '},{entryAt:'invalid'},{entryAt:'2030-01-01T12:00:00Z'}]) assert.throws(()=>tradeRequest({...form,...change},now))
 assert.throws(()=>tradeRequest({...form,direction:'short'},now))
 assert.equal(tradeRequest({...form,direction:'short',stopLoss:'1.102',takeProfit:'1.096'},now).direction,'short')
})
test('exit preserves actual fill and respects explicit timezone ordering across daylight saving',()=>{
 const entry='2026-11-01T01:30:00-04:00'
 const body=exitRequest({price:'1.09900',at:'2026-11-01T01:15:00-05:00',notes:'Full exit'},entry,now)
 assert.equal(body.exit_at,'2026-11-01T06:15:00.000Z'); assert.equal(body.exit_price,'1.09900'); assert.equal('result' in body,false)
 assert.throws(()=>exitRequest({price:'1.1',at:'2026-11-01T01:15:00-04:00',notes:''},entry,now))
})
test('discipline is explicit self-report and remains independent of outcome fields',()=>{
 const saved={discipline:'followed',notes:'Followed my plan.',result:{outcome:'negative'}}
 assert.equal(reviewChanged({discipline:'followed',notes:' Followed my plan. '},saved),false)
 assert.equal(reviewChanged({discipline:'deviated',notes:saved.notes},saved),true)
 assert.equal(disciplineLabels.followed,'Followed my plan')
})


test('closed duration uses the fixed exit and counts full days and remaining hours',()=>{
 assert.equal(tradeDuration('2026-11-10T14:00:00Z','2026-11-12T19:45:00Z',0),'2d 5h')
 assert.equal(tradeDuration('2026-11-10T14:00:00Z','2026-11-10T14:00:00Z'),'0d 0h')
 assert.equal(tradeDuration('2026-11-10T14:00:00Z','2026-11-10T14:59:59Z'),'<1 hour')
})
test('open duration advances with time while invalid or future timestamps stay unavailable',()=>{
 const entry='2026-11-10T14:00:00Z', now=Date.parse('2026-11-11T15:00:00Z')
 assert.equal(tradeDuration(entry,null,now),'1d 1h')
 assert.equal(tradeDuration(entry,undefined,now+3600000),'1d 2h')
 assert.equal(tradeDuration(entry,null,0),'Unavailable')
 assert.equal(tradeDuration('bad',null,now),'Unavailable')
 assert.equal(tradeDuration(entry,'bad',now),'Unavailable')
})
test('duration measures elapsed hours across daylight saving and market weekends',()=>{
 assert.equal(tradeDuration('2026-11-01T01:30:00-04:00','2026-11-01T01:30:00-05:00'),'0d 1h')
 assert.equal(tradeDuration('2026-10-30T17:00:00-04:00','2026-11-02T17:00:00-05:00'),'3d 1h')
})

test('edits preserve exact saved times including seconds during the DST fallback', () => {
  const entered = '2026-11-01T01:15:42.100588-05:00', exited = '2026-11-01T01:45:21-05:00'
  const record = {entry:{entry_at:entered},exit:{exit_at:exited},revision:2}
  const draft = {...form,entryAt:localInputTime(entered),setupId:'original'}
  const exit = {at:localInputTime(exited),price:'1.109',notes:'Updated exit'}
  const body = tradeEditRequest(record,draft,exit,now)
  assert.equal(body.entry.entry_at, entered)
  assert.equal(body.exit.exit_at, exited)
  assert.equal(body.expected_revision, 2)
  assert.equal('setup_id' in body.entry, false)
  assert.throws(() => tradeEditRequest(record,draft,{...exit,at:'2026-10-29T01:00Z'},now))
  assert.equal(tradeEditRequest({...record,exit:null},draft,null,now).exit,null)
})

test('trade edits save later zones separately and protect original entry zones',()=>{
  const record = {revision:1, entry:{entry_at:form.entryAt}, context:{entry_zones:[{label:'Floor'}]}}
  const ceiling = {label:'Ceiling',kind:'resistance',lower:'1.12',upper:'1.13',timeframe:'H4',originAt:'2026-10-21T12:00Z'}
  const draft = {...form, zonesEdited:true, reviewZones:[ceiling]}
  const body = tradeEditRequest(record,draft,null,now)
  assert.equal(body.review_zones[0].label,'Ceiling')
  assert.equal(body.entry.entry_zones,undefined)
  assert.deepEqual(tradeEditRequest(record,{...draft,reviewZones:[]},null,now).review_zones,[])
  assert.throws(()=>tradeEditRequest(record,{...draft,reviewZones:[{...ceiling,label:'floor'}]},null,now))
})

test('entry zone corrections preserve precise timestamps, slot order and the original entry',()=>{
  const original = {label:'Floor',kind:'support',lower:'1.095',upper:'1.096',timeframe:'H4',
    origin_at:'2026-10-20T11:04:40.123456+00:00',observed_at:'2026-10-20T12:00:01+00:00'}
  const context = {entry_zones:[{...original,label:'Old floor'},original],review_zones:[{label:'Later'}],
    setup:{snapshot:{zones:[{label:'Linked'}]}}}
  const record = {revision:2,entry:{entry_at:form.entryAt},context}
  const entryZoneCorrections = zoneDrafts([null,original])
  entryZoneCorrections[1].label = 'New floor'
  entryZoneCorrections[1].lower = '1.09450'
  const draft = {...form,entryZoneCorrections,entryZonesEdited:true}
  const body = tradeEditRequest(record,draft,null,now)
  assert.deepEqual(body.entry_zone_corrections,[null,{...original,label:'New floor',lower:'1.09450'}])
  assert.equal(body.entry.entry_zones,undefined)
  assert.equal(body.review_zones,undefined)
  assert.equal(context.entry_zones[1].label,'Floor')
  const saved = {...context,entry_zone_corrections:body.entry_zone_corrections}
  assert.deepEqual(savedTradeZones(saved).map(z=>z.label),['Linked','New floor','Later'])
  assert.deepEqual(coachZones({context:saved}).map(z=>z.label),['Linked','New floor','Later'])
  assert.equal(tradeEditRequest({...record,context:saved},form,null,now).entry_zone_corrections,undefined)
})

test('zone corrections validate the final set across linked, entry and review zones and respect the entry cutoff',()=>{
  const floor = {label:'Floor',kind:'support',lower:'1.095',upper:'1.096',timeframe:'H4'}
  const context = {entry_zones:[floor],review_zones:[{...floor,label:'Later'}],setup:{snapshot:{zones:[{label:'Setup'}]}}}
  const record = {revision:0,entry:{entry_at:form.entryAt},context}
  const [zone] = zoneDrafts([floor])
  const edit = (patch,extra={})=>tradeEditRequest(record,{...form,entryZonesEdited:true,
    entryZoneCorrections:[{...zone,...patch}],...extra},null,now)
  assert.throws(()=>edit({originAt:'2026-10-20T13:00:01Z'}),/entry time/)
  assert.throws(()=>edit({lower:'1.20000'}),/lower/)
  assert.throws(()=>edit({label:'sEtUp'}),/distinct/)
  assert.throws(()=>edit({label:'later'}),/distinct/)
  const both = edit({label:'Later'},{zonesEdited:true,reviewZones:[zone]})
  assert.equal(both.entry_zone_corrections[0].label,'Later')
  assert.equal(both.review_zones[0].label,'Floor')
  assert.throws(()=>edit({}, {zonesEdited:true,reviewZones:Array.from({length:7},(_,i)=>({...zone,label:'Level '+i}))}),/eight/)
})

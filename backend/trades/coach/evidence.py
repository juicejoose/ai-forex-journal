"""Capture an open-trade review at one cutoff, without changing saved entry evidence."""
from copy import deepcopy
from datetime import datetime
from decimal import Decimal
from uuid import uuid4
from market import data as md
from market import forming, hours
from trades import storage as trades
from trades import scores
from setups import evidence as setup_evidence
from setups.models import SetupZone
from trades.models import TradeAnalysisInput
from trades.zones import entry_zone_inputs
from trades.calculations import trade_outcome
from trades.analysis import latest_scheduled_close
from market.zone_history import analyze_zone_history, VERSION as HISTORY_VERSION
from market.zone_patterns import analyze_zone_patterns, VERSION as PATTERN_VERSION
from trades.coach.premise import premise_evidence
from market.score_history import recent_scores
from trades.coach.zone_context import earlier_zone_candles
from events.economic_calendar import read_calendar, refresh_calendar
from events.releases import release_context
from market.review_context import market_context
from database import get_connection

VERSION='trade_coach_evidence_v8'


def build_snapshot(identifier,request):
    record=trades.fetch_trade(identifier)
    if record['status']!='open': raise trades.TradeConflict('The coach reviews open trades only.')
    saved=next((a for a in record['strategy_analyses'] if a['source']=='entry_time'),None)
    if saved is None:
        record=trades.analyze_trade(identifier,TradeAnalysisInput(request_id=uuid4(),source='entry_time'))
        saved=next(a for a in record['strategy_analyses'] if a['source']=='entry_time')
    refresh_calendar()
    raw_quote=None
    if not hours.closure_at(datetime.now(md.UTC)):
        try: raw_quote=setup_evidence.fetch_quote()
        except md.MarketDataError: pass
    partial = forming.fetch(datetime.now(md.UTC)) if raw_quote is not None else None
    cutoff=datetime.now(md.UTC)
    closure = hours.closure_at(cutoff)
    if closure:
        raw_quote = partial = None
    entry = record['entry']
    entry_time = datetime.fromisoformat(entry['entry_at'])
    quote=setup_evidence.validated_quote(raw_quote,cutoff) if raw_quote is not None else {'status':'unavailable','reason':'A fresh practice quote was unavailable.'}
    # A recently opened trade can be newer than a quote that passed the freshness check.
    if quote['status'] == 'available' and datetime.fromisoformat(quote['time']) < entry_time:
        quote = {'status': 'unavailable', 'reason': 'The quote was recorded before entry.'}
    calculated=scores.build_scores(record,saved,cutoff)
    rows=calculated['full_trade']['candles']
    source=calculated['full_trade'].pop('source_candles') or saved['analysis']['reconstructed_snapshot']['source_candles']
    if any(datetime.fromisoformat(c['close_time'])>cutoff for c in source):
        raise md.MarketDataError('Coach evidence contains a candle beyond its cutoff.',502)
    latest=deepcopy(rows[-1] if rows else calculated['entry_score']['candle'])
    last=source[-1]
    reference=({'basis':'quote_midpoint','value':quote['midpoint'],'time':quote['time']} if quote['status']=='available' else
               {'basis':'last_completed_close','value':last['close'],'time':last['close_time']})
    context = record['context']
    entry_zones, current_zones, provenance = entry_zone_inputs(context)
    corrections = context.get('entry_zone_corrections')
    if request.zones is None:
        saved_review_zones = [SetupZone(**zone) for zone in context.get('review_zones', [])]
        zone_inputs = current_zones + saved_review_zones
        provenance.extend(['trade_edit'] * len(saved_review_zones))
        zone_source = 'saved_entry_setup'
        if context.get('entry_zones'):
            linked = context.get('setup') and context['setup']['snapshot']['zones']
            zone_source = 'setup_and_trade_entry_zones' if linked else 'trade_entry_zones'
        if saved_review_zones or corrections is not None:
            zone_source = 'saved_trade_zones'
    else: zone_inputs=request.zones;zone_source='review_annotations'
    if any((z.origin_at and z.origin_at>cutoff) or (z.observed_at and z.observed_at>cutoff) for z in zone_inputs):
        raise md.MarketDataError('Zone observation and origin times cannot be after the review cutoff.',422)
    zones=setup_evidence.zone_evidence(zone_inputs,reference,last)
    earlier = earlier_zone_candles(zone_inputs, source)
    zone_rows = earlier + source
    for index, zone in enumerate(zones):
        if zone_source == 'saved_trade_zones':
            zone['provenance'] = provenance[index]
        zone['history']=analyze_zone_history(zone,zone_rows,cutoff)
        zone['patterns']=analyze_zone_patterns(zone,zone_rows,cutoff,zone['history'])
    sign=1 if entry['direction']=='long' else -1
    before=calculated['entry_score']['summary'];after=scores.directional_summary(latest,entry['direction'])
    delta=None if before['net_score'] is None or after['net_score'] is None else sign*(after['net_score']-before['net_score'])
    changes=[]
    for old,new in zip(calculated['entry_score']['candle']['factors'],latest['factors']):
        if old['factor_id'] != new['factor_id']: raise trades.TradeConflict('Entry and current factors use different definitions.')
        changes.append({'factor_id':new['factor_id'],'name':new['name'],'entry':old,'latest':new})
    if datetime.fromisoformat(reference['time']) < entry_time:
        unrealized = {'basis': reference['basis'], 'pips': None, 'outcome': None,
                      'unavailable_reason': 'reference_before_entry'}
    else:
        result = trade_outcome(entry, {'exit_price': str(reference['value'])})
        unrealized = {'basis': reference['basis'], 'pips': result['pips'], 'outcome': result['outcome']}
    levels={}
    for name in ('initial_stop_loss','initial_take_profit'):
        value=entry.get(name)
        levels[name]={'price':value,'distance_from_reference_pips':float(abs(Decimal(value)-Decimal(str(reference['value'])))/Decimal('0.0001')) if value else None}
    snapshot = {'schema_version':1,'version':VERSION,'trade_id':record['id'],'entry_evidence_hash':record['evidence_hash'],
            'trade_revision':record['revision'],'trade_edited_at':record.get('edited_at'),'trade':deepcopy(entry),'entry_logged_at':record['created_at'],'cutoff_at':cutoff.isoformat(),
            'captured_at':datetime.now(md.UTC).isoformat(),'data_through':latest['close_time'],
            'latest_scheduled_close':latest_scheduled_close(cutoff).isoformat(),
            'market_closure': closure,
            'covers_latest_close':datetime.fromisoformat(latest['close_time'])==latest_scheduled_close(cutoff),
            'rule_set':calculated['rule_set'],'calculation_version':calculated['calculation_version'],
            'entry_analysis_id':saved['id'],'entry_analysis_hash':saved['analysis_hash'],
            'entry_score':calculated['entry_score'],'latest':latest,'latest_summary':{k:v for k,v in after.items() if k!='factors'},
            'recent_candles':recent_scores(rows),'full_trade':calculated['full_trade'],
            'source_candles':deepcopy(source),'earlier_zone_candles':earlier,'quote':quote,'reference_price':reference,
            'unrealized':unrealized,
            'initial_levels':levels,'directional_net_change':delta,'factor_changes':changes,
            'zones':zones,'zone_source':zone_source,'zone_history_version':HISTORY_VERSION,'zone_pattern_version':PATTERN_VERSION,
            'review_observations':request.observations,'annotation_provenance':'user_input_at_review_not_entry'}
    snapshot['forming_candle'] = forming.observation(
        partial, cutoff, quote, source, calculated['rule_set'], zones, entry_at=entry_time)
    with get_connection() as con:
        original_calendar = record['context'].get('original_entry_calendar')
        snapshot['entry_calendar'] = (original_calendar if original_calendar and
            datetime.fromisoformat(original_calendar['as_of']) == entry_time else read_calendar(con, entry_time))
        snapshot['review_calendar'] = read_calendar(con, cutoff)
    snapshot['entry_zones_corrected'] = corrections is not None
    snapshot['market_context'] = market_context(snapshot, release_context(cutoff))
    snapshot['premise_evidence'] = premise_evidence(snapshot, saved['analysis']['reconstructed_snapshot']['source_candles'],
                                                    entry_zones, current_zones)
    return snapshot

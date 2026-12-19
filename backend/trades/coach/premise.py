"""Evidence an open-trade coach can cite about the trader's written premise."""
from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import Field

from journals.grounding import StrictModel
from trades.calculations import PIP
from market.zone_history import analyze_zone_history
from market.zone_patterns import analyze_zone_patterns

ENTRY_NEAR_PIPS = Decimal('10')


class PremiseCheck(StrictModel):
    source: Literal['entry_reason', 'entry_observations']
    excerpt: str = Field(min_length=1, max_length=400)
    window: Literal['at_entry', 'since_entry']
    status: Literal['supported', 'challenged', 'awaiting_confirmation', 'unverifiable']
    explanation: str = Field(min_length=1, max_length=400)
    evidence_ids: list[str] = Field(max_length=4)


def _fill_proximity(zone, fill, previous):
    name = f"{zone.label} ({zone.kind}, {zone.lower}–{zone.upper})"
    if zone.lower <= fill <= zone.upper:
        if zone.lower == zone.upper:
            position = 'at the marked level of'
        elif fill == zone.lower:
            position = 'at the lower edge of'
        elif fill == zone.upper:
            position = 'at the upper edge of'
        else:
            position = 'inside'
        return f"Recorded entry fill {fill} was {position} {name}."

    above = fill > zone.upper
    edge = zone.upper if above else zone.lower
    side = 'above the upper edge' if above else 'below the lower edge'
    gap = abs(fill - edge) / PIP
    proximity = 'within' if gap <= ENTRY_NEAR_PIPS else 'outside'
    fact = (f"Recorded entry fill {fill} was {gap:.1f} pips {side} of {name}, "
            f"{proximity} the {ENTRY_NEAR_PIPS}-pip near range.")
    if previous is None:
        return fact
    close_at = datetime.fromisoformat(previous['close_time'])
    if any(stamp and stamp > close_at for stamp in (zone.origin_at, zone.observed_at)):
        return fact
    close = Decimal(str(previous['close']))
    if (above and close <= edge) or (not above and close >= edge):
        return fact
    previous_gap = abs(close - edge) / PIP
    difference = gap - previous_gap
    change = ('the same distance from that edge' if difference == 0 else
              f"{abs(difference):.1f} pips {'closer to' if difference < 0 else 'farther from'} that edge")
    return (f"{fact} The preceding H4 close at {previous['close_time']} was {close} "
            f"({previous_gap:.1f} pips {side}). The fill was {change}.")


def premise_evidence(snapshot, entry_source, entry_zones, current_zones=None):
    facts = []
    def add(window, stamp, text, **metadata):
        facts.append({'id': f'P{len(facts)+1}', 'window': window, 'through': stamp, 'text': text, **metadata})

    entry_at = datetime.fromisoformat(snapshot['trade']['entry_at'])
    baseline = snapshot['entry_score']
    hold = snapshot['full_trade']['candles']
    windows = []
    if baseline['covers_latest_scheduled_close']:
        windows.append(('at_entry', baseline['candle'], entry_source))
    if hold and snapshot['covers_latest_close']:
        windows.append(('since_entry', hold[-1], snapshot['source_candles']))

    for window, candle, source in windows:
        through = candle['close_time']
        cutoff = datetime.fromisoformat(through)
        rows = [r for r in source if datetime.fromisoformat(r['close_time']) <= cutoff]
        if candle['direction'] != 'insufficient_data' and candle.get('net_score') is not None:
            add(window, through, f"Four-factor H4 bias: {candle['direction']}, net {candle['net_score']:+g}.")
        for factor in candle['factors']:
            if factor['outcome'] != 'unavailable':
                readings = factor['evidence'][-1]['values']
                values = ', '.join(f"{key.replace('_', ' ')} {value:.5f}" for key, value in readings.items()
                                   if isinstance(value, (int, float)) and not isinstance(value, bool))
                add(window, through, f"{factor['name']} on this H4 close: {factor['outcome']}. {factor['reason']} {values}")
        if not rows or datetime.fromisoformat(rows[-1]['close_time']) != cutoff:
            continue
        zones = current_zones if window == 'since_entry' and current_zones is not None else entry_zones
        for index, original in enumerate(zones, 1):
            zone = {'id': f'Z{index}', **original.model_dump(mode='json')}
            name = f"{zone['label']} ({zone['kind']}, {zone['lower']}–{zone['upper']})"
            low, high = original.lower, original.upper
            close = Decimal(str(rows[-1]['close']))
            position = 'below' if close < low else 'above' if close > high else 'inside'
            if original.origin_at and original.origin_at > cutoff:
                continue
            origin_note = '' if original.origin_at else ' No zone origin was supplied for historical pattern checks.'
            add(window, through, f"H4 closed at {close} {position} {name}.{origin_note}")
            if not original.origin_at:
                continue
            if window == 'since_entry':
                closes = [Decimal(str(r['close'])) for r in rows if
                          datetime.fromisoformat(r['close_time']) > entry_at and
                          datetime.fromisoformat(r['open_time']) >= original.origin_at]
                if closes:
                    below, above = sum(c < low for c in closes), sum(c > high for c in closes)
                    add(window, through, f"{name}: {len(closes)} of {len(hold)} in-trade H4 closes covered "
                        f"from the zone origin. {below} below, {above} above, {len(closes)-below-above} inside.")
            if window == 'since_entry' and snapshot['zone_source'] != 'review_annotations':
                patterns = snapshot['zones'][index-1]['patterns']
            else:
                history = analyze_zone_history(zone, rows, cutoff)
                patterns = analyze_zone_patterns(zone, rows, cutoff, history)
                if window == 'at_entry' and history['visits']:
                    visit = history['visits'][-1]
                    last = visit['last_candle']
                    add(window, last['close_time'],
                        f"{name}. Last observed visit through entry covered {visit['overlap_candles']} "
                        f"H4 candles. The last overlapping candle closed {visit['last_close_position']} "
                        f"the zone at {last['close']:.5f}.",
                        kind='last_entry_visit', visit=visit)
            eligible = [event for event in patterns['events'] if window == 'at_entry' or
                        entry_at < datetime.fromisoformat(event['close_time']) <= cutoff]
            if eligible:
                counts = {kind: sum(e['kind'] == kind for e in eligible) for kind in patterns['counts']}
                period = 'through entry' if window == 'at_entry' else 'since entry'
                add(window, through, f"{name}. Observed {period} on completed H4 candles "
                    f"({patterns['status'].replace('_', ' ')}): {counts['rejection']} rejections, "
                    f"{counts['breakout']} breakouts, {counts['retest_held']} held retests, "
                    f"{counts['retest_invalidated']} invalidated retests.",
                    kind='zone_pattern_counts', counts=counts)
                event = eligible[-1]
                add(window, event['close_time'], f"{name}. {event['description']}")
    previous = None
    if baseline['covers_latest_scheduled_close']:
        close_at = datetime.fromisoformat(baseline['data_through'])
        if close_at < entry_at:
            previous = next((row for row in reversed(entry_source)
                             if datetime.fromisoformat(row['close_time']) == close_at), None)
    fill = Decimal(str(snapshot['trade']['entry_price']))
    for zone in entry_zones:
        if any(stamp and stamp > entry_at for stamp in (zone.origin_at, zone.observed_at)):
            continue
        add('at_entry', snapshot['trade']['entry_at'], _fill_proximity(zone, fill, previous),
            kind='entry_zone_proximity')
    for event in snapshot.get('entry_calendar', {}).get('upcoming', []):
        add('at_entry', snapshot['trade']['entry_at'],
            f"The calendar available at entry scheduled {event['currency']} {event['title']} for {event['at']}.")
    for event in snapshot.get('review_calendar', {}).get('recent', []):
        release = event.get('release')
        if release and entry_at < datetime.fromisoformat(release['at']):
            add('since_entry', release['observed_at'], f"{event['title']} was published at {release['at']}. "
                + (release['result'] or 'The numeric result was unavailable.'))
    return facts


def validate_premise(checks, snapshot):
    facts = {f['id']: f for f in snapshot['premise_evidence']}
    seen = set()
    if not any(check.source == 'entry_reason' for check in checks):
        raise ValueError('Missing entry reason.')
    for check in checks:
        if check.excerpt not in snapshot['trade'].get(check.source, ''):
            raise ValueError('The quoted premise must come from the saved entry.')
        key = (check.source, check.excerpt, check.window)
        if key in seen:
            raise ValueError('Duplicate premise check.')
        seen.add(key)
        refs = check.evidence_ids
        if len(refs) != len(set(refs)) or any(i not in facts or facts[i]['window'] != check.window for i in refs):
            raise ValueError('Invalid premise evidence or time window.')
        if check.status in ('supported', 'challenged') and not refs:
            raise ValueError('A finding about the premise needs observed market evidence.')

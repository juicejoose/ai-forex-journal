"""Trade zone inputs and read-only history for the displayed H4 timeline."""
from datetime import datetime

from market.zone_history import analyze_zone_history
from market.zone_patterns import analyze_zone_patterns
from setups.evidence import zone_evidence
from setups.models import SetupZone


def entry_zone_inputs(context):
    """Separate the original levels from the current corrected entry levels."""
    original = context.get('setup')
    linked = original['snapshot']['zones'] if original else []
    manual = context.get('entry_zones', [])
    entry_zones = [SetupZone(**{k: z[k] for k in SetupZone.model_fields if k in z})
                   for z in [*linked, *manual]]
    # Preserve the logged levels for at-entry checks even when a correction
    # changes a label, removes a level, or shifts the remaining chart indexes.
    corrections = context.get('entry_zone_corrections')
    current_zones = entry_zones[:len(linked)]
    provenance = ['entry_record'] * len(linked)
    for logged, current in zip(manual, corrections if corrections is not None else manual, strict=True):
        if current is not None:
            current_zones.append(SetupZone(**current))
            provenance.append('entry_correction' if current != logged else 'entry_record')
    return entry_zones, current_zones, provenance


def timeline_zone_history(context, rows, cutoff):
    """Rebuild history from chart prices only. Ignore any frozen setup statistics."""
    _, current, provenance = entry_zone_inputs(context)
    edits = [SetupZone(**zone) for zone in context.get('review_zones', [])]
    if not current and not edits:
        return None
    provenance.extend(['trade_edit'] * len(edits))
    source = [row for row in rows if row['complete'] and row['timeline_phase'] != 'after_exit'
              and datetime.fromisoformat(row['close_time']) <= cutoff]
    # The timeline always includes completed pre-entry candles.
    last = source[-1]
    zones = []
    for index, item in enumerate(current + edits):
        late = any(t and t > cutoff for t in (item.origin_at, item.observed_at))
        # A post-exit annotation may remain visible as a chart reference only.
        zone = item.model_dump(mode='json') if late else zone_evidence([item], {'value': last['close']}, last)[0]
        zone.update(id=f'Z{index + 1}', provenance=provenance[index])
        if late:
            zone['history'] = {'status': 'after_cutoff', 'origin_at': zone['origin_at']}
        else:
            zone['history'] = analyze_zone_history(zone, source, cutoff)
            zone['patterns'] = analyze_zone_patterns(zone, source, cutoff, zone['history'])
        zones.append(zone)
    return {'cutoff_at': cutoff.isoformat(), 'data_through': last['close_time'],
            'last_close': last['close'], 'zones': zones}

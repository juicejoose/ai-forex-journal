"""Describe the purpose of frozen evidence without changing its role or points."""

VERSION = 1

# A class describes the question an input answers. A fact's existing role
# describes its relationship to the proposed side. They are independent.
CLASSES = {
    "strategy": "primary_signal",
    "score_history": "primary_signal",
    "structure": "primary_signal",
    "momentum": "supporting_evidence",
    "timeframes": "supporting_evidence",
    "zone_reaction": "confirmation",
    "bos": "confirmation",
    "choch": "warning",
    "range": "market_condition",
    "swing_detail": "market_condition",
    "volatility": "risk_context",
    "news": "risk_context",
    "calendar": "timing_risk",
    "forming": "provisional",
    "premise": "premise_evaluation",
    "plan": "trade_quality",
    "entry": "reference",
    "price": "reference",
    "zone_history": "reference",
    "challenge": "limitations",
    "other": "reference",
}

INSTRUCTIONS = """
Use evidence_classification.groups to interpret each input in the assessments
specified by its scope. All includes the original review, independent perspective
and overall verdict. Market covers the independent and overall readings. Overall
is overall only. Schedule is timing for the original and overall readings only.
Categories explain purpose, never weights, independent votes or new citation IDs.
The use field limits how the group contributes. Even in a signal group only
individual supports or conflicts roles supply direction. Preserve all existing
fact roles, citation rules, missing-data limits and the pending entry baseline.

Anchor the reading in the four-factor strategy. Score windows, history, streaks
and momentum describe that same strategy. History is primary evidence of
persistence but context only for direction. Momentum is already scored. Do not
count either twice. The separate Python weighting uses non-overlapping score
periods and a persistence adjustment inside swing direction. The classification
of overlapping history and swing details as context still applies to prose.
Compare confirmed H4 structure with this reading where allowed.
Confirmation describes a rule match, which can oppose the user's side. Only
latest eligible zone matches can provide directional confirmation. A BOS describes
continuation at its own close, a CHoCH warns of a challenge to the prior trend.
Both are context only, as are consolidation, risk, premise and plan quality.
Never turn a category into a probability, numeric weight or automatic override.
"""


def _fact_group(fact, through):
    """Only server-defined fields can classify a fact. Ignore all free text."""
    evidence = fact["evidence"]
    scope = evidence.get("scope")
    if "economic_calendar" in evidence or scope == "economic_calendar":
        return "calendar"
    if "pattern_event" in evidence:
        event = evidence["pattern_event"]
        if (fact["role"] in ("supports", "conflicts") and event.get("close_time") == through
                and event.get("kind") in ("rejection", "breakout", "retest_held")):
            return "zone_reaction"
        return "zone_history"
    if "zone" in evidence:
        return "zone_history"
    if scope == "entry":
        return "entry"
    if scope in ("full_trade", "recent") or fact["role"] == "change":
        return "score_history"
    if scope in ("latest", "summary") or "score_window" in evidence:
        return "strategy"
    if scope == "current_factor" or "factor_id" in evidence:
        factor = evidence.get("factor_id") or evidence["result"]["factor_id"]
        return "momentum" if factor == "momentum" else "strategy"
    if "reference" in evidence:
        return "price"
    if "initial_levels" in evidence and not any(v.get("price") for v in evidence["initial_levels"].values()):
        return "entry"
    if "initial_levels" in evidence or "trade_plan" in evidence:
        return "plan"
    return "other"


def classify(snapshot, basis):
    """Freeze one compact map for the model and the UI at review time."""
    groups = {}
    roles = basis["context_roles"]
    trade = snapshot.get("trade")
    readout = snapshot["catalog"].get("readout", {})

    def add(key, scope="all", *, fact=None, context=None):
        group = groups.setdefault(key, {
            "category": CLASSES[key], "scope": scope,
            "use": "timing" if scope == "schedule" else "context",
        })
        role = None
        if fact:
            group.setdefault("fact_ids", []).append(fact["id"])
            role = fact["role"]
        if context:
            group.setdefault("context_ids", []).append(context)
            role = roles[context]
        if role in ("supports", "conflicts") and key in (
                "strategy", "momentum", "zone_reaction", "structure", "timeframes"):
            if not basis["limitation"]:
                group["use"] = "signal"

    for fact in snapshot["catalog"]["facts"]:
        key = _fact_group(fact, snapshot["data_through"])
        if key == "score_history" and readout.get("hold_closes") == 0:
            key = "entry"
        add(key, "schedule" if key == "calendar" else "all", fact=fact)

    # Some inputs have no standalone fact ID. Never invent one for the model.
    if readout.get("hold_alignment") or (snapshot.get("score_windows") or {}).get("history"):
        add("score_history")
    if trade or snapshot["entry"].get("observations"):
        add("premise")
    for key in ("structure", "daily", "weekly", "volatility", "news"):
        if key in roles:
            add("timeframes" if key in ("daily", "weekly") else key, "market", context=key)
    if "structure_detail" in roles:
        structure = snapshot["market_context"]["structure"]
        # One shared citation covers the details. It cannot identify a specific
        # break or range observation, so keep these qualifiers separate.
        add("swing_detail", "market", context="structure_detail")
        for event in structure.get("breaks", []):
            if event["kind"] in ("bos", "choch"):
                add(event["kind"], "market")
        if structure.get("range_check"):
            add("range", "market")
    if "forming" in roles:
        add("forming", "overall", context="forming")
    for key in ("counterargument", "blind_spots"):
        add("challenge", "market", context=key)
    return {"version": VERSION, "groups": groups}

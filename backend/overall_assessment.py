"""Evidence bounds for the joint opinion. The original analyses keep their own labels."""
from typing import Literal

from pydantic import Field

import evidence_classification
from independent_review import check_interpretation
from journals.grounding import StrictModel


class OverallAssessment(StrictModel):
    verdict: Literal["supported", "contradicted", "mixed", "insufficient_evidence"]
    explanation: str = Field(min_length=1, max_length=420)
    fact_ids: list[str] = Field(min_length=1, max_length=4)
    context_ids: list[Literal["structure", "structure_detail", "daily", "weekly", "volatility", "news", "forming",
                              "counterargument", "blind_spots"]] = Field(min_length=1, max_length=5)


INSTRUCTIONS = """
After the individual analyses, write overall_assessment as the single main headline.
Decide how well the frozen evidence supports the user's long or short direction at
the cutoff. Keep the original setup assessment or Python trade alignment intact.
Use market_context in the independent review and the overall assessment only.
Keep the original analysis grounded in the strategy, plan, zones, notes and
timing evidence provided for that analysis.
Synthesize the strategy, relevant zone reactions, user premise or optional plan,
independent perspective, H4 structure, daily and weekly context, volatility, and
any official release context. For an open trade, address whether the premise
still holds given changes since entry. For a setup, evaluate the proposed idea
without assuming a fill. Do not grade performance or issue trading instructions.

Only in overall_assessment, also consider forming_candle if supplied. This is a
frozen, provisional snapshot, never a completed signal. Weigh its body, wicks,
developing momentum and if_closed_now bias against completed evidence. Cite
"forming" in context_ids if used. A possible_break in zone_reads REQUIRES
that citation. Briefly explain its risk or relevance for the user's direction
and explicitly call it unconfirmed until the candle closes. Below support is a
possible downside break, above resistance a possible upside break. wick_back
means price went beyond the edge but is no longer beyond it. Contact, recovery,
an open beyond the edge or a previously broken level is not a new breakout.
Use only the supplied zone states. The last candle price and the separate
quote may differ. Never infer an exact path, order of extremes, or time of
contact. When overlaps_entry is true the range can include pre-entry movement.
Never use a forming observation to confirm a pattern, decide direction, add
points, establish a premise, or override a pending close. If absent, never
reconstruct it from a quote, chart or later price.

Explain the decisive agreement or tension between the original evidence and
the independent reading in one or two short sentences. Prefer specific implications
to a recap. Weigh materiality without fixed weights, extra strategy points or
double-counting overlapping observations. Keep all the same qualitative prose
and evidence restrictions. The independent review remains a separate analysis.
Use only general implications of verified news_read here. Keep report details in
news_read. Calendar timing, releases and ATR can qualify risk, never decide direction.
Use "structure" for confirmed H4 swing direction. Cite "structure_detail" when using
swing persistence, freshness, BOS, CHoCH or the possible range check. These qualify
the reading without adding a directional vote. A change of character is a warning,
not a confirmed reversal. A swing break and a zone event on the same move may
overlap. Never count that move twice or use a historical break as current confirmation.

Cite one to four distinct relevant non-calendar facts in overall_assessment.fact_ids.
Include a directional fact if any are available. In context_ids cite one to five
distinct keys from overall_basis.context_roles that contributed to the synthesis.
Prefer applicable structure, daily or weekly evidence. Cite news only for a supplied
news_read. The role of each reference is relative to the proposed or recorded side.
Only roles supports and conflicts count as directional evidence. Context and a
hypothetical counterargument alone cannot establish opposition.
- supported needs a cited supports role, contradicted needs a cited conflicts role.
- mixed requires BOTH roles across the cited facts and context, with meaningful
  competing signals. Do not default to mixed for a minor caveat.
- insufficient_evidence means the evidence cannot sustain a directional review.
  It is required when overall_basis.limitation is set. Explain the gap, especially
  when a new H4 close is still pending.
""" + evidence_classification.INSTRUCTIONS


def classify(snapshot):
    return evidence_classification.classify(snapshot, basis(snapshot))


def basis(snapshot):
    """Classify only supplied observations. No aggregation or extra strategy points."""
    trade = snapshot.get("trade")
    direction = (trade or snapshot["entry"])["direction"]
    limitation = None
    if trade:
        readout = snapshot["catalog"]["readout"]
        if not readout["hold_closes"]:
            limitation = "no_new_close"
        elif readout["strategy_alignment"] == "insufficient_evidence":
            limitation = "latest_strategy_unavailable"
    elif snapshot["rule_evaluation"]["summary"]["direction"] == "insufficient_data":
        limitation = "strategy_unavailable"

    context = snapshot.get("market_context") or {}
    roles = {"counterargument": "context", "blind_spots": "context"}
    for key in ("structure", "daily", "weekly"):
        movement = context.get(key, {}).get("direction")
        if movement in ("rising", "falling"):
            aligned = (direction == "long") == (movement == "rising")
            roles[key] = "supports" if aligned else "conflicts"
        elif movement == "mixed":
            roles[key] = "context"
    if context.get("volatility") is not None:
        roles["volatility"] = "context"
    structure = context.get("structure", {})
    if context.get("version") == "review_context_v2" and any(
            structure.get(key) for key in ("highs", "lows", "breaks", "range_check")):
        roles["structure_detail"] = "context"
    if context.get("news", {}).get("reports"):
        roles["news"] = "context"
    if snapshot.get("forming_candle"):
        roles["forming"] = "context"
    return {"context_roles": roles, "limitation": limitation}


def validate(overall, snapshot, facts):
    check_interpretation(overall.explanation)
    allowed = basis(snapshot)
    if allowed["limitation"] and overall.verdict != "insufficient_evidence":
        raise ValueError("Incomplete evidence cannot support a current verdict")
    roles = allowed["context_roles"]
    bar = snapshot.get("forming_candle")
    if (bar and any(z["state"] == "possible_break" for z in bar["zone_reads"])
            and "forming" not in overall.context_ids):
        raise ValueError("The potential break requires a forming candle citation")
    if (len(set(overall.fact_ids)) != len(overall.fact_ids)
            or len(set(overall.context_ids)) != len(overall.context_ids)
            or not set(overall.context_ids) <= roles.keys()):
        raise ValueError("Invalid combined assessment references")
    cited = set()
    for identifier in overall.fact_ids:
        fact = facts.get(identifier)
        if (not fact or "economic_calendar" in fact["evidence"]
                or fact["evidence"].get("scope") == "economic_calendar"):
            raise ValueError("Unknown or schedule-only assessment fact")
        cited.add(fact["role"])
    if (overall.verdict != "insufficient_evidence" and not cited.intersection({"supports", "conflicts"})
            and any(f["role"] in ("supports", "conflicts") for f in facts.values())):
        raise ValueError("Missing primary directional evidence")
    cited.update(roles[key] for key in overall.context_ids)
    required = {"supported": {"supports"}, "contradicted": {"conflicts"},
                "mixed": {"supports", "conflicts"}, "insufficient_evidence": set()}
    if not required[overall.verdict] <= cited:
        raise ValueError("The cited evidence cannot justify the combined assessment")

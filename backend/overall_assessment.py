"""Evidence bounds for the joint opinion. The original analyses keep their own labels."""
from typing import Literal

from pydantic import Field

import assessment_weighting
import conditional_overrides
import evidence_classification
from independent_review import check_interpretation
from journals.grounding import StrictModel


class OverallExplanation(StrictModel):
    explanation: str = Field(min_length=1, max_length=420)
    fact_ids: list[str] = Field(min_length=1, max_length=4)
    context_ids: list[Literal["structure", "structure_detail", "daily", "weekly", "volatility", "news", "forming",
                              "counterargument", "blind_spots"]] = Field(min_length=1, max_length=5)


class OverallAssessment(OverallExplanation):
    """Older unweighted assessments included the model's verdict."""
    verdict: Literal["supported", "contradicted", "mixed", "insufficient_evidence"]


class SecondOpinion(StrictModel):
    would_downgrade: bool
    explanation: str = Field(min_length=1, max_length=360)
    fact_ids: list[str] = Field(max_length=3)
    context_ids: list[Literal["structure", "daily", "weekly"]] = Field(max_length=3)
    rule_ids: list[Literal["opposing_choch", "two_closes", "three_closes", "critical_zone"]] = Field(max_length=4)


class ReviewedExplanation(OverallExplanation):
    second_opinion: SecondOpinion


INSTRUCTIONS = """
If market_closure is present the review uses the latest completed H4 close
available at the cutoff. Treat the closure as timing only. Never describe
the price as live, infer a forming candle or count closed hours as a signal.
For overall_assessment explain Python's frozen weighting.overrides.final_verdict relative to the
proposed or recorded side. This is a signed alignment score, never a probability.
Do not supply, recompute, upgrade or downgrade the verdict or any points.
weighting.verdict is the original baseline. Explain any change using the strongest
active rule in weighting.overrides.triggers. Opposing CHoCH with an adverse latest
net or two adverse closes can lower a favorable baseline one step. Three strongly
opposing closes or an unreclaimed critical zone cap it at mixed. Rules never stack.
These are safeguards on the label only. A zone break is not a confirmed reversal.

Separately, in overall_assessment.second_opinion give an advisory comparison from
the SAME original baseline, never from the final verdict. Independently consider
whether the completed evidence warrants a one-step downgrade, even if you disagree
with a Python rule. Never copy the rule automatically or apply a second penalty.
Set would_downgrade true only if overrides.one_step is non-null AND you cite a
material conflict. Otherwise return false. Give a short qualitative reason.
Cite at least one non-calendar fact_id, available directional context_id (structure,
daily or weekly), or rule_id from the active triggers. Use empty lists where unused.
A downgrade requires a cited conflicts role or active trigger. Do not use provisional
prices, news, calendar timing, profit, loss, or unsupported assumptions here.
These fields never decide the official verdict. Omit numbers, number words,
rule identifiers and trading advice from explanations. A zone marked
outside_at_start was already beyond the edge and has no fresh break.
Use weighting only within overall_assessment. Keep the individual setup
assessment, independent perspective and latest H4 trade alignment separate.
The component points already include direction and weight. Positive favors the
user's side even for shorts. Null means unavailable. Empty strategy periods
redistribute within the strategy allocation. Other unavailable inputs reduce
coverage. Describe the strongest contributors and any material tension or gaps.
Only the non-overlapping strategy periods, confirmed swing direction and its
persistence adjustment, strongest eligible latest zone rule and higher timeframe
directions contribute. Earlier in-trade closes have their own weighted average.
Do not add overlapping averages, streaks or momentum again. Cite the full trade
or applicable score window when discussing the earlier periods. Use qualitative
language. Python displays the actual figures and the full contribution table.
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
to a recap. Explain materiality without adding extra strategy points or
double-counting overlapping observations. Keep all the same qualitative prose
and evidence restrictions. The independent review remains a separate analysis.
Use only general implications of verified news_read here. Keep report details in
news_read. Calendar timing, releases and ATR can qualify risk, never decide direction.
Use "structure" for confirmed H4 swing direction. Cite "structure_detail" when using
swing persistence, freshness, BOS, CHoCH or the possible range check. The persistence
adjustment belongs to the same swing direction. A change of character is a warning,
not a confirmed reversal. A swing break and a zone event on the same move may
overlap. Never count that move twice or use a historical break as current confirmation.

Cite one to four distinct relevant non-calendar facts in overall_assessment.fact_ids.
Include a directional fact if any are available. In context_ids cite one to five
distinct keys from overall_basis.context_roles that contributed to the synthesis.
Prefer applicable structure, daily or weekly evidence. Cite news only for a supplied
news_read. The role of each reference is relative to the proposed or recorded side.
Context and hypothetical risks cannot supply additional votes. For mixed, explain
the opposing contributions. For neutral, explain the limited directional evidence.
For insufficient_evidence, explain the limitation, especially a pending H4 close.
""" + evidence_classification.INSTRUCTIONS


def classify(snapshot):
    return evidence_classification.classify(snapshot, basis(snapshot))


def review_inputs(snapshot, *, setup_rows=None):
    allowed = basis(snapshot)
    weighting = assessment_weighting.calculate(snapshot, allowed["limitation"], setup_rows=setup_rows)
    weighting["overrides"] = conditional_overrides.evaluate(snapshot, weighting, setup_rows=setup_rows)
    return {
        "evidence_classification": evidence_classification.classify(snapshot, allowed),
        "weighting": weighting,
    }


def _official(weighting):
    return weighting["overrides"]["final_verdict"] if "overrides" in weighting else weighting["verdict"]


def render(result, snapshot):
    data = result.model_dump()
    if snapshot.get("weighting"):
        data["overall_assessment"]["verdict"] = _official(snapshot["weighting"])
    return data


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


def _cited_roles(ids, facts):
    cited = set()
    for identifier in ids:
        fact = facts.get(identifier)
        if (not fact or "economic_calendar" in fact["evidence"]
                or fact["evidence"].get("scope") == "economic_calendar"):
            raise ValueError("Unknown or schedule-only assessment fact")
        cited.add(fact["role"])
    return cited


def _validate_opinion(opinion, overrides, roles, facts):
    check_interpretation(opinion.explanation)
    if (any(len(set(ids)) != len(ids) for ids in (opinion.fact_ids, opinion.context_ids, opinion.rule_ids))
            or not set(opinion.context_ids) <= roles.keys()
            or not set(opinion.rule_ids) <= set(overrides["triggers"])):
        raise ValueError("Invalid second opinion references")
    cited = _cited_roles(opinion.fact_ids, facts)
    if any("reference" in facts[key]["evidence"] or "unrealized" in facts[key]["evidence"]
           for key in opinion.fact_ids):
        raise ValueError("Quotes and performance cannot justify a second opinion")
    cited.update(roles[key] for key in opinion.context_ids)
    if not cited and not opinion.rule_ids:
        raise ValueError("Missing second opinion evidence")
    if opinion.would_downgrade and (not overrides["one_step"] or
                                    ("conflicts" not in cited and not opinion.rule_ids)):
        raise ValueError("Unsupported hypothetical downgrade")


def validate(overall, snapshot, facts):
    check_interpretation(overall.explanation)
    allowed = basis(snapshot)
    weighting = snapshot.get("weighting")
    if not weighting and not isinstance(overall, OverallAssessment):
        raise ValueError("The frozen weighted assessment is missing")
    verdict = _official(weighting) if weighting else overall.verdict
    if allowed["limitation"] and verdict != "insufficient_evidence":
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
    cited = _cited_roles(overall.fact_ids, facts)
    if (verdict != "insufficient_evidence" and not cited.intersection({"supports", "conflicts"})
            and any(f["role"] in ("supports", "conflicts") for f in facts.values())):
        raise ValueError("Missing primary directional evidence")
    if weighting:
        if "overrides" in weighting:
            _validate_opinion(overall.second_opinion, weighting["overrides"], roles, facts)
        # The frozen component table justifies the Python verdict. The AI only
        # selects references for its explanation, including non-directional cautions.
        return
    cited.update(roles[key] for key in overall.context_ids)
    required = {"supported": {"supports"}, "contradicted": {"conflicts"},
                "mixed": {"supports", "conflicts"}, "insufficient_evidence": set()}
    if not required[overall.verdict] <= cited:
        raise ValueError("The cited evidence cannot justify the combined assessment")

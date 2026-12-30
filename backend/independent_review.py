"""Shared assessment language checks and the independent review of frozen evidence."""
import re

from pydantic import Field

from journals.grounding import StrictModel, _check_explanation


class Observation(StrictModel):
    explanation: str = Field(min_length=1, max_length=360)
    fact_ids: list[str] = Field(min_length=1, max_length=3)


class IndependentReview(StrictModel):
    perspective: Observation
    market_read: str = Field(min_length=1, max_length=480)
    news_read: Observation | None
    counterargument: Observation
    blind_spots: list[Observation] = Field(min_length=1, max_length=2)
    check_id: str | None


INSTRUCTIONS = """
Write independent_review as a second opinion on the user's direction. Apply general
trading principles to the frozen facts. A principle can explain a risk or an
alternative interpretation. It cannot establish a new observation. Keep the
original assessment, labels, evidence lists and scores separate and unchanged.
Reason from the saved observations before reading meaning into the user's thesis.
Consider indicator lag, signal overlap, temporary versus sustained movement,
or the difference between a directional bias and confirmation at a particular
level. Pick a relevant principle and explain the implication in plain English.
Avoid generic cautions or a checklist of principles. Only overall_assessment gives
the combined verdict.

- perspective: Explain a relationship the headline may obscure and why it matters.
  For example, signals derived from the same prices can agree without providing
  independent confirmation. Choose what actually matters here. Avoid restating the summary.
- market_read: In a few short sentences, compare the proposed or recorded direction
  with market_context.structure, daily and weekly closes, and explain the volatility
  context. Python supplies every value. Swing highs and lows each need two completed
  neighbors on each side. Rising or falling structure requires both swing pairs to
  agree. Where available, use structure.persistence to distinguish an emerging
  sequence from repeated higher or lower swings. Its strength describes repetition,
  never size, reliability or probability. confirmed_bars_ago counts completed closes
  since confirmation, not since the pivot candle. structure.breaks lists up to the
  last three classified breaks, oldest first. Only a completed close strictly
  beyond a previously confirmed swing qualifies. BOS continues the prior swing
  direction. CHoCH challenges it but does not confirm a reversal. Use bars_ago
  to separate earlier breaks from the latest close. Do not infer a break from a
  wick, forming candle, zone event or missing data. With no clear prior direction,
  neither label applies. A true range_check.possible_range means the full high-low
  span of six closed bars fits within twice the pre-window ATR. Describe it as
  possible consolidation only. A false or missing reading cannot establish a trend.
  Discuss the most relevant observation if material. Do not invent classifications.
  The daily and weekly directions compare three fully closed periods, each
  derived from the same H4 prices. Mixed is inconclusive. A missing reading is
  unknown. Volatility compares the latest Wilder H4 average true range to its prior
  mean. It describes movement size only. Never infer a breakout, directional vote,
  exhaustion or consolidation from volatility alone. The app attaches all these
  observations directly to market_read. Use the words daily, weekly and ATR
  without digits. Treat these readings as of market_context.through. Never
  backdate the setup or trade review context to an earlier entry.
- news_read: Return null when market_context.news.reports is empty. Otherwise
  explain the relevance and limitations of the most material published figures
  in a single brief qualitative observation. Cite only the corresponding report
  IDs in its fact_ids. Keep published figures separate from future schedules.
  When a report has a null at field, its exact release time is unknown. These figures come from an
  observed BLS series and may include revisions. Never assume original publication
  timing or that these exact figures were available at entry.
  Distinguish limited coverage and older reports from fresh information. No
  consensus, surprise, policy forecast, directional vote, causation or inferred
  market reaction. Do not attribute later reports to the original entry decision.
  Keep report details here. Only the qualitative implications may carry over
  to overall_assessment, with a news reference.
- counterargument: Make the strongest credible case against the user's direction.
  If any fact has role conflicts, cite at least one of those facts. Otherwise,
  question an assumption underpinning the idea and explain what remains unproven.
  Do not invent an opposing signal. A possible alternative must sound conditional.
- blind_spots: Identify one or two distinct assumptions, evidence gaps or risks of
  misreading the data. Explain the consequence of each. Do not diagnose the trader's
  emotions. If the evidence is sparse, explain the limits of what can be inferred.
- check_id: Choose a single relevant saved watch or invalidation condition ID that
  could help distinguish the interpretations, or null if none fits. The app displays
  its exact wording separately. Never present that future condition as observed.

Use a short sentence or two per observation. Cite one to three distinct relevant
IDs from facts in each technical fact_ids list. Use neither premise nor condition IDs as facts.
Leave economic calendar items in the existing timing context only. Never use them
to justify this technical interpretation. Keep every explanation qualitative,
plain text and subject to the same number and certainty restrictions as the main
review. Do not put IDs, prices, times, counts, percentages or number words in prose.
No new scores, instructions to trade, probabilities, targets, levels, outside news,
assumed fundamentals, other timeframes, chart patterns or indicators absent from the
saved facts. Do not infer the market path between observations or beyond the cutoff.
"""

_UNSUPPORTED = re.compile(
    r"(?:^|[.!?]\s+)(?:buy|sell|enter|exit|go (?:long|short))\b|"
    r"[,;:]\s+(?:go (?:long|short)|(?:buy|sell|enter|exit)(?=$|[.!?]| eur/?usd\b))\b|"
    r"\b(?:guarantee[ds]?|certain profit|risk[- ]free|confirmed (?:breakout|retest|rejection|reversal)|"
    r"(?:buy|sell|enter|exit|hold|close) now|"
    r"(?:close|hold|exit|enter|open) (?:the|this|your|a) (?:(?:long|short) )?(?:trade|position)|"
    r"(?:you should|you must|i recommend) "
    r"(?:(?:buy|sell|enter|exit|hold|close|move|raise|lower)\w*|go(?:ing)? (?:long|short))|"
    r"(?:move|tighten|widen|raise|lower|set|adjust) (?:the|your) (?:stop|target|take[- ]profit))\b", re.I,
)


def check_interpretation(explanation):
    """Validate generated assessment prose, never the trader's verbatim excerpts."""
    _check_explanation(explanation)
    text = " ".join(explanation.casefold().split())
    if _UNSUPPORTED.search(text):
        raise ValueError("Unsupported interpretation")
    return text


def validate_independent_review(review, facts, conditions, context):
    """Check references and boundaries. Interpretation of a valid fact remains qualitative."""
    seen = set()
    technical = (review.perspective, review.counterargument, *review.blind_spots)
    reports = {r["id"] for r in (context or {}).get("news", {}).get("reports", [])}
    if bool(reports) != bool(review.news_read):
        raise ValueError("Published news must match coverage")
    if review.news_read:
        refs = review.news_read.fact_ids
        if len(refs) != len(set(refs)) or not set(refs) <= reports:
            raise ValueError("Unknown or duplicate official report")
    prose = [review.market_read, *(item.explanation for item in technical)]
    if review.news_read:
        prose.append(review.news_read.explanation)
    for explanation in prose:
        text = check_interpretation(explanation)
        if text in seen:
            raise ValueError("Repeated interpretation")
        seen.add(text)
    for item in technical:
        if len(set(item.fact_ids)) != len(item.fact_ids):
            raise ValueError("Duplicate interpretation reference")
        for identifier in item.fact_ids:
            fact = facts.get(identifier)
            if not fact:
                raise ValueError("Unknown interpretation reference")
            evidence = fact["evidence"]
            if "economic_calendar" in evidence or evidence.get("scope") == "economic_calendar":
                raise ValueError("Calendar facts are timing context only")
    conflicts = {key for key, fact in facts.items() if fact["role"] == "conflicts"}
    if conflicts and conflicts.isdisjoint(review.counterargument.fact_ids):
        raise ValueError("Counterargument omitted known opposition")
    if review.check_id is not None and conditions.get(review.check_id, {}).get("kind") not in ("watch", "invalidation"):
        raise ValueError("Unknown follow-up condition")

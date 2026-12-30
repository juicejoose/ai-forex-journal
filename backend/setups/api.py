from datetime import datetime
from uuid import UUID
import assessment_inputs
import logging

from fastapi import APIRouter, HTTPException, Query, Response
from openai import APIError

from ai_config import openai_model
from overall_assessment import review_inputs
from database import get_connection
from events import economic_calendar
from events.releases import release_context
from market.review_context import market_context
from market.chart_context import build_context, setup_edit_context
from journals.grounding import InvalidJournalEvidence
from market.data import MarketDataError
from setups.models import SetupInput, SetupEvaluateInput, SetupPreviewInput, SetupEditInput
from setups.evidence import build_setup_snapshot, capture_preview, revise_snapshot
from setups.zone_review import assessment_zones
from setups.outcomes import setup_outcome
from setups import storage as db
from setups import ai, scores

logger = logging.getLogger(__name__)


def _calendar_at_cutoff(snapshot):
    # A saved null means no coverage at capture. Never fill that gap on a later read.
    if "economic_calendar" in snapshot:
        return snapshot["economic_calendar"]
    try:
        with get_connection() as con:
            calendar = economic_calendar.read_calendar(con, datetime.fromisoformat(snapshot["cutoff_at"]))
    except Exception as exc:
        logger.warning("Setup calendar unavailable: %s", type(exc).__name__)
        return None
    if not calendar["upcoming"] and not calendar["recent"] and not any(
        s["scope"] == "schedule" and s["in_window"] and s["status"] != "unavailable"
        for s in calendar["sources"]
    ):
        return None
    return calendar


def _capture_market(entry):
    if entry.mode == "live":
        # Refresh before the quote and cutoff. Historical requests only read the local archive.
        try:
            economic_calendar.refresh_calendar()
        except Exception as exc:
            logger.warning("Setup calendar refresh failed: %s", type(exc).__name__)
    snapshot = build_setup_snapshot(entry, include_full_score=True)
    snapshot["economic_calendar"] = _calendar_at_cutoff(snapshot)
    snapshot["official_releases"] = release_context(datetime.fromisoformat(snapshot["cutoff_at"]))
    return snapshot


def setup_router(get_client):
    router = APIRouter(tags=["Setup evaluator"])

    def read(identifier):
        try:
            record = db.fetch_snapshot(identifier)
        except db.SetupConflict as exc:
            raise HTTPException(409, str(exc)) from None
        if record is None:
            raise HTTPException(404, "Setup snapshot not found.")
        return record

    def finish(identifier, **values):
        try:
            return db.finish_evaluation(identifier, **values)
        except db.SetupNotFound as exc:
            raise HTTPException(404, str(exc)) from None

    @router.post("/setup-previews", status_code=201)
    def create_preview(entry: SetupPreviewInput):
        request = entry.model_dump(mode="json", exclude={"request_id"})
        try:
            existing = db.find_preview_request(entry.request_id, request)
            if existing:
                return existing
            snapshot = _capture_market(SetupInput(**entry.model_dump(), direction="long"))
            return db.store_preview(entry.request_id, request, snapshot)
        except db.SetupConflict as exc:
            raise HTTPException(409, str(exc)) from None
        except MarketDataError as exc:
            raise HTTPException(exc.status_code, str(exc)) from None
        except InvalidJournalEvidence:
            raise HTTPException(502, "The chart market evidence could not be validated.") from None

    def review(record, evaluations):
        snapshot = record["snapshot"]
        # Older records may have contemporaneous calendar observations from Trades.
        if "economic_calendar" not in snapshot:
            record = {**record, "archived_calendar": _calendar_at_cutoff(snapshot)}
        window = snapshot.get("full_setup_score") or snapshot["rule_evaluation"]
        return {**record, "evaluations": evaluations, "range_scores": scores.range_scores(window["candles"])}

    @router.get("/setup-snapshots/{snapshot_id}")
    def get_snapshot(snapshot_id: UUID):
        return review(read(snapshot_id), db.list_evaluations(snapshot_id))

    @router.get("/setup-snapshots/{snapshot_id}/full-score")
    def get_full_score(snapshot_id: UUID):
        """Read frozen results or reconstruct an older setup without changing it."""
        snapshot = read(snapshot_id)["snapshot"]
        if "full_setup_score" in snapshot:
            return snapshot["full_setup_score"]
        try:
            result, preceding = scores.calculate(snapshot)
            return {**result, "preceding": preceding, "range_scores": scores.range_scores(result["candles"]),
                    "reconstruction_key": scores.reconstruction_key(result)}
        except MarketDataError as exc:
            raise HTTPException(exc.status_code, str(exc)) from None

    @router.get("/setup-snapshots/{snapshot_id}/chart-context")
    def get_chart_context(snapshot_id: UUID, include_after: bool = False):
        snapshot = read(snapshot_id)["snapshot"]
        try:
            if not include_after:
                return setup_edit_context(snapshot)
            candles = snapshot["market_data"]["candles"]
            context = build_context(datetime.fromisoformat(candles[0]["open_time"]),
                                    datetime.fromisoformat(candles[-1]["close_time"]))
            return {**context, "setup_id": str(snapshot_id), "outcome": setup_outcome(snapshot, context)}
        except MarketDataError as exc:
            raise HTTPException(exc.status_code, str(exc)) from None

    @router.post("/setup-snapshots", status_code=201)
    def create_snapshot(entry: SetupInput):
        request = entry.model_dump(mode="json", exclude={"request_id"})
        if request.get("preview_id") is None:
            request.pop("preview_id", None)
        if request.get("trade_plan") is None:
            request.pop("trade_plan", None)
        # Preserve request identities from captures made before origin_at existed.
        for zone in request["zones"]:
            if zone.get("origin_at") is None:
                zone.pop("origin_at", None)
        try:
            existing = db.find_snapshot_request(entry.request_id, request)
            if existing:
                return get_snapshot(existing["id"])
            if entry.preview_id:
                snapshot = capture_preview(entry, db.fetch_preview(entry.preview_id))
            else:
                snapshot = _capture_market(entry)
            snapshot["catalog"] = ai.build_catalog(snapshot)
            return review(db.store_snapshot(entry.request_id, request, snapshot), [])
        except db.SetupConflict as exc:
            raise HTTPException(409, str(exc)) from None
        except MarketDataError as exc:
            raise HTTPException(exc.status_code, str(exc)) from None
        except InvalidJournalEvidence:
            raise HTTPException(502, "The setup market evidence could not be validated.") from None

    @router.post("/setup-snapshots/{snapshot_id}/revisions", status_code=201)
    def edit_snapshot(snapshot_id: UUID, edit: SetupEditInput):
        request = {"revises": str(snapshot_id), "inputs": edit.model_dump(mode="json", exclude={"request_id"})}
        try:
            saved = db.find_snapshot_request(edit.request_id, request)
            if not saved:
                original = read(snapshot_id)
                snapshot = revise_snapshot(original["snapshot"], edit)
                snapshot["catalog"] = ai.build_catalog(snapshot)
                saved = db.store_snapshot(edit.request_id, request, snapshot, revises=snapshot_id)
            return get_snapshot(saved["id"])
        except db.SetupConflict as exc:
            raise HTTPException(409, str(exc)) from None
        except db.SetupNotFound as exc:
            raise HTTPException(404, str(exc)) from None
        except MarketDataError as exc:
            raise HTTPException(exc.status_code, str(exc)) from None
        except InvalidJournalEvidence:
            raise HTTPException(409, "The saved market evidence could not be validated.") from None

    @router.get("/setup-snapshots")
    def list_snapshots(limit: int = Query(20, ge=1, le=100), offset: int = Query(0, ge=0),
                       include_zones: bool = False):
        try:
            return db.list_snapshots(limit, offset, include_zones=include_zones)
        except db.SetupConflict as exc:
            raise HTTPException(409, str(exc)) from None

    @router.delete("/setup-snapshots/{snapshot_id}", status_code=204)
    def delete_snapshot(snapshot_id: UUID, all_versions: bool = False):
        try:
            deleted = db.delete_snapshot(snapshot_id, all_versions=all_versions)
        except db.SetupConflict as exc:
            raise HTTPException(409, str(exc)) from None
        if not deleted:
            raise HTTPException(404, "Setup snapshot not found.")
        return Response(status_code=204)

    @router.get("/setup-snapshots/{snapshot_id}/evaluations/{evaluation_id}/inputs")
    def inputs(snapshot_id: UUID, evaluation_id: UUID):
        return assessment_inputs.read_inputs("setup", snapshot_id, evaluation_id)

    @router.post("/setup-snapshots/{snapshot_id}/evaluate")
    def evaluate(snapshot_id: UUID, entry: SetupEvaluateInput):
        record = read(snapshot_id)
        model = openai_model()
        try:
            retry, context = db.evaluation_preflight(snapshot_id, entry.request_id)
            if context is not None:
                start = entry.range_start or datetime.fromisoformat(context["latest"]["start"])
                if (context.get("reconstruction_key") != entry.reconstruction_key
                        or datetime.fromisoformat(context["custom"]["start"]) != start):
                    raise db.SetupConflict("This AI request ID belongs to a different score range.")
            elif not retry:
                context, rows = scores.assessment_inputs(record["snapshot"], entry.range_start, entry.reconstruction_key)
                snapshot = record["snapshot"]
                # Earlier captures can use only releases already archived at their original cutoff.
                news = snapshot.get("official_releases")
                if news is None:
                    news = release_context(datetime.fromisoformat(snapshot["cutoff_at"]))
                context["market_context"] = market_context(snapshot, news)
                zones = assessment_zones(record["snapshot"], context["custom"]["start"])
                if zones:
                    context["zone_reviews"] = zones
                context["facts"] = ai.score_facts(context)
                calendar = _calendar_at_cutoff(record["snapshot"])
                if calendar:
                    archived = "economic_calendar" not in record["snapshot"]
                    context["facts"].append(ai.calendar_fact(calendar, archived=archived))
                if entry.reconstruction_key:
                    context["reconstruction_key"] = entry.reconstruction_key
                context.update(review_inputs(ai.assessment_snapshot(snapshot, context), setup_rows=rows))
            attempt, created = db.begin_evaluation(snapshot_id, entry.request_id, model, ai.PROMPT_VERSION, context)
        except MarketDataError as exc:
            raise HTTPException(exc.status_code, str(exc)) from None
        except db.SetupConflict as exc:
            raise HTTPException(409, str(exc)) from None
        except db.SetupNotFound as exc:
            raise HTTPException(404, str(exc)) from None
        if not created:
            return attempt
        response = None
        try:
            evidence = ai.assessment_snapshot(record["snapshot"], attempt["score_context"])
            request = assessment_inputs.prepare_request("setup", attempt["id"], model, ai.INSTRUCTIONS,
                                                        ai.ai_input(evidence), ai.response_format(evidence))
            response = get_client().responses.create(**request)
            if response.status != "completed":
                raise InvalidJournalEvidence("The AI response was incomplete.")
            result = ai.parse_assessment(response.output_text, evidence)
        except APIError:
            return finish(attempt["id"], error="The AI request failed. Your snapshot is saved; retry when the connection or API access is available.")
        except InvalidJournalEvidence:
            return finish(attempt["id"], error="The AI response was refused, incomplete, or failed its evidence checks. Your snapshot is saved.")
        except Exception as exc:
            logger.error("Unexpected setup assessment failure: %s", type(exc).__name__)
            return finish(attempt["id"], error="The assessment could not be completed. Your snapshot is saved.")
        return finish(attempt["id"], result=result,
            provider_model=getattr(response, "model", model), response_id=getattr(response, "id", None))

    return router

"""Manual, authenticated AI reviews; never invoked by chart polling."""
import assessment_inputs
import logging
from uuid import UUID
from fastapi import APIRouter, HTTPException, Query
from openai import APIError
from ai_config import openai_model
from overall_assessment import review_inputs
from journals.grounding import InvalidJournalEvidence
from market.data import MarketDataError
from trades.calculations import TradeInputError
from trades import storage as trades
from trades.api import execute
from trades.coach.models import CoachRequest
from trades.coach.evidence import build_snapshot
from trades.coach.outcomes import coach_outcome
from trades.coach import storage as db
from trades.coach import ai

logger=logging.getLogger(__name__)


def coach_router(get_client):
    router=APIRouter(tags=['Trade coach'])

    @router.get('/trades/{identifier}/coach-reviews')
    def history(identifier:UUID,limit:int=Query(10,ge=1,le=30),offset:int=Query(0,ge=0)):
        return execute(db.listing,identifier,limit,offset)

    @router.get('/trades/{identifier}/coach-reviews/{review_id}')
    def read(identifier:UUID,review_id:UUID): return execute(db.fetch,identifier,review_id)

    @router.get('/trades/{identifier}/coach-reviews/{review_id}/inputs')
    def inputs(identifier: UUID, review_id: UUID):
        return assessment_inputs.read_inputs("trade", identifier, review_id)

    @router.get('/trades/{identifier}/coach-reviews/{review_id}/outcome')
    def outcome(identifier:UUID, review_id:UUID):
        return execute(coach_outcome, identifier, review_id)

    @router.post('/trades/{identifier}/coach-reviews')
    def review(identifier:UUID,entry:CoachRequest):
        model=openai_model()
        attempt,created=execute(db.reserve,identifier,entry,model,ai.PROMPT_VERSION)
        if not created:return attempt
        try:
            snapshot=build_snapshot(identifier,entry)
            snapshot['catalog']=ai.build_catalog(snapshot)
            snapshot.update(review_inputs(snapshot))
            db.freeze(attempt['id'],snapshot)
        except trades.TradeNotFound as exc:
            raise HTTPException(404,str(exc)) from None
        except (MarketDataError,TradeInputError,trades.TradeConflict) as exc:
            return execute(db.finish,attempt['id'],error=str(exc))
        except InvalidJournalEvidence:
            return execute(db.finish,attempt['id'],error='Market evidence could not be validated. Retry with fresh data.')
        except Exception as exc:
            logger.error('Coach capture failed: %s',type(exc).__name__)
            return execute(db.finish,attempt['id'],error='Coach evidence could not be captured. Start a new review to retry.')
        # No write transaction is held across either provider request.
        try:
            request = assessment_inputs.prepare_request("trade", attempt["id"], model, ai.INSTRUCTIONS,
                                                        ai.ai_input(snapshot), ai.response_format())
            response = get_client().responses.create(**request)
            if response.status!='completed':raise InvalidJournalEvidence('Incomplete coach response')
            result=ai.parse(response.output_text,snapshot)
        except APIError:
            return execute(db.finish,attempt['id'],error='The AI request failed. Its evidence is saved; start a new review to retry.')
        except InvalidJournalEvidence:
            return execute(db.finish,attempt['id'],error='The AI response was refused, incomplete or failed evidence checks. Its evidence is saved; start a new review to retry.')
        except Exception as exc:
            logger.error('Coach request failed: %s',type(exc).__name__)
            return execute(db.finish,attempt['id'],error='The coach request failed. Its evidence is saved.')
        return execute(db.finish,attempt['id'],result=result,provider_model=getattr(response,'model',model),response_id=getattr(response,'id',None))

    return router

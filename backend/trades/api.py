from typing import Literal
from uuid import UUID
from pydantic import AwareDatetime, BaseModel, ConfigDict
from trades.edits import save_edit
from trades.scores import calculate_scores
from fastapi import APIRouter, HTTPException, Query, Response
from trades import storage as db
from trades.models import TradeInput, TradeCloseInput, TradeReviewInput, TradeAnalysisInput, TradeEditInput
from trades.calculations import TradeInputError
from market.data import MarketDataError
from trades.timeline import entry_chart, fetch_timeline
from journals.grounding import InvalidJournalEvidence

router=APIRouter(tags=['Trade log'])


def execute(action,*args,**kwargs):
    try: return action(*args,**kwargs)
    except db.TradeNotFound as exc: raise HTTPException(404,str(exc)) from None
    except db.TradeConflict as exc: raise HTTPException(409,str(exc)) from None
    except TradeInputError as exc: raise HTTPException(422,str(exc)) from None
    except MarketDataError as exc: raise HTTPException(exc.status_code,str(exc)) from None
    except InvalidJournalEvidence: raise HTTPException(502,'The entry-time market evidence could not be validated.') from None


@router.get('/trade-entry-chart')
def entry_chart_preview(at: AwareDatetime | None = None):
    return execute(entry_chart, at)


@router.get('/trade-zone-sources')
def zone_sources(cutoff_at: AwareDatetime, limit: int = Query(25, ge=1, le=100), offset: int = Query(0, ge=0)):
    return execute(db.list_zone_sources, cutoff_at, limit, offset)


@router.post('/trades',status_code=201)
def create(entry:TradeInput): return execute(db.create_trade,entry)


@router.get('/trades')
def listing(status:Literal['all','open','closed']='all',limit:int=Query(20,ge=1,le=100),offset:int=Query(0,ge=0)):
    return execute(db.list_trades,status,limit,offset)


@router.get('/trades/{identifier}')
def read(identifier:UUID): return execute(db.fetch_trade,identifier)


@router.post('/trades/{identifier}/edits')
def edit(identifier:UUID, entry:TradeEditInput):
    return execute(save_edit,identifier,entry)


@router.post('/trades/{identifier}/close')
def close(identifier:UUID,entry:TradeCloseInput): return execute(db.close_trade,identifier,entry)


@router.post('/trades/{identifier}/reviews')
def review(identifier:UUID,entry:TradeReviewInput): return execute(db.review_trade,identifier,entry)


@router.post('/trades/{identifier}/strategy-analysis')
def analysis(identifier:UUID,entry:TradeAnalysisInput): return execute(db.analyze_trade,identifier,entry)


@router.get('/trades/{identifier}/timeline')
def timeline(identifier:UUID): return execute(fetch_timeline,identifier)


@router.delete('/trades/{identifier}',status_code=204)
def delete(identifier:UUID):
    execute(db.delete_trade,identifier)
    return Response(status_code=204)


class TradeScoresInput(BaseModel):
    model_config = ConfigDict(extra='forbid')


@router.post('/trades/{identifier}/scores')
def scores(identifier: UUID, entry: TradeScoresInput):
    return execute(calculate_scores,identifier)

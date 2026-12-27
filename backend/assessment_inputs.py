"""Private, per-attempt record of the arguments supplied to the Responses API."""
import hashlib
import json
import zlib

from fastapi import HTTPException
from fastapi.responses import JSONResponse

import database as db


# Static table names only. Each archive belongs to exactly one review, so the
# existing explicit deletion of a setup or trade also removes its private inputs.
_PARENTS = {
    "setup": ("setup_evaluations", "snapshot_id"),
    "trade": ("trade_coach_reviews", "trade_id"),
}


def migrate(connection, kind):
    parent, _ = _PARENTS[kind]
    table = f"{kind}_assessment_inputs"
    connection.execute(f"""CREATE TABLE {table} (
        review_id TEXT PRIMARY KEY NOT NULL REFERENCES {parent}(id) ON DELETE CASCADE,
        payload BLOB NOT NULL, digest TEXT NOT NULL)""")
    connection.execute(f"""CREATE TRIGGER {table}_fixed BEFORE UPDATE ON {table}
        BEGIN SELECT RAISE(ABORT, 'Assessment inputs are immutable'); END""")
    connection.execute(f"""CREATE TRIGGER {table}_keep BEFORE DELETE ON {table}
        WHEN EXISTS (SELECT 1 FROM {parent} WHERE id = OLD.review_id)
        BEGIN SELECT RAISE(ABORT, 'Delete the parent review instead'); END""")


def prepare_request(kind, review_id, model, instructions, evidence, response_format):
    # Only these application-level arguments are recorded. No client,
    # authentication headers, environment variables or transport metadata.
    request = {
        "model": model, "instructions": instructions,
        "input": json.dumps(evidence, allow_nan=False, separators=(",", ":")),
        "text": {"format": response_format}, "reasoning": {"effort": "medium"},
        "max_output_tokens": 6000, "service_tier": "default", "store": False,
    }
    raw = json.dumps(request, allow_nan=False, separators=(",", ":")).encode()
    packed = zlib.compress(raw)
    parent, _ = _PARENTS[kind]
    with db.get_connection(write=True) as con:
        saved = con.execute(f"""INSERT INTO {kind}_assessment_inputs (review_id, payload, digest)
            SELECT id, ?, ? FROM {parent} WHERE id=? AND status='pending'""",
            (packed, hashlib.sha256(raw).hexdigest(), str(review_id)))
        if saved.rowcount != 1:
            raise ValueError("Assessment is no longer pending")
    return request


def read_inputs(kind, parent_id, review_id):
    parent, owner = _PARENTS[kind]
    with db.get_connection() as con:
        row = con.execute(f"""SELECT a.payload, a.digest FROM {parent} r
            LEFT JOIN {kind}_assessment_inputs a ON a.review_id = r.id
            WHERE r.{owner}=? AND r.id=?""", (str(parent_id), str(review_id))).fetchone()
    headers = {"Cache-Control": "no-store"}
    if row is None:
        raise HTTPException(404, "Assessment not found.", headers=headers)
    # Earlier attempts have no archive. Today's instructions cannot stand in
    # for the instructions in effect when the review was made.
    request = None
    if row["payload"] is not None:
        try:
            raw = zlib.decompress(row["payload"])
            if hashlib.sha256(raw).hexdigest() != row["digest"]:
                raise ValueError("Invalid assessment archive")
            request = json.loads(raw)
        except (ValueError, TypeError, zlib.error):
            raise HTTPException(409, "Saved assessment inputs could not be verified.", headers=headers) from None
    return JSONResponse({"request": request}, headers=headers)

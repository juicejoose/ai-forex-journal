"""Durable setup evidence and independent, idempotent AI attempts in SQLite."""
from datetime import datetime, timedelta, timezone
from contextlib import closing
import hashlib
import json
import sqlite3
from uuid import uuid4

import database as db
import assessment_inputs


class SetupConflict(ValueError):
    pass


class SetupNotFound(ValueError):
    pass


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False)


def init_setup_db():
    # SQLite's backup API gives a consistent copy before the first additive migration.
    with db.get_connection() as connection:
        exists = connection.execute("SELECT 1 FROM sqlite_master WHERE name='setup_schema_migrations'").fetchone()
    if not exists:
        backup = db.DB_PATH.with_name(f"{db.DB_PATH.stem}.before-setup-v1-{uuid4().hex[:8]}.db")
        with closing(sqlite3.connect(db.DB_PATH)) as source, closing(sqlite3.connect(backup)) as destination:
            source.backup(destination)
    with db.get_connection(write=True) as connection:
        connection.execute("CREATE TABLE IF NOT EXISTS setup_schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)")
        if not connection.execute("SELECT 1 FROM setup_schema_migrations WHERE version=1").fetchone():
            connection.execute("""CREATE TABLE setup_snapshots (
                id TEXT PRIMARY KEY, request_id TEXT NOT NULL UNIQUE, request_json TEXT NOT NULL,
                snapshot_json TEXT NOT NULL, snapshot_hash TEXT NOT NULL, created_at TEXT NOT NULL)""")
            connection.execute("""CREATE TABLE setup_evaluations (
                id TEXT PRIMARY KEY, snapshot_id TEXT NOT NULL REFERENCES setup_snapshots(id) ON DELETE RESTRICT,
                request_id TEXT NOT NULL UNIQUE, status TEXT NOT NULL CHECK(status IN ('pending','completed','failed')),
                created_at TEXT NOT NULL, completed_at TEXT, requested_model TEXT NOT NULL,
                provider_model TEXT, provider_response_id TEXT, prompt_version TEXT NOT NULL,
                schema_version INTEGER NOT NULL, result_json TEXT, error_message TEXT)""")
            connection.execute("CREATE INDEX setup_created ON setup_snapshots(created_at DESC, id DESC)")
            connection.execute("CREATE INDEX setup_evaluation_history ON setup_evaluations(snapshot_id, created_at DESC)")
            connection.execute("CREATE UNIQUE INDEX setup_pending ON setup_evaluations(snapshot_id) WHERE status='pending'")
            for action in ("UPDATE", "DELETE"):
                connection.execute(f"""CREATE TRIGGER setup_snapshot_no_{action.lower()} BEFORE {action} ON setup_snapshots
                    BEGIN SELECT RAISE(ABORT, 'Setup snapshots are immutable'); END""")
            connection.execute("""CREATE TRIGGER setup_evaluation_final BEFORE UPDATE ON setup_evaluations
                WHEN OLD.status != 'pending' BEGIN SELECT RAISE(ABORT, 'Final evaluations are immutable'); END""")
            connection.execute("""CREATE TRIGGER setup_evaluation_no_delete BEFORE DELETE ON setup_evaluations
                BEGIN SELECT RAISE(ABORT, 'Evaluation records are immutable'); END""")
            connection.execute("INSERT INTO setup_schema_migrations VALUES (1, ?)", (datetime.now(timezone.utc).isoformat(),))
        if not connection.execute("SELECT 1 FROM setup_schema_migrations WHERE version=2").fetchone():
            connection.execute("""CREATE TABLE setup_previews (
                id TEXT PRIMARY KEY, request_id TEXT NOT NULL UNIQUE, request_json TEXT NOT NULL,
                snapshot_json TEXT NOT NULL, snapshot_hash TEXT NOT NULL,
                created_at TEXT NOT NULL, expires_at TEXT NOT NULL)""")
            connection.execute("""CREATE TRIGGER setup_preview_no_update BEFORE UPDATE ON setup_previews
                BEGIN SELECT RAISE(ABORT, 'Preview evidence is fixed'); END""")
            connection.execute("INSERT INTO setup_schema_migrations VALUES (2, ?)", (datetime.now(timezone.utc).isoformat(),))

        if not connection.execute("SELECT 1 FROM setup_schema_migrations WHERE version=3").fetchone():
            # Retain only identifiers so a delayed capture retry cannot recreate deleted evidence.
            connection.execute("""CREATE TABLE setup_deletions (
                snapshot_id TEXT PRIMARY KEY, request_id TEXT NOT NULL UNIQUE, deleted_at TEXT NOT NULL)""")
            connection.execute("DROP TRIGGER setup_snapshot_no_delete")
            connection.execute("""CREATE TRIGGER setup_snapshot_no_delete BEFORE DELETE ON setup_snapshots
                WHEN NOT EXISTS (SELECT 1 FROM setup_deletions WHERE snapshot_id=OLD.id AND request_id=OLD.request_id)
                BEGIN SELECT RAISE(ABORT, 'Use explicit setup deletion'); END""")
            connection.execute("DROP TRIGGER setup_evaluation_no_delete")
            connection.execute("""CREATE TRIGGER setup_evaluation_no_delete BEFORE DELETE ON setup_evaluations
                WHEN NOT EXISTS (SELECT 1 FROM setup_deletions WHERE snapshot_id=OLD.snapshot_id)
                BEGIN SELECT RAISE(ABORT, 'Use explicit setup deletion'); END""")
            connection.execute("""CREATE TRIGGER setup_snapshot_no_recreate BEFORE INSERT ON setup_snapshots
                WHEN EXISTS (SELECT 1 FROM setup_deletions WHERE snapshot_id=NEW.id OR request_id=NEW.request_id)
                BEGIN SELECT RAISE(ABORT, 'Deleted setup request cannot be reused'); END""")
            for action in ("UPDATE", "DELETE"):
                connection.execute(f"""CREATE TRIGGER setup_deletion_no_{action.lower()} BEFORE {action} ON setup_deletions
                    BEGIN SELECT RAISE(ABORT, 'Deletion identifiers are fixed'); END""")
            connection.execute("INSERT INTO setup_schema_migrations VALUES (3, ?)", (datetime.now(timezone.utc).isoformat(),))

        if not connection.execute("SELECT 1 FROM setup_schema_migrations WHERE version=4").fetchone():
            # An unedited setup needs no version rows. Add its original at the first edit.
            connection.execute("""CREATE TABLE setup_versions (
                snapshot_id TEXT PRIMARY KEY REFERENCES setup_snapshots(id) ON DELETE CASCADE,
                root_id TEXT NOT NULL, version INTEGER NOT NULL CHECK(version > 0),
                UNIQUE(root_id, version))""")
            connection.execute("INSERT INTO setup_schema_migrations VALUES (4, ?)", (datetime.now(timezone.utc).isoformat(),))

        if not connection.execute("SELECT 1 FROM setup_schema_migrations WHERE version=5").fetchone():
            # Older assessments have no recorded selection. Never infer it from today's UI.
            connection.execute("ALTER TABLE setup_evaluations ADD COLUMN score_context_json TEXT")
            connection.execute("""CREATE TRIGGER setup_evaluation_scores_fixed
                BEFORE UPDATE OF score_context_json ON setup_evaluations
                BEGIN SELECT RAISE(ABORT, 'Assessment score evidence is immutable'); END""")
            connection.execute("INSERT INTO setup_schema_migrations VALUES (5, ?)", (datetime.now(timezone.utc).isoformat(),))

        if not connection.execute("SELECT 1 FROM setup_schema_migrations WHERE version=6").fetchone():
            assessment_inputs.migrate(connection, "setup")
            connection.execute("INSERT INTO setup_schema_migrations VALUES (6, ?)", (datetime.now(timezone.utc).isoformat(),))


def _versions(connection, identifier):
    rows = connection.execute("""SELECT s.id, s.created_at, v.version
        FROM setup_versions v JOIN setup_snapshots s ON s.id=v.snapshot_id
        WHERE v.root_id=(SELECT root_id FROM setup_versions WHERE snapshot_id=?)
        ORDER BY v.version DESC""", (str(identifier),))
    return [dict(row) for row in rows]


def _require_current(versions, identifier):
    if versions and versions[0]["id"] != str(identifier):
        raise SetupConflict("A newer version of this setup exists. Refresh setup history and open the latest version.")


def _reject_deleted_request(connection, request_id):
    if connection.execute("SELECT 1 FROM setup_deletions WHERE request_id=?", (str(request_id),)).fetchone():
        raise SetupConflict("This setup was deleted. Capture a new setup with a new request ID.")


def delete_snapshot(identifier, *, all_versions=False):
    """Remove evidence and all assessments atomically; preserve only retry identifiers."""
    identifier = str(identifier)
    now = datetime.now(timezone.utc)
    with db.get_connection(write=True) as connection:
        row = connection.execute("SELECT id,request_id FROM setup_snapshots WHERE id=?", (identifier,)).fetchone()
        if row is None:
            return bool(connection.execute("SELECT 1 FROM setup_deletions WHERE snapshot_id=?", (identifier,)).fetchone())
        versions = _versions(connection, identifier)
        _require_current(versions, identifier)
        if versions and not all_versions:
            raise SetupConflict("Confirm deletion of all versions of this setup.")
        identifiers = [v["id"] for v in versions] or [identifier]
        for current in identifiers:
            if connection.execute("""SELECT 1 FROM setup_evaluations
                    WHERE snapshot_id=? AND status='pending' AND created_at>=?""",
                    (current, (now-timedelta(minutes=5)).isoformat())).fetchone():
                raise SetupConflict("An AI assessment is still running. Wait for it to finish, then try deleting again. Interrupted requests can be deleted after five minutes.")
        for current in identifiers:
            connection.execute("""INSERT INTO setup_deletions
                SELECT id, request_id, ? FROM setup_snapshots WHERE id=?""", (now.isoformat(), current))
            connection.execute("DELETE FROM setup_evaluations WHERE snapshot_id=?", (current,))
            connection.execute("DELETE FROM setup_snapshots WHERE id=?", (current,))
        return True


def _snapshot(row):
    if row is None:
        return None
    raw = row["snapshot_json"]
    if hashlib.sha256(raw.encode()).hexdigest() != row["snapshot_hash"]:
        raise SetupConflict("Stored evidence failed its integrity check.")
    return {"id": row["id"], "created_at": row["created_at"], "snapshot_hash": row["snapshot_hash"],
            "snapshot": json.loads(raw)}


def find_snapshot_request(request_id, request):
    with db.get_connection() as connection:
        _reject_deleted_request(connection, request_id)
        row = connection.execute("SELECT * FROM setup_snapshots WHERE request_id=?", (str(request_id),)).fetchone()
    if row and row["request_json"] != canonical(request):
        raise SetupConflict("This request ID already belongs to different setup inputs.")
    return _snapshot(row)


def store_snapshot(request_id, request, snapshot, *, revises=None):
    raw = canonical(snapshot)
    with db.get_connection(write=True) as connection:
        _reject_deleted_request(connection, request_id)
        row = connection.execute("SELECT * FROM setup_snapshots WHERE request_id=?", (str(request_id),)).fetchone()
        if row:
            if row["request_json"] != canonical(request):
                raise SetupConflict("This request ID already belongs to different setup inputs.")
            return _snapshot(row)
        if revises is not None:
            # Recheck under the write lock after request replay and before inserting.
            parent = str(revises)
            if not connection.execute("SELECT 1 FROM setup_snapshots WHERE id=?", (parent,)).fetchone():
                raise SetupNotFound("This setup was deleted before your changes could be saved.")
            versions = _versions(connection, parent)
            _require_current(versions, parent)
            if not versions:
                connection.execute("INSERT INTO setup_versions VALUES (?,?,1)", (parent, parent))
            root = versions[-1]["id"] if versions else parent
            version = versions[0]["version"] + 1 if versions else 2
        identifier = str(uuid4())
        connection.execute("INSERT INTO setup_snapshots VALUES (?,?,?,?,?,?)", (identifier, str(request_id),
            canonical(request), raw, hashlib.sha256(raw.encode()).hexdigest(), datetime.now(timezone.utc).isoformat()))
        if revises is not None:
            connection.execute("INSERT INTO setup_versions VALUES (?,?,?)", (identifier, root, version))
        return _snapshot(connection.execute("SELECT * FROM setup_snapshots WHERE id=?", (identifier,)).fetchone())


def fetch_snapshot(identifier):
    with db.get_connection() as connection:
        result = _snapshot(connection.execute("SELECT * FROM setup_snapshots WHERE id=?", (str(identifier),)).fetchone())
        if result:
            versions = _versions(connection, identifier)
            if versions:
                result["versions"] = versions
        return result


def _zone_inputs(snapshot):
    """Project only user inputs, including for older snapshots with enriched zones."""
    fields = ("label", "kind", "lower", "upper", "timeframe", "origin_at", "observed_at", "critical")
    zones = snapshot["entry"].get("zones", snapshot.get("zones", []))
    return [{key: zone[key] for key in fields if key in zone} for zone in zones]


def list_snapshots(limit=20, offset=0, *, include_zones=False):
    with db.get_connection() as connection:
        current = """FROM setup_snapshots s LEFT JOIN setup_versions v ON s.id=v.snapshot_id
            WHERE v.snapshot_id IS NULL OR NOT EXISTS (SELECT 1 FROM setup_versions newer
                WHERE newer.root_id=v.root_id AND newer.version>v.version)"""
        rows = connection.execute("SELECT s.*, v.version " + current +
            " ORDER BY s.created_at DESC,s.id DESC LIMIT ? OFFSET ?", (limit, offset)).fetchall()
        count = connection.execute("SELECT COUNT(*) " + current).fetchone()[0]
    items = []
    for row in rows:
        stored = _snapshot(row)
        snap = stored.pop("snapshot")
        if include_zones:
            stored["zones"] = _zone_inputs(snap)
        items.append({**stored, "version": row["version"] or 1, "title": snap["entry"]["title"], "direction": snap["entry"]["direction"],
                      "mode": snap["mode"], "cutoff_at": snap["cutoff_at"]})
    return {"items": items, "total": count, "limit": limit, "offset": offset}


def _evaluation(row):
    if row is None:
        return None
    result = dict(row)
    context = result.pop("score_context_json")
    result["score_context"] = json.loads(context) if context else None
    raw = result.pop("result_json")
    result["result"] = json.loads(raw) if raw else None
    return result


def list_evaluations(snapshot_id):
    with db.get_connection() as connection:
        rows = connection.execute("SELECT * FROM setup_evaluations WHERE snapshot_id=? ORDER BY created_at DESC,id DESC", (str(snapshot_id),)).fetchall()
    return [_evaluation(row) for row in rows]


def evaluation_preflight(snapshot_id, request_id):
    """Reject stale versions before reconstruction. Legacy retries may have no score context."""
    with db.get_connection() as connection:
        row = connection.execute("""SELECT score_context_json FROM setup_evaluations
            WHERE snapshot_id=? AND request_id=?""", (str(snapshot_id), str(request_id))).fetchone()
        if row is None:
            _require_current(_versions(connection, snapshot_id), snapshot_id)
            return False, None
        return True, json.loads(row[0]) if row[0] else None


def begin_evaluation(snapshot_id, request_id, model, prompt_version, score_context=None):
    context = canonical(score_context) if score_context else None
    now = datetime.now(timezone.utc)
    with db.get_connection(write=True) as connection:
        # Serialize against deletion before reserving an AI attempt.
        if not connection.execute("SELECT 1 FROM setup_snapshots WHERE id=?", (str(snapshot_id),)).fetchone():
            raise SetupNotFound("Setup snapshot not found.")
        # Expire before looking up an idempotency key so retrying a lost response
        # also recovers a request whose process stopped before finalization.
        connection.execute("""UPDATE setup_evaluations SET status='failed',completed_at=?,error_message=?
            WHERE snapshot_id=? AND status='pending' AND created_at<?""", (now.isoformat(),
            "The previous request was interrupted. Its evidence is still saved.", str(snapshot_id), (now-timedelta(minutes=5)).isoformat()))
        row = connection.execute("SELECT * FROM setup_evaluations WHERE request_id=?", (str(request_id),)).fetchone()
        if row:
            if row["snapshot_id"] != str(snapshot_id):
                raise SetupConflict("This AI request ID belongs to a different snapshot.")
            if row["score_context_json"] is not None and row["score_context_json"] != context:
                raise SetupConflict("This AI request ID belongs to different score evidence. Start another assessment.")
            return _evaluation(row), False
        # A revision may have been saved during score preparation. Check under the
        # same write lock as the reservation, after allowing existing requests to replay.
        _require_current(_versions(connection, snapshot_id), snapshot_id)
        if connection.execute("SELECT 1 FROM setup_evaluations WHERE snapshot_id=? AND status='pending'", (str(snapshot_id),)).fetchone():
            raise SetupConflict("An assessment for this snapshot is already running. Reopen it shortly.")
        identifier = str(uuid4())
        connection.execute("""INSERT INTO setup_evaluations
            (id,snapshot_id,request_id,status,created_at,requested_model,prompt_version,schema_version,score_context_json)
            VALUES (?,?,?,'pending',?,?,?,?,?)""", (identifier, str(snapshot_id), str(request_id), now.isoformat(),
            model, prompt_version, 2 if context else 1, context))
        return _evaluation(connection.execute("SELECT * FROM setup_evaluations WHERE id=?", (identifier,)).fetchone()), True


def finish_evaluation(identifier, *, result=None, error=None, provider_model=None, response_id=None):
    with db.get_connection(write=True) as connection:
        connection.execute("""UPDATE setup_evaluations SET status=?,completed_at=?,result_json=?,error_message=?,
            provider_model=?,provider_response_id=? WHERE id=? AND status='pending'""", (
            "failed" if error else "completed",datetime.now(timezone.utc).isoformat(),canonical(result) if result else None,
            error,provider_model,response_id,str(identifier)))
        row = connection.execute("SELECT * FROM setup_evaluations WHERE id=?", (str(identifier),)).fetchone()
        if row is None:
            raise SetupNotFound("The setup or assessment is no longer available.")
        return _evaluation(row)


def _preview(row):
    if row is None or row["expires_at"] <= datetime.now(timezone.utc).isoformat():
        raise SetupConflict("This chart preview is no longer available. Reload the chart; your draft zones can be kept.")
    return {**_snapshot(row), "expires_at": row["expires_at"], "selection": json.loads(row["request_json"])}


def find_preview_request(request_id, request):
    with db.get_connection() as connection:
        row = connection.execute("SELECT * FROM setup_previews WHERE request_id=?", (str(request_id),)).fetchone()
    if row is None:
        return None
    if row["request_json"] != canonical(request):
        raise SetupConflict("This preview request ID belongs to different time settings.")
    return _preview(row)


def store_preview(request_id, request, snapshot):
    now = datetime.now(timezone.utc)
    raw = canonical(snapshot)
    with db.get_connection(write=True) as connection:
        row = connection.execute("SELECT * FROM setup_previews WHERE request_id=?", (str(request_id),)).fetchone()
        if row:
            if row["request_json"] != canonical(request):
                raise SetupConflict("This preview request ID belongs to different time settings.")
            return _preview(row)
        # Temporary market evidence only; captured setups never depend on this table.
        connection.execute("DELETE FROM setup_previews WHERE expires_at<=?", (now.isoformat(),))
        connection.execute("DELETE FROM setup_previews WHERE id IN (SELECT id FROM setup_previews ORDER BY created_at DESC,id DESC LIMIT -1 OFFSET 49)")
        identifier = str(uuid4())
        connection.execute("INSERT INTO setup_previews VALUES (?,?,?,?,?,?,?)", (identifier, str(request_id),
            canonical(request), raw, hashlib.sha256(raw.encode()).hexdigest(), now.isoformat(),
            (now+timedelta(hours=24)).isoformat()))
        return _preview(connection.execute("SELECT * FROM setup_previews WHERE id=?", (identifier,)).fetchone())


def fetch_preview(identifier):
    with db.get_connection() as connection:
        return _preview(connection.execute("SELECT * FROM setup_previews WHERE id=?", (str(identifier),)).fetchone())

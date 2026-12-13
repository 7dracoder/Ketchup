"""Durable storage shared by Vercel instances. Local development stays file-backed."""
import os
from contextlib import contextmanager
from contextvars import ContextVar

enabled = os.getenv("KETCHUP_POSTGRES") == "1"
_current = ContextVar("transaction", default=None)

if enabled:
    from psycopg.rows import dict_row
    from psycopg.types.json import Jsonb
    from psycopg_pool import ConnectionPool

    pool = ConnectionPool(os.environ["DATABASE_URL"], min_size=0, max_size=6,
                          kwargs={"row_factory": dict_row, "prepare_threshold": None},
                          timeout=10, check=ConnectionPool.check_connection)
    with pool.connection() as db:
        db.execute("CREATE TABLE IF NOT EXISTS ketchup_docs (kind text, id text, value jsonb, PRIMARY KEY(kind,id))")


@contextmanager
def transaction(key):
    """Serialize read-modify-write operations for one player, even across workers."""
    if not enabled:
        yield
        return
    with pool.connection() as db:
        db.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))", (key,))
        token = _current.set(db)
        try:
            yield
        finally:
            _current.reset(token)


def read(kind, key):
    def query(db):
        row = db.execute("SELECT value FROM ketchup_docs WHERE kind=%s AND id=%s", (kind, key)).fetchone()
        return row["value"] if row else None
    if _current.get() is not None:
        return query(_current.get())
    with pool.connection() as db:
        return query(db)


def write(kind, key, value):
    _current.get().execute("""INSERT INTO ketchup_docs VALUES (%s,%s,%s)
        ON CONFLICT (kind,id) DO UPDATE SET value=excluded.value""", (kind, key, Jsonb(value)))


def move_guest(guest, player):
    with transaction(player):
        db = _current.get()
        for kind in ("progress", "profiles", "pro"):
            if read(kind, player) is None:
                db.execute("UPDATE ketchup_docs SET id=%s WHERE id=%s AND kind=%s", (player, guest, kind))


def save_login(state, pending, cutoff):
    with transaction(state):
        _current.get().execute("DELETE FROM ketchup_docs WHERE kind='login' AND (value->>'at')::float < %s", (cutoff,))
        write("login", state, pending)


def take_login(state):
    with pool.connection() as db:
        row = db.execute("DELETE FROM ketchup_docs WHERE kind='login' AND id=%s RETURNING value", (state,)).fetchone()
        return row["value"] if row else None


def find(kind, field, value):
    """Every document of one kind whose top-level `field` equals `value`."""
    with pool.connection() as db:
        rows = db.execute("SELECT value FROM ketchup_docs WHERE kind=%s AND value->>%s=%s", (kind, field, value)).fetchall()
        return [row["value"] for row in rows]


def delete(kind, key):
    with pool.connection() as db:
        db.execute("DELETE FROM ketchup_docs WHERE kind=%s AND id=%s", (kind, key))

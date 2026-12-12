"""Player handles have no relationship to sponsor emails or OAuth identities."""
import hashlib
import secrets

from pydantic import BaseModel, ConfigDict, Field

from .sponsors import Problem


class PlayerForm(BaseModel):
    model_config = ConfigDict(extra="forbid")
    username: str = Field(pattern=r"^[a-zA-Z0-9_-]{3,30}$")
    password: str = Field(min_length=10, max_length=128)


def authenticate(database, form: PlayerForm, register: bool):
    handle = form.username.lower()
    with database() as db:
        row = db.execute("SELECT * FROM players WHERE handle=?", (handle,)).fetchone()
    salt = secrets.token_bytes(16) if register or not row else row["salt"]
    hashed = hashlib.scrypt(form.password.encode(), salt=salt, n=2**15, r=8, p=1, maxmem=64 << 20)
    if register:
        player = "player_" + secrets.token_hex(16)
        with database() as db:
            if not db.execute("INSERT INTO players VALUES(?,?,?,?,?) ON CONFLICT(handle) DO NOTHING",
                              (handle, player, form.username, salt, hashed)).rowcount:
                raise Problem(409, "That player name is taken.")
        return {"id": player, "name": form.username, "picture": ""}
    if not row or not secrets.compare_digest(hashed, row["password"]):
        raise Problem(401, "Incorrect player name or password.")
    return {"id": row["player"], "name": row["name"], "picture": ""}

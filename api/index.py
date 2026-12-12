"""Vercel ASGI entrypoint. Keep the arcade static and mount the game server at /api."""
import os
import sys
from pathlib import Path

from fastapi import FastAPI

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "agents"))
app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)

if os.getenv("DATABASE_URL") and os.getenv("SESSION_SECRET"):
    os.environ["KETCHUP_POSTGRES"] = "1"
    os.environ["NPC_GUEST_PROGRESS"] = "1"
    os.environ.setdefault("APP_ORIGINS", "https://ketchup-navy.vercel.app,https://ketchup-arcade.netlify.app")
    os.environ.setdefault("WHOP_ENVIRONMENT", "sandbox")
    # Tennis's speed is its fairness dial. Named here so the free plan's code-only check can move it without a design.
    os.environ.setdefault("NPC_FAIRNESS_DIALS", "opponent_speed:up")
    for provider in ("google", "whop"):
        os.environ.setdefault(f"{provider.upper()}_REDIRECT_URI",
                              f"https://ketchup-navy.vercel.app/api/auth/{provider}/callback")

    from server.app import create_app

    app.mount("/api", create_app(data_dir="/tmp/ketchup", adapt=bool(os.getenv("ANTHROPIC_API_KEY"))))
else:
    from fastapi.responses import JSONResponse

    @app.api_route("/{path:path}", methods=["GET", "POST", "PUT", "DELETE"])
    def unavailable(path: str):
        return JSONResponse({"error": "Account storage is not configured for this deployment."}, status_code=503)

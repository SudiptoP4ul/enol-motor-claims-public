"""FastAPI entry point.

Run locally:  uvicorn app.main:app --reload
API docs:     http://localhost:8000/docs
"""

import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api import account, customer, handler, jarvis, vehicles
from app.config import get_settings
from app.services.live import hub


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Lets background work (running in threads) push live updates to handlers.
    hub.attach_loop(asyncio.get_running_loop())
    yield


def full_address(value: str) -> str:
    """The website's address. On Render it arrives as a short service name, e.g. "enol-web"."""
    if value.startswith("http"):
        return value
    return f"https://{value if '.' in value else value + '.onrender.com'}"


app = FastAPI(title="ENOL – Motor Claims API", version="0.1.0", lifespan=lifespan)

# Only our own frontend may call this API from a browser.
app.add_middleware(
    CORSMiddleware,
    allow_origins=[full_address(o.strip()) for o in get_settings().frontend_origin.split(",") if o.strip()],
    allow_methods=["GET", "POST", "PUT", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)

app.include_router(account.router)
app.include_router(customer.router)
app.include_router(handler.router)
app.include_router(jarvis.router)
app.include_router(vehicles.router)


@app.get("/api/health", tags=["health"])
def health() -> dict[str, str]:
    """Used by Render to check the service is up."""
    return {"status": "ok"}

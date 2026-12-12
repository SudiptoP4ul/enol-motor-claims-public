"""Vehicle extras: an interactive 3D model for a make and model."""

from fastapi import APIRouter, Depends, Query
from fastapi.concurrency import run_in_threadpool

from app.auth import get_current_profile
from app.models import Profile
from app.schemas import Vehicle3DOut
from app.services.car_models import find_vehicle_model

router = APIRouter(prefix="/api", tags=["vehicles"])


@router.get("/vehicle-3d", response_model=Vehicle3DOut | None)
async def vehicle_3d_model(
    make: str = Query(min_length=1, max_length=50),
    model: str = Query(min_length=1, max_length=50),
    year: int | None = Query(default=None, ge=1950, le=2100),
    _user: Profile = Depends(get_current_profile),
):
    """Best matching Sketchfab model for this car, or null if none is suitable."""
    # The lookup makes a network call, so run it off the main event loop.
    return await run_in_threadpool(find_vehicle_model, make, model, year)

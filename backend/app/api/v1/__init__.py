from fastapi import APIRouter

from backend.app.api.v1 import admin, analytics, auth, corridors, imports, maintenance, reviews, vision

api_router = APIRouter(prefix="/api/v1")
api_router.include_router(auth.router)
api_router.include_router(corridors.router)
api_router.include_router(imports.router)
api_router.include_router(reviews.router)
api_router.include_router(maintenance.router)
api_router.include_router(analytics.router)
api_router.include_router(admin.router)
api_router.include_router(vision.router)

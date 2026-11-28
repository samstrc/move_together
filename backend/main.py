"""Move Together API (FastAPI).

Run it from this folder with:
    uvicorn main:app --reload

Then open http://localhost:8000/docs to see and test every endpoint.
The database must be running first (`docker compose up -d` from the repo root).
"""

import os
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from psycopg import Connection
from psycopg.errors import ForeignKeyViolation
from psycopg.rows import DictRow

from auth_routes import router as auth_router
from budget_routes import router as budget_router
import dolly_shopping
from db import get_db, pool
from dolly_routes import router as dolly_router
from items_routes import router as items_router
from moves_routes import router as moves_router


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Open the database connection pool, then close it on shutdown."""
    pool.open()
    await dolly_shopping.resume()
    yield
    await dolly_shopping.stop()
    pool.close()


app = FastAPI(title="Move Together API", lifespan=lifespan)

# Let the React app call this API: localhost:5173 in development, plus any
# deployed frontends listed in FRONTEND_ORIGINS (comma-separated), e.g.
# FRONTEND_ORIGINS=https://move-together.onrender.com
deployed_origins = [o.strip().rstrip("/") for o in os.environ.get("FRONTEND_ORIGINS", "").split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://localhost:5174", *deployed_origins],
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router)
app.include_router(moves_router)
app.include_router(items_router)
app.include_router(budget_router)
app.include_router(dolly_router)
app.include_router(dolly_shopping.router)


@app.exception_handler(ForeignKeyViolation)
def foreign_key_error(request: Request, exc: ForeignKeyViolation):
    """An ID in the request points to nothing (e.g. category_id 999)."""
    return JSONResponse(status_code=400, content={"detail": "Something you picked doesn't exist"})


@app.get("/")
def health_check(db: Connection[DictRow] = Depends(get_db, scope="function")):
    """Quick way to check the server and database are running."""
    db.execute("SELECT 1")
    return {"status": "ok", "database": "ok"}

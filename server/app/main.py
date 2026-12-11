"""Find Bus server. Run:  uvicorn app.main:app --port 8000"""
import asyncio
import logging
import pathlib
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import HTMLResponse, JSONResponse

from .config import settings
from .db import init_db
from .live import hub
from .routers import alerts, auth, live, site
from . import push

logging.basicConfig(level=logging.INFO)
HEAD = ('<script>window.FINDBUS_SERVER=location.origin</script>'
        '<link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="/icons/icon-192.png">'
        '<meta name="apple-mobile-web-app-capable" content="yes">')
FRONTEND = pathlib.Path(__file__).resolve().parent.parent / "static" / "FindBus.html"


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings.check()
    init_db()
    if settings.start_poller:
        hub.task = asyncio.create_task(hub.run())
    yield
    if hub.task:
        hub.task.cancel()


app = FastAPI(title="Find Bus API", version="1.0", lifespan=lifespan)
app.add_middleware(GZipMiddleware, minimum_size=2000)
app.add_middleware(CORSMiddleware, allow_origins=settings.cors_origins, allow_methods=["*"], allow_headers=["*"])
app.include_router(auth.router)
app.include_router(live.router)
app.include_router(alerts.router)
app.include_router(push.router)
app.include_router(site.router)


@app.exception_handler(Exception)
async def unexpected(request, exc):
    logging.getLogger("findbus").exception("unhandled error")
    return JSONResponse({"detail": "Something went wrong on the server."}, status_code=500)


@app.get("/", include_in_schema=False)
def index():
    """Serves the app itself, so it runs on a web address (needed for sign-in and OpenStreetMap tiles)."""
    if FRONTEND.exists():
        html = FRONTEND.read_text(encoding="utf-8")
        # tell the page to use this server for accounts, alerts and live data
        return HTMLResponse(html.replace("</head>", HEAD + "</head>", 1))
    return {"message": "Find Bus API. Put FindBus.html in server/static/ to serve the app here."}

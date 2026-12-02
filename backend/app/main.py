"""FastAPI 应用入口"""

import logging

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .routers.pdm import router as pdm_router
from .routers.edit import router as edit_router
from .routers.output import router as output_router

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
)

app = FastAPI(
    title="pdm-peek API",
    description="在线查看 PowerDesigner PDM 文件",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["X-PDM-Model-Id"],
)

app.include_router(pdm_router)
app.include_router(edit_router)
app.include_router(output_router)


@app.get("/")
async def root():
    return {"status": "ok", "service": "pdm-peek API", "version": "1.0.0"}

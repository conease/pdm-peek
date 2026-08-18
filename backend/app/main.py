"""FastAPI 应用入口"""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .routers.pdm import router as pdm_router

app = FastAPI(
    title="pdm-peek API",
    description="在线查看 PowerDesigner PDM 文件",
    version="0.1.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(pdm_router)


@app.get("/")
async def root():
    return {"status": "ok", "service": "pdm-peek API", "version": "0.1.0"}

"""PDM 文件上传与模型查询 API"""

from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter, File, UploadFile, HTTPException
from fastapi.responses import PlainTextResponse

from ..pdm_parser import parse_pdm
from ..storage import store

router = APIRouter(prefix="/api/v1", tags=["pdm"])

SAMPLE_PATH = Path(__file__).resolve().parent.parent.parent / "sample.pdm"


@router.post("/pdm/upload")
async def upload_pdm(file: UploadFile = File(...)):
    """上传并解析 PDM 文件"""
    if not file.filename or not file.filename.lower().endswith(".pdm"):
        raise HTTPException(status_code=400, detail="文件格式错误：请上传 .pdm 文件")

    content = await file.read()
    if len(content) > 50 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="文件过大：最大支持 50MB")

    if not content.strip().startswith(b"<"):
        raise HTTPException(status_code=400, detail="文件内容无效：不是有效的 XML/PDM 文件")

    try:
        model = parse_pdm(content)
    except ValueError as e:
        raise HTTPException(status_code=422, detail=f"PDM 解析失败：{e}")
    except Exception as e:
        raise HTTPException(status_code=422, detail=f"PDM 解析失败：{e}")

    store.save(model)
    detail = store.to_model_detail(model)
    return {
        "model_id": detail.id,
        "name": detail.name,
        "code": detail.code,
        "dbms": detail.dbms,
        "summary": detail.summary.model_dump(),
    }


@router.get("/models/{model_id}")
async def get_model(model_id: str):
    """获取模型详情"""
    model = store.get(model_id)
    if model is None:
        raise HTTPException(status_code=404, detail="模型不存在")
    return store.to_model_detail(model)


@router.get("/models/{model_id}/tables")
async def get_tables(model_id: str):
    """获取表列表"""
    model = store.get(model_id)
    if model is None:
        raise HTTPException(status_code=404, detail="模型不存在")
    detail = store.to_model_detail(model)
    return detail.tables


@router.get("/tables/{table_id}")
async def get_table(table_id: str):
    """获取表详情（含字段、索引、外键关系）"""
    model, table = store.find_table(table_id)
    if model is None or table is None:
        raise HTTPException(status_code=404, detail="表不存在")
    return store.to_table_detail(model, table)


@router.get("/models/{model_id}/graph")
async def get_graph(model_id: str):
    """获取 ER 图数据（nodes + edges）"""
    model = store.get(model_id)
    if model is None:
        raise HTTPException(status_code=404, detail="模型不存在")
    return store.to_er_graph(model)


@router.get("/pdm/sample", response_class=PlainTextResponse)
async def get_sample_pdm():
    """返回示例 PDM 文件内容"""
    if not SAMPLE_PATH.exists():
        raise HTTPException(status_code=404, detail="示例文件不存在")
    return SAMPLE_PATH.read_text(encoding="utf-8")

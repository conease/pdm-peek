"""PDM 文件上传与模型查询 API"""

from __future__ import annotations

import datetime as _dt
import logging
from pathlib import Path

from fastapi import APIRouter, File, HTTPException, Query, UploadFile
from fastapi.responses import PlainTextResponse
from lxml import etree

from ..pdm_parser import parse_pdm
from ..storage import store

router = APIRouter(prefix="/api/v1", tags=["pdm"])

logger = logging.getLogger(__name__)

SAMPLE_PATH = Path(__file__).resolve().parent.parent.parent / "sample.pdm"
DEBUG_DIR = Path(__file__).resolve().parent.parent.parent / "debug_uploads"


def _dump_pdm_debug(filename: str, content: bytes, why: str) -> Path:
    """当 0 tables / 解析异常时把原始 PDM 落盘, 便于排查"""
    try:
        DEBUG_DIR.mkdir(parents=True, exist_ok=True)
        ts = _dt.datetime.now().strftime("%Y%m%d_%H%M%S_%f")
        safe_name = (filename or "upload.pdm").replace("/", "_").replace("\\", "_")
        out = DEBUG_DIR / f"{ts}_{safe_name}"
        out.write_bytes(content)
        logger.warning("[debug_dump:%s] saved %s bytes -> %s", why, len(content), out)
        return out
    except Exception as e:  # noqa: BLE001 - 落盘失败只记日志, 不能影响接口
        logger.warning("debug dump failed: %s", e)
        return Path()


def _inspect_pdm_structure(content: bytes) -> str:
    """返回 PDM 结构的关键统计字符串, 用于 0 tables 时的日志"""
    try:
        tree = etree.fromstring(content)
        tags_of_interest = ("Table", "Column", "Reference", "Package", "Model", "RootObject")
        stats: dict[str, int] = {}
        for tag in tags_of_interest:
            stats[f"o:{tag}"] = len(tree.findall(f".//{{object}}{tag}"))
            stats[f"c:{tag}s"] = len(tree.findall(f".//{{collection}}{tag}s"))
        return " ".join(f"{k}={v}" for k, v in stats.items())
    except Exception as e:  # noqa: BLE001
        return f"<structure-inspect-failed: {e}>"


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

    filename = file.filename or "upload.pdm"
    logger.info("PDM upload: %s (%d bytes)", filename, len(content))

    try:
        model = parse_pdm(content)
    except ValueError as e:
        logger.error("PDM 解析失败(ValueError): file=%s err=%s", filename, e)
        _dump_pdm_debug(filename, content, "parse-error")
        raise HTTPException(status_code=422, detail=f"PDM 解析失败：{e}")
    except Exception as e:
        logger.exception("PDM 解析失败(未知异常): file=%s", filename)
        _dump_pdm_debug(filename, content, "parse-exception")
        raise HTTPException(status_code=422, detail=f"PDM 解析失败：{e}")

    if not model.tables:
        structure = _inspect_pdm_structure(content)
        logger.warning(
            "PDM 解析出 0 张表: file=%s model=%r/%r dbms=%r structure=%s",
            filename, model.name, model.code, model.dbms, structure,
        )
        _dump_pdm_debug(filename, content, "zero-tables")

    store.save(model)
    detail = store.to_model_detail(model)
    return {
        "model_id": detail.id,
        "name": detail.name,
        "code": detail.code,
        "dbms": detail.dbms,
        "summary": detail.summary.model_dump(),
    }


@router.post("/pdm/load-sample")
async def load_sample_pdm():
    """加载内置的 sample.pdm 示例模型"""
    if not SAMPLE_PATH.exists():
        raise HTTPException(status_code=404, detail="示例文件不存在：sample.pdm")

    try:
        content = SAMPLE_PATH.read_bytes()
        model = parse_pdm(content)
    except Exception as e:
        raise HTTPException(status_code=422, detail=f"示例 PDM 解析失败：{e}")

    store.save(model)
    detail = store.to_model_detail(model)
    return {
        "model_id": detail.id,
        "name": detail.name,
        "code": detail.code,
        "dbms": detail.dbms,
        "summary": detail.summary.model_dump(),
    }


@router.get("/models")
async def list_models():
    """返回当前内存里已解析的所有模型（按创建时间倒序，摘要信息）"""
    return store.list_models()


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


@router.get("/models/{model_id}/search")
async def search_tables(
    model_id: str,
    q: str = Query(..., min_length=1, max_length=100, description="搜索关键字，多词 AND，空格分隔"),
    limit: int = Query(200, ge=1, le=500),
):
    """搜索表（表级 + 字段级模糊匹配，支持多关键字 AND）。"""
    model = store.get(model_id)
    if model is None:
        raise HTTPException(status_code=404, detail="模型不存在")
    return store.search_tables(model, q, limit=limit)


@router.get("/pdm/sample", response_class=PlainTextResponse)
async def get_sample_pdm():
    """返回示例 PDM 文件内容"""
    if not SAMPLE_PATH.exists():
        raise HTTPException(status_code=404, detail="示例文件不存在")
    return SAMPLE_PATH.read_text(encoding="utf-8")

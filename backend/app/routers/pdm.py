"""PDM 文件上传与模型查询 API"""

from __future__ import annotations

import codecs
import datetime as _dt
import uuid
import logging
from pathlib import Path

from fastapi import APIRouter, File, HTTPException, Query, UploadFile
from fastapi.responses import Response
from lxml import etree
from starlette.concurrency import run_in_threadpool

from ..pdm_parser import parse_pdm
from ..storage import store
from ..schemas import TableNotes, ObjectNotes, DiagramNotesPage, DiagramNoteDetail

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

    limit = 50 * 1024 * 1024
    content = await file.read(limit + 1)
    if len(content) > limit:
        raise HTTPException(status_code=413, detail="文件过大：最大支持 50 MiB")

    # Recognize XML with a BOM or UTF-16/32 byte order as well as ASCII-compatible XML.
    looks_like_xml = content.removeprefix(codecs.BOM_UTF8).lstrip().startswith(b"<")
    if not looks_like_xml:
        for encoding in ("utf-32", "utf-16", "utf-32-be", "utf-16-be"):
            if content[:256].decode(encoding, errors="ignore").lstrip().startswith("<"):
                looks_like_xml = True
                break
    if not looks_like_xml:
        if not content.strip():
            raise HTTPException(status_code=422, detail="PDM 解析失败：文件为空")
        raise HTTPException(status_code=415, detail="不支持此文件格式。二进制 PDM 请在 PowerDesigner 中另存为 XML 格式的 PDM。")

    filename = file.filename or "upload.pdm"
    logger.info("PDM upload: %s (%d bytes)", filename, len(content))

    try:
        model = await run_in_threadpool(parse_pdm, content)
    except (ValueError, etree.XMLSyntaxError) as e:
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

    model.id = str(uuid.uuid4())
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

    model.id = str(uuid.uuid4())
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
async def get_table(table_id: str, model_id: str | None = None):
    """获取表详情（含字段、索引、外键关系）"""
    model, table = store.find_table(table_id, model_id)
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


def _notes_model(model_id: str, revision: str | None):
    model = store.get(model_id)
    if model is None:
        raise HTTPException(status_code=404, detail="模型不存在")
    if revision is not None and revision != store.get_timestamp(model_id):
        raise HTTPException(status_code=409, detail="模型已更新，请重新加载模型后查看备注")
    return model


@router.get("/models/{model_id}/tables/{table_id}/notes", response_model=TableNotes)
def get_table_notes(model_id: str, table_id: str, revision: str | None = None):
    """按需返回表 Notes 正文和字段备注清单，避免跨模型对象 ID 冲突。"""
    model = _notes_model(model_id, revision)
    table = model.tables.get(table_id)
    if table is None:
        raise HTTPException(status_code=404, detail="表不存在")
    return store.table_notes(model, table)


@router.get("/models/{model_id}/tables/{table_id}/columns/{column_id}/notes", response_model=ObjectNotes)
def get_column_notes(model_id: str, table_id: str, column_id: str, revision: str | None = None):
    model = _notes_model(model_id, revision)
    table = model.tables.get(table_id)
    column = next((c for c in table.columns if c.id == column_id), None) if table else None
    if column is None:
        raise HTTPException(status_code=404, detail="字段不存在")
    return store.object_notes(model, column, "column")


@router.get("/models/{model_id}/diagram-notes", response_model=DiagramNotesPage)
def get_diagram_notes(model_id: str, module_id: str | None = None, diagram_id: str | None = None,
                      offset: int = Query(0, ge=0), limit: int = Query(12, ge=1, le=50),
                      revision: str | None = None):
    """按模块及原始图分页查看便签摘要；空字符串仅选择根目录/未归属图。"""
    model = _notes_model(model_id, revision)
    if module_id and module_id not in model.modules:
        raise HTTPException(status_code=404, detail="模块不存在")
    if diagram_id and diagram_id not in model.diagrams:
        raise HTTPException(status_code=404, detail="图不存在")
    return store.diagram_notes(model, module_id, diagram_id, offset, limit)


@router.get("/models/{model_id}/diagram-notes/{note_id}", response_model=DiagramNoteDetail)
def get_diagram_note(model_id: str, note_id: str, revision: str | None = None):
    model = _notes_model(model_id, revision)
    if note_id not in model.diagram_notes:
        raise HTTPException(status_code=404, detail="便签不存在")
    return store.diagram_note(model, note_id)


@router.get("/models/{model_id}/search")
async def search_tables(
    model_id: str,
    q: str = Query(..., min_length=1, max_length=100, description="搜索关键字，多词 AND，空格分隔"),
    limit: int = Query(200, ge=1, le=500),
    module_id: str | None = Query(None, description="限定模块（含子模块）；空字符串仅根目录表；省略搜索全部"),
):
    """搜索表（表级 + 字段级模糊匹配，支持多关键字 AND）。"""
    model = store.get(model_id)
    if model is None:
        raise HTTPException(status_code=404, detail="模型不存在")
    if module_id and module_id not in model.modules:
        raise HTTPException(status_code=404, detail="模块不存在")
    return store.search_tables(model, q, limit=limit, module_id=module_id)


@router.get("/pdm/sample")
async def get_sample_pdm():
    """返回示例 PDM 文件内容"""
    if not SAMPLE_PATH.exists():
        raise HTTPException(status_code=404, detail="示例文件不存在")
    return Response(SAMPLE_PATH.read_bytes(), media_type="application/xml")

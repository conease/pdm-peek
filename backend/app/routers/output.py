"""DDL 生成 / 全格式导出 API"""

from __future__ import annotations

from urllib.parse import quote
import re

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import Response

from ..ddl import VALID_DIALECTS, ddl_for_model, ddl_for_table
from ..exporters import FORMAT_EXT, FORMAT_MEDIA, export_model, EXPORT_FORMATS
from ..storage import store
from ..export_scope import resolve_export
from ..schemas import ExportOptions, ExportPreview, ExportDownloadRequest

router = APIRouter(prefix="/api/v1", tags=["output"])


@router.post("/models/{model_id}/export/preview", response_model=ExportPreview)
def preview_export(model_id: str, options: ExportOptions):
    return resolve_export(model_id, options).preview


@router.post("/models/{model_id}/export")
def download_export(model_id: str, request: ExportDownloadRequest):
    options = ExportOptions.model_validate(request.model_dump(exclude={"preview_token"}))
    scope = resolve_export(model_id, options)
    if scope.preview.preview_token != request.preview_token:
        raise HTTPException(409, "模型或导出选项已变化，请重新预览后下载")
    if not scope.preview.tables:
        raise HTTPException(422, "导出范围为空，请选择至少一张表")
    tables = scope.table_details(options)
    if options.format == "sql":
        sql = ddl_for_model(
            options.dialect, tables, model_name=scope.detail.name, model_dbms=scope.detail.dbms,
            include_drop=options.include_drop,
            table_codes={t.id: t.code for t in scope.model.tables.values()},
        )
        note = scope.preview.scope_label.replace("\n", " ").replace("\r", " ")
        body = (f"-- Export scope: {note}\n" + sql).encode("utf-8")
        media, ext = "text/plain; charset=utf-8", "sql"
    else:
        try:
            body, media, ext = export_model(options.format, scope.detail, tables, context=scope.preview)
        except RuntimeError as exc:
            raise HTTPException(500, str(exc)) from exc
    # Never let model names produce paths or control characters in attachment names.
    label = scope.preview.scope_label if options.scope != "all" else "all"
    stem = re.sub(r'[\\/\x00-\x1f\x7f:*?"<>|]', "_", f"{scope.detail.code or 'model'}_{label}")[:140]
    suffix = f"_{options.dialect}" if options.format == "sql" else ""
    filename = f"{stem}{suffix}.{ext}"
    return Response(content=body, media_type=media,
                    headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(filename)}"})


def _load_tables(model_id: str):
    model = store.get(model_id)
    if model is None:
        raise HTTPException(status_code=404, detail="模型不存在")
    detail = store.to_model_detail(model)
    # 统一按目录里的顺序生成表详情，保证和 UI 一致
    tables = []
    for t in detail.tables:
        tbl = model.tables.get(t.id)
        if tbl is None:
            continue
        tables.append(store.to_table_detail(model, tbl))
    return model, detail, tables


# ---------- DDL ----------

@router.get("/models/{model_id}/ddl")
async def get_model_ddl(
    model_id: str,
    dialect: str = Query("mysql", description="DDL 方言：mysql / postgresql / oracle / sqlserver / sqlite"),
):
    """生成整个模型的 DDL，外键统一放在尾部，避免循环依赖"""
    if dialect not in VALID_DIALECTS:
        raise HTTPException(status_code=400, detail=f"不支持的方言，可选值：{', '.join(VALID_DIALECTS)}")
    _, detail, tables = _load_tables(model_id)
    sql = ddl_for_model(dialect, tables, model_name=detail.name or detail.code, model_dbms=detail.dbms)
    filename = f"{detail.code or detail.id or 'model'}_{dialect}.sql"
    headers = {"Content-Disposition": f"attachment; filename*=UTF-8''{quote(filename)}"}
    return Response(content=sql.encode("utf-8"), media_type="text/plain; charset=utf-8", headers=headers)


@router.get("/tables/{table_id}/ddl")
async def get_table_ddl(
    table_id: str,
    dialect: str = Query("mysql", description="DDL 方言：mysql / postgresql / oracle / sqlserver / sqlite"),
    model_id: str | None = None,
):
    """生成单表 DDL，包含 DROP / CREATE / 索引 / 注释 / 本表定义的外键"""
    if dialect not in VALID_DIALECTS:
        raise HTTPException(status_code=400, detail=f"不支持的方言，可选值：{', '.join(VALID_DIALECTS)}")
    model, table = store.find_table(table_id, model_id)
    if model is None or table is None:
        raise HTTPException(status_code=404, detail="表不存在")
    detail = store.to_table_detail(model, table)
    sql = ddl_for_table(dialect, detail, table_codes={t.id: t.code for t in model.tables.values()})
    filename = f"{detail.code or table_id}_{dialect}.sql"
    headers = {"Content-Disposition": f"attachment; filename*=UTF-8''{quote(filename)}"}
    return Response(content=sql.encode("utf-8"), media_type="text/plain; charset=utf-8", headers=headers)


# ---------- 全格式导出 ----------

@router.get("/models/{model_id}/export/{fmt}")
async def get_model_export(model_id: str, fmt: str):
    """按格式导出整个模型：json / md (markdown) / xlsx (excel) / csv (zip)"""
    fmt_normalized = fmt.lower()
    if fmt_normalized not in EXPORT_FORMATS:
        raise HTTPException(status_code=400, detail=f"不支持的格式，可选值：{', '.join(EXPORT_FORMATS)}")
    _, detail, tables = _load_tables(model_id)
    try:
        body, media, ext = export_model(fmt_normalized, detail, tables)
    except RuntimeError as e:
        raise HTTPException(status_code=500, detail=str(e))
    filename = f"{detail.code or detail.id or 'model'}.{ext}"
    headers = {"Content-Disposition": f"attachment; filename*=UTF-8''{quote(filename)}"}
    return Response(content=body, media_type=media, headers=headers)

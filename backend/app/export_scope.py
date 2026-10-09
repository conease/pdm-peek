"""Shared scope resolution for export previews and file generation."""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass

from fastapi import HTTPException

from .pdm_parser import ParsedModel
from .schemas import ExportOptions, ExportPreview, ModelDetail, Summary, TableDetail
from .storage import store


@dataclass
class ExportScope:
    model: ParsedModel
    detail: ModelDetail
    preview: ExportPreview
    sql_reference_ids: set[str]

    def table_details(self, options: ExportOptions) -> list[TableDetail]:
        result = [store.to_table_detail(self.model, self.model.tables[t.id]) for t in self.preview.tables]
        if options.format == "sql":
            for table in result:
                table.references_out = [r for r in table.references_out if r.id in self.sql_reference_ids]
        return result


def resolve_export(model_id: str, options: ExportOptions) -> ExportScope:
    model = store.get(model_id)
    if model is None:
        raise HTTPException(404, "模型不存在")
    detail = store.to_model_detail(model)
    if options.scope == "all":
        selected = set(model.tables)
        label = "整库"
    elif options.scope == "module":
        mid = options.module_id
        if mid is None:
            raise HTTPException(422, "请选择导出模块")
        if mid == "":
            selected = {t.id for t in model.tables.values() if t.module_id is None}
            label = "根目录表"
        else:
            module = model.modules.get(mid)
            if module is None:
                raise HTTPException(404, "模块不存在")
            ids = store.module_ids(model, mid) if options.include_descendants else {mid}
            selected = {t.id for t in model.tables.values() if t.module_id in ids}
            label = f"{module.path}（{'含子模块' if options.include_descendants else '仅本模块'}）"
    else:
        selected = set(options.table_ids)
        if selected - model.tables.keys():
            raise HTTPException(422, "所选表不存在或不属于当前模型")
        label = "手动选择表"

    requested = selected.copy()
    # Only resolve references to tables in this file. Cross-file shortcuts are not supported.
    refs = list({r.id: r for r in model.references
                 if r.child_table_id in model.tables and r.parent_table_id in model.tables}.values())
    if options.format == "sql" and options.foreign_keys == "expand":
        parents: dict[str, set[str]] = {}
        for ref in refs:
            parents.setdefault(ref.child_table_id, set()).add(ref.parent_table_id)
        pending = list(selected)
        for tid in pending:
            for parent in parents.get(tid, set()):
                if parent not in selected:
                    selected.add(parent)
                    pending.append(parent)

    tables = [t for t in detail.tables if t.id in selected]
    related = [r for r in refs if r.child_table_id in selected or r.parent_table_id in selected]
    internal = [r for r in related if r.child_table_id in selected and r.parent_table_id in selected]
    external = [r for r in related if r.child_table_id not in selected or r.parent_table_id not in selected]
    outside = {tid for r in external for tid in (r.child_table_id, r.parent_table_id) if tid not in selected}
    dependencies = {r.parent_table_id for r in external if r.child_table_id in selected}
    candidates = [r for r in refs if r.child_table_id in selected and (
        options.foreign_keys == "preserve" or r.parent_table_id in selected)]
    column_ids = {t.id: {c.id for c in t.columns} for t in model.tables.values()}
    sql_ids = {r.id for r in candidates if r.joins and all(
        j.column1_id in column_ids[r.child_table_id] and j.column2_id in column_ids[r.parent_table_id]
        for j in r.joins
    )}
    warnings = []
    if options.format == "sql":
        if len(sql_ids) < len(candidates):
            warnings.append(f"{len(candidates) - len(sql_ids)} 条外键缺少完整字段映射，将不生成 SQL 约束。")
        if dependencies and options.foreign_keys == "preserve":
            warnings.append(f"保留外部外键：运行 SQL 前需确保 {len(dependencies)} 张外部依赖表已存在。")
        if dependencies and options.foreign_keys == "internal":
            warnings.append("仅生成范围内外键，指向未导出表的外键将省略。")
    missing = sum(1 for r in model.references if
                  (r.child_table_id in selected or r.parent_table_id in selected)
                  and (r.child_table_id not in model.tables or r.parent_table_id not in model.tables))
    if missing:
        warnings.append(f"{missing} 条关系关联的表不在当前模型中，无法导出或补齐。")

    # A model can be re-uploaded with the same PDM ID. Reject downloads based on an old preview.
    token_data = [model_id, id(model), store.get_timestamp(model_id), options.model_dump(), [t.id for t in tables]]
    token = hashlib.sha256(json.dumps(token_data, sort_keys=True, ensure_ascii=False).encode()).hexdigest()
    summary = Summary(tables=len(tables), columns=sum(t.column_count for t in tables),
                      references=len(sql_ids) if options.format == "sql" else len(related))
    preview = ExportPreview(
        scope_label=label, summary=summary, requested_table_count=len(requested),
        added_table_ids=[t.id for t in tables if t.id not in requested], tables=tables,
        internal_references=len(internal), external_references=len(external),
        external_dependencies=[t for t in detail.tables if t.id in dependencies],
        external_tables=[t for t in detail.tables if t.id in outside],
        warnings=warnings, preview_token=token,
    )
    # Build subset metadata too: JSON and Markdown totals must describe the actual export.
    scoped_model = ParsedModel(model.id, model.name, model.code, model.dbms,
                               tables={tid: model.tables[tid] for tid in selected}, modules=model.modules)
    scoped_detail = detail.model_copy(update={
        "summary": summary, "tables": tables, "modules": store.to_modules(scoped_model),
    })
    return ExportScope(model, scoped_detail, preview, sql_ids)

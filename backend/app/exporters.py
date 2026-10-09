"""模型导出：JSON / Markdown / Excel / CSV 四种格式

- JSON：完整的 TableDetail 列表，适合二次消费
- Markdown：一个大表目录 + 每张表独立章节（字段/索引/外键/被引用）
- Excel：多 sheet（目录 / 字段 / 索引 / 关系）
- CSV：zip 打包，每个 sheet 对应一个 .csv 文件
"""

from __future__ import annotations

import csv
import io
import json
import zipfile
from typing import Iterable

from .schemas import ExportPreview, ModelDetail, TableDetail


def export_json(model: ModelDetail, tables: list[TableDetail], context: ExportPreview | None = None) -> bytes:
    payload = {
        "model": model.model_dump(mode="json"),
        "tables": [t.model_dump(mode="json") for t in tables],
    }
    if context:
        payload["export"] = context.model_dump(exclude={"preview_token"}, mode="json")
        ids = {t.id for t in tables}
        for table in payload["tables"]:
            for ref in table["references_out"]:
                ref["external"] = ref["target_table_id"] not in ids
            for ref in table["references_in"]:
                ref["external"] = ref["source_table_id"] not in ids
    return json.dumps(payload, ensure_ascii=False, indent=2).encode("utf-8")


def _md_escape(s: str) -> str:
    return (s or "").replace("|", "\\|").replace("\n", " ")


def export_markdown(model: ModelDetail, tables: list[TableDetail], context: ExportPreview | None = None) -> bytes:
    ids = {t.id for t in tables}
    def scope_note(tid: str) -> str:
        return "（未包含在导出中）" if context and tid not in ids else ""
    lines: list[str] = []
    lines.append(f"# {model.name or model.code}")
    lines.append("")
    if model.code:
        lines.append(f"- 模型代码：`{model.code}`")
    lines.append(f"- 数据库：{model.dbms or 'N/A'}")
    lines.append(f"- 表数量：{model.summary.tables}，字段数量：{model.summary.columns}，关系数量：{model.summary.references}")
    if context:
        lines.append(f"- 导出范围：{_md_escape(context.scope_label)}")
    lines.append("")

    # 目录
    lines.append("## 目录")
    lines.append("")
    lines.append("| # | 表名 | 中文名 / 注释 | 字段数 |")
    lines.append("|---|------|---------------|-------:|")
    for i, t in enumerate(tables, 1):
        anchor = t.code.lower().replace(" ", "-")
        lines.append(f"| {i} | [`{t.code}`](#{anchor}) | {_md_escape(t.comment or t.name)} | {len(t.columns)} |")
    lines.append("")

    # 每张表
    for t in tables:
        lines.append(f"## {t.code} {{#{t.code.lower().replace(' ', '-')}}}")
        lines.append("")
        meta = f"**{t.name or t.code}**"
        if t.comment:
            meta += f" · {_md_escape(t.comment)}"
        lines.append(meta)
        lines.append("")
        lines.append("### 字段")
        lines.append("")
        lines.append("| 列名 | 中文名 | 类型 | 可空 | 主键 | 注释 |")
        lines.append("|------|--------|------|:----:|:----:|------|")
        for c in t.columns:
            typ = c.data_type
            if c.length:
                typ += f"({c.length})" if typ.lower().startswith(("varchar", "char", "nvarchar", "nchar")) else ""
            lines.append(
                f"| `{c.code}` | {_md_escape(c.name)} | `{typ}` | {'Y' if c.nullable else '-'} | "
                f"{'PK' if c.is_pk else ''} | {_md_escape(c.comment or '')} |"
            )
        lines.append("")

        if t.indexes:
            lines.append("### 索引")
            lines.append("")
            lines.append("| 索引名 | 类型 | 列 |")
            lines.append("|--------|:----:|----|")
            for idx in t.indexes:
                lines.append(f"| `{idx.name or idx.code}` | {'唯一' if idx.unique else '普通'} | {', '.join(idx.columns)} |")
            lines.append("")

        if t.references_out:
            lines.append("### 外键（本表引用他人）")
            lines.append("")
            lines.append("| 外键名 | 本表列 | 关联表 | 关联列 |")
            lines.append("|--------|--------|--------|--------|")
            for fk in t.references_out:
                this = ", ".join(j.column for j in fk.joins)
                that = ", ".join(j.target_column for j in fk.joins)
                lines.append(f"| `{fk.name}` | `{this}` | `{fk.target_table}`{scope_note(fk.target_table_id)} | `{that}` |")
            lines.append("")

        if t.references_in:
            lines.append("### 被引用（其他表引用本表）")
            lines.append("")
            lines.append("| 外键名 | 来源表 | 来源列 | 本表列 |")
            lines.append("|--------|--------|--------|--------|")
            for fk in t.references_in:
                this = ", ".join(j.column for j in fk.joins)
                that = ", ".join(j.target_column for j in fk.joins)
                lines.append(f"| `{fk.name}` | `{fk.source_table}`{scope_note(fk.source_table_id)} | `{that}` | `{this}` |")
            lines.append("")

    return "\n".join(lines).encode("utf-8")


def _relation_rows(tables: list[TableDetail], context: ExportPreview | None):
    """One row per FK, including incoming boundary references for scoped dictionaries."""
    ids = {t.id for t in tables}
    codes = {t.id: t.code for t in tables}
    if context:
        codes.update({t.id: t.code for t in context.external_tables})
    seen = set()
    for table in tables:
        for fk in table.references_out:
            if fk.id in seen:
                continue
            seen.add(fk.id)
            row = [fk.name, table.code, ", ".join(j.column for j in fk.joins),
                   codes.get(fk.target_table_id, fk.target_table) if context else fk.target_table,
                   ", ".join(j.target_column for j in fk.joins)]
            if context:
                row.append("父表未包含在导出中" if fk.target_table_id not in ids else "范围内")
            yield row
        if context:
            for fk in table.references_in:
                if fk.id in seen or fk.source_table_id in ids:
                    continue  # Internal relations are emitted by the child table.
                seen.add(fk.id)
                yield [fk.name, codes.get(fk.source_table_id, fk.source_table),
                       ", ".join(j.target_column for j in fk.joins), table.code,
                       ", ".join(j.column for j in fk.joins), "子表未包含在导出中"]


def export_excel(model: ModelDetail, tables: list[TableDetail], context: ExportPreview | None = None) -> bytes:
    try:
        from openpyxl import Workbook
        from openpyxl.styles import Alignment, Font, PatternFill
        from openpyxl.utils import get_column_letter
    except ImportError as e:
        raise RuntimeError("缺少 openpyxl 依赖，请先安装：pip install openpyxl") from e

    wb = Workbook()
    ws = wb.active
    ws.title = "目录"

    header_fill = PatternFill("solid", fgColor="FFE5ECF1")
    header_font = Font(bold=True)
    wrap = Alignment(wrap_text=True, vertical="center")

    # Sheet 1: 表目录
    headers = ["序号", "表代码", "表名", "中文名/注释", "模块", "字段数", "索引数", "外键数", "被引用数"]
    ws.append(headers)
    for c in range(1, len(headers) + 1):
        cell = ws.cell(row=1, column=c)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center")
    for i, t in enumerate(tables, 1):
        ws.append([
            i, t.code, t.name, t.comment, t.module or "",
            len(t.columns), len(t.indexes), len(t.references_out), len(t.references_in),
        ])
    for col_idx, width in enumerate((6, 28, 24, 36, 16, 8, 8, 10, 10), 1):
        ws.column_dimensions[get_column_letter(col_idx)].width = width

    # Sheet 2: 字段明细
    ws2 = wb.create_sheet("字段")
    cols = ["表代码", "表名", "列名", "中文名", "序号", "类型", "长度", "可空", "主键", "注释"]
    ws2.append(cols)
    for c in range(1, len(cols) + 1):
        cell = ws2.cell(row=1, column=c)
        cell.fill = header_fill
        cell.font = header_font
    order = 0
    for t in tables:
        for i, col in enumerate(t.columns, 1):
            order += 1
            ws2.append([
                t.code, t.name, col.code, col.name, i,
                col.data_type, col.length or "",
                "Y" if col.nullable else "N",
                "Y" if col.is_pk else "N",
                col.comment or "",
            ])
    for col_idx, width in enumerate((28, 24, 28, 24, 6, 20, 8, 6, 6, 40), 1):
        ws2.column_dimensions[get_column_letter(col_idx)].width = width

    # Sheet 3: 索引
    ws3 = wb.create_sheet("索引")
    idx_cols = ["表代码", "索引名", "索引代码", "是否唯一", "列（逗号分隔）"]
    ws3.append(idx_cols)
    for c in range(1, len(idx_cols) + 1):
        cell = ws3.cell(row=1, column=c)
        cell.fill = header_fill
        cell.font = header_font
    for t in tables:
        for idx in t.indexes:
            ws3.append([t.code, idx.name, idx.code, "Y" if idx.unique else "N", ", ".join(idx.columns)])
    for col_idx, width in enumerate((28, 32, 32, 10, 48), 1):
        ws3.column_dimensions[get_column_letter(col_idx)].width = width

    # Sheet 4: 外键关系
    ws4 = wb.create_sheet("关系")
    rel_cols = ["外键名", "子表(外键所在表)", "子表列", "父表(被引用表)", "父表列"]
    if context:
        rel_cols.append("导出范围")
    ws4.append(rel_cols)
    for c in range(1, len(rel_cols) + 1):
        cell = ws4.cell(row=1, column=c)
        cell.fill = header_fill
        cell.font = header_font
    for row in _relation_rows(tables, context):
        ws4.append(row)
    for col_idx, width in enumerate((36, 28, 36, 28, 36), 1):
        ws4.column_dimensions[get_column_letter(col_idx)].width = width
    if context:
        ws4.column_dimensions["F"].width = 28

    for _ws in (ws, ws2, ws3, ws4):
        _ws.freeze_panes = "A2"
        for row in _ws.iter_rows(min_row=2):
            for cell in row:
                cell.alignment = wrap

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def export_csv_zip(model: ModelDetail, tables: list[TableDetail], context: ExportPreview | None = None) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        # tables.csv
        s = io.StringIO()
        w = csv.writer(s)
        w.writerow(["序号", "表代码", "表名", "中文名/注释", "模块", "字段数", "索引数", "外键数", "被引用数"])
        for i, t in enumerate(tables, 1):
            w.writerow([i, t.code, t.name, t.comment or "", t.module or "",
                        len(t.columns), len(t.indexes), len(t.references_out), len(t.references_in)])
        zf.writestr("tables.csv", s.getvalue())

        # columns.csv
        s = io.StringIO()
        w = csv.writer(s)
        w.writerow(["表代码", "表名", "列名", "中文名", "序号", "类型", "长度", "可空", "主键", "注释"])
        for t in tables:
            for i, col in enumerate(t.columns, 1):
                w.writerow([t.code, t.name, col.code, col.name, i,
                            col.data_type, col.length or "",
                            "Y" if col.nullable else "N",
                            "Y" if col.is_pk else "N",
                            col.comment or ""])
        zf.writestr("columns.csv", s.getvalue())

        # indexes.csv
        s = io.StringIO()
        w = csv.writer(s)
        w.writerow(["表代码", "索引名", "索引代码", "是否唯一", "列"])
        for t in tables:
            for idx in t.indexes:
                w.writerow([t.code, idx.name, idx.code, "Y" if idx.unique else "N", ", ".join(idx.columns)])
        zf.writestr("indexes.csv", s.getvalue())

        # relations.csv
        s = io.StringIO()
        w = csv.writer(s)
        headers = ["外键名", "子表(外键所在表)", "子表列", "父表(被引用表)", "父表列"]
        w.writerow(headers + (["导出范围"] if context else []))
        w.writerows(_relation_rows(tables, context))
        zf.writestr("relations.csv", s.getvalue())
    return buf.getvalue()


EXPORT_FORMATS: tuple[str, ...] = ("json", "md", "markdown", "xlsx", "excel", "csv", "zip")

FORMAT_MEDIA: dict[str, str] = {
    "json": "application/json; charset=utf-8",
    "md": "text/markdown; charset=utf-8",
    "markdown": "text/markdown; charset=utf-8",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "excel": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "csv": "application/zip",
    "zip": "application/zip",
}

FORMAT_EXT: dict[str, str] = {
    "json": "json",
    "md": "md",
    "markdown": "md",
    "xlsx": "xlsx",
    "excel": "xlsx",
    "csv": "zip",
    "zip": "zip",
}


def export_model(fmt: str, model: ModelDetail, tables: Iterable[TableDetail],
                 context: ExportPreview | None = None) -> tuple[bytes, str, str]:
    """返回 (内容字节, media type, 扩展扩展名)"""
    fmt = fmt.lower()
    if fmt not in EXPORT_FORMATS:
        raise ValueError(f"不支持的导出格式：{fmt}。可选值：{', '.join(EXPORT_FORMATS)}")
    table_list = list(tables)
    if fmt == "json":
        return export_json(model, table_list, context), FORMAT_MEDIA["json"], FORMAT_EXT["json"]
    if fmt in ("md", "markdown"):
        return export_markdown(model, table_list, context), FORMAT_MEDIA["md"], FORMAT_EXT["md"]
    if fmt in ("xlsx", "excel"):
        return export_excel(model, table_list, context), FORMAT_MEDIA["xlsx"], FORMAT_EXT["xlsx"]
    # csv / zip
    return export_csv_zip(model, table_list, context), FORMAT_MEDIA["csv"], FORMAT_EXT["csv"]

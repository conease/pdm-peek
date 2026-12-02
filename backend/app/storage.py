"""内存存储层 — MVP 阶段使用进程内字典存储解析后的模型"""

from __future__ import annotations

from datetime import datetime, timezone
from collections import OrderedDict, Counter
from typing import Optional

from .pdm_parser import ParsedModel, ParsedTable, ParsedReference
from .note_text import NoteText, read_note_text
from .schemas import (
    DiagramSchema, DiagramNoteSummary, DiagramNoteDetail, DiagramNotesPage, ObjectNotes, TableNotes, ColumnNotesSummary,
    ColumnSchema,
    ERGraph,
    GraphEdge,
    GraphNode,
    IndexSchema,
    JoinMapping,
    ModelDetail,
    ModuleSchema,
    ReferenceIn,
    ReferenceOut,
    SearchHitColumn,
    SearchTableResult,
    Summary,
    TableDetail,
    TableListItem,
)


class ModelStore:
    def __init__(self):
        self._models: dict[str, ParsedModel] = {}
        self._timestamps: dict[str, str] = {}
        self._note_cache: OrderedDict[tuple[str, str, str], NoteText] = OrderedDict()
        self._note_cache_chars = 0

    def save(self, model: ParsedModel) -> str:
        for key in list(self._note_cache):
            if key[0] == model.id:
                self._note_cache_chars -= len(self._note_cache.pop(key).text)
        self._models[model.id] = model
        self._timestamps[model.id] = datetime.now(timezone.utc).isoformat()
        return model.id

    def list_models(self) -> list:
        """返回所有模型（按创建时间倒序，仅摘要信息）"""
        from .schemas import ModelListItem

        items = []
        for mid, model in self._models.items():
            detail = self.to_model_detail(model)
            items.append(ModelListItem(
                id=detail.id,
                name=detail.name,
                code=detail.code,
                dbms=detail.dbms,
                created_at=self._timestamps.get(mid, detail.created_at),
                summary=detail.summary,
            ))
        items.sort(key=lambda x: x.created_at, reverse=True)
        return items

    def get(self, model_id: str) -> Optional[ParsedModel]:
        return self._models.get(model_id)

    def get_timestamp(self, model_id: str) -> str:
        return self._timestamps.get(model_id, "")

    def find_table(self, table_id: str, model_id: str | None = None) -> tuple[Optional[ParsedModel], Optional[ParsedTable]]:
        """跨模型查找表"""
        if model_id is not None:
            model = self.get(model_id)
            return model, model.tables.get(table_id) if model else None
        for model in self._models.values():
            if table_id in model.tables:
                return model, model.tables[table_id]
        return None, None

    def to_model_detail(self, model: ParsedModel) -> ModelDetail:
        """转换为 API 响应的 ModelDetail"""
        tables = []
        col_count = 0
        for t in model.tables.values():
            col_count += len(t.columns)
            tables.append(TableListItem(
                id=t.id,
                name=t.name,
                code=t.code,
                comment=t.comment,
                module=model.modules[t.module_id].path if t.module_id in model.modules else None,
                module_id=t.module_id,
                column_count=len(t.columns),
                notes_count=t.notes_count,
            ))

        return ModelDetail(
            id=model.id,
            name=model.name,
            code=model.code,
            dbms=model.dbms,
            created_at=self._timestamps.get(model.id, ""),
            summary=Summary(
                tables=len(model.tables),
                columns=col_count,
                references=len(model.references),
                views=0,
            ),
            tables=tables,
            modules=self.to_modules(model),
            diagrams=self.to_diagrams(model),
            diagram_note_count=len(model.diagram_notes),
        )

    def to_diagrams(self, model: ParsedModel) -> list[DiagramSchema]:
        counts = Counter(n.diagram_id for n in model.diagram_notes.values())
        return [DiagramSchema(id=d.id, name=d.name, module_id=d.module_id, note_count=counts[d.id], physical=d.physical)
                for d in model.diagrams.values()]

    def _read_note(self, model: ParsedModel, object_id: str, kind: str, raw: str | None) -> NoteText:
        key = (model.id, object_id, kind)
        if key in self._note_cache:
            self._note_cache.move_to_end(key)
            return self._note_cache[key]
        result = read_note_text(raw)
        # Keep conversion outside the initial model/graph response and bound derived memory.
        if len(result.text) <= 2_000_000:
            while self._note_cache and (len(self._note_cache) >= 128
                                       or self._note_cache_chars + len(result.text) > 2_000_000):
                self._note_cache_chars -= len(self._note_cache.popitem(last=False)[1].text)
            self._note_cache[key] = result
            self._note_cache_chars += len(result.text)
        return result

    def table_notes(self, model: ParsedModel, table: ParsedTable) -> TableNotes:
        return TableNotes(table=self.object_notes(model, table, "table"), columns=[
            ColumnNotesSummary(id=c.id, name=c.name, code=c.code, has_notes=c.has_notes)
            for c in table.columns if c.has_notes or c.comment])

    def object_notes(self, model: ParsedModel, obj, kind: str) -> ObjectNotes:
        description = self._read_note(model, obj.id, kind + ":description", obj.description)
        annotation = self._read_note(model, obj.id, kind + ":annotation", obj.annotation)
        return ObjectNotes(id=obj.id, name=obj.name, code=obj.code, comment=obj.comment,
                           description=description.text, annotation=annotation.text,
                           warnings=list(dict.fromkeys(description.warnings + annotation.warnings)))

    def diagram_note(self, model: ParsedModel, note_id: str) -> DiagramNoteDetail:
        note = model.diagram_notes[note_id]
        content = self._read_note(model, note.id, "diagram", note.text)
        preview = " ".join(content.text.split())[:160]
        return DiagramNoteDetail(id=note.id, name=note.name, preview=preview, text=content.text,
                                 diagram_id=note.diagram_id, module_id=note.module_id,
                                 table_ids=note.table_ids, warnings=list(content.warnings))

    def diagram_notes(self, model: ParsedModel, module_id: str | None, diagram_id: str | None,
                      offset: int, limit: int) -> DiagramNotesPage:
        modules = self.module_ids(model, module_id) if module_id else set()
        selected = [n for n in model.diagram_notes.values()
                    if (module_id is None or (n.module_id is None if module_id == "" else n.module_id in modules))
                    and (diagram_id is None or (n.diagram_id is None if diagram_id == "" else n.diagram_id == diagram_id))]
        items = [DiagramNoteSummary(**self.diagram_note(model, n.id).model_dump(exclude={"text"}))
                 for n in selected[offset:offset + limit]]
        return DiagramNotesPage(items=items, total=len(selected), offset=offset, limit=limit)

    def to_modules(self, model: ParsedModel) -> list[ModuleSchema]:
        direct = dict.fromkeys(model.modules, 0)
        note_totals = dict.fromkeys(model.modules, 0)
        for note in model.diagram_notes.values():
            if note.module_id in note_totals:
                note_totals[note.module_id] += 1
        for table in model.tables.values():
            if table.module_id in direct:
                direct[table.module_id] += 1
        totals = direct.copy()
        # Parsed packages are in document order, so children precede parents in reverse.
        for module in reversed(list(model.modules.values())):
            if module.parent_id in totals:
                totals[module.parent_id] += totals[module.id]
                note_totals[module.parent_id] += note_totals[module.id]
        return [ModuleSchema(
            id=m.id, name=m.name, code=m.code, parent_id=m.parent_id, path=m.path,
            table_count=totals[m.id], direct_table_count=direct[m.id],
            diagram_note_count=note_totals[m.id],
        ) for m in model.modules.values()]

    def module_ids(self, model: ParsedModel, module_id: str) -> set[str]:
        """Include descendants by identity, not by display-name prefix."""
        ids = {module_id}
        for module in model.modules.values():
            if module.parent_id in ids:
                ids.add(module.id)
        return ids

    def to_table_detail(self, model: ParsedModel, table: ParsedTable) -> TableDetail:
        """转换为 API 响应的 TableDetail"""
        # 构建列 ID → code 映射
        col_map = {c.id: c for c in table.columns}
        pk_id_set = set(table.pk_column_ids)

        columns = [
            ColumnSchema(
                id=c.id,
                name=c.name,
                code=c.code,
                data_type=c.data_type,
                length=c.length,
                precision=c.precision,
                scale=c.scale,
                declared_mandatory=c.declared_mandatory,
                nullable=not c.mandatory,
                is_pk=c.id in pk_id_set,
                comment=c.comment,
                has_notes=c.has_notes,
            )
            for c in table.columns
        ]

        indexes = [
            IndexSchema(
                id=idx.id,
                name=idx.name,
                code=idx.code,
                columns=[col_map[cid].code if cid in col_map else cid for cid in idx.column_ids],
                unique=idx.unique,
            )
            for idx in table.indexes
        ]

        # 构建引用关系
        refs_out: list[ReferenceOut] = []
        refs_in: list[ReferenceIn] = []

        for ref in model.references:
            if ref.child_table_id == table.id:
                # 当前表引用其他表 (FK in this table)
                target_table = model.tables.get(ref.parent_table_id)
                if target_table is None:
                    continue
                joins = []
                for j in ref.joins:
                    child_col = col_map.get(j.column1_id)
                    parent_table_obj = model.tables.get(ref.parent_table_id)
                    parent_col = None
                    if parent_table_obj:
                        parent_col = next((c for c in parent_table_obj.columns if c.id == j.column2_id), None)
                    if child_col and parent_col:
                        joins.append(JoinMapping(column=child_col.code, target_column=parent_col.code))

                refs_out.append(ReferenceOut(
                    id=ref.id,
                    name=ref.name,
                    target_table=target_table.name,
                    target_table_id=target_table.id,
                    joins=joins,
                ))

            if ref.parent_table_id == table.id:
                # 当前表被其他表引用
                source_table = model.tables.get(ref.child_table_id)
                if source_table is None:
                    continue
                joins = []
                for j in ref.joins:
                    parent_col = col_map.get(j.column2_id)
                    source_col = None
                    if source_table:
                        source_col = next((c for c in source_table.columns if c.id == j.column1_id), None)
                    if source_col and parent_col:
                        joins.append(JoinMapping(column=parent_col.code, target_column=source_col.code))

                refs_in.append(ReferenceIn(
                    id=ref.id,
                    name=ref.name,
                    source_table=source_table.name,
                    source_table_id=source_table.id,
                    joins=joins,
                ))

        return TableDetail(
            id=table.id,
            name=table.name,
            code=table.code,
            comment=table.comment,
            module=model.modules[table.module_id].path if table.module_id in model.modules else None,
            module_id=table.module_id,
            columns=columns,
            indexes=indexes,
            primary_key_column_ids=table.pk_column_ids,
            references_out=refs_out,
            references_in=refs_in,
            notes_count=table.notes_count,
        )

    def to_er_graph(self, model: ParsedModel) -> ERGraph:
        """生成 ER 图的 nodes + edges"""
        nodes = [
            GraphNode(
                id=t.id,
                name=t.name,
                code=t.code,
                column_count=len(t.columns),
                module=model.modules[t.module_id].path if t.module_id in model.modules else None,
                module_id=t.module_id,
                notes_count=t.notes_count,
            )
            for t in model.tables.values()
        ]

        # 构建列 ID → code 映射 (用于边标签)
        col_code_cache: dict[str, str] = {}
        for t in model.tables.values():
            for c in t.columns:
                col_code_cache[c.id] = c.code

        edges = []
        for ref in model.references:
            for j in ref.joins:
                source_col = col_code_cache.get(j.column1_id, "")
                target_col = col_code_cache.get(j.column2_id, "")
                edges.append(GraphEdge(
                    id=ref.id,
                    source=ref.child_table_id,   # FK table → PK table
                    target=ref.parent_table_id,
                    source_column=source_col,
                    target_column=target_col,
                    label=f"{source_col} → {target_col}",
                ))
            if not ref.joins:
                edges.append(GraphEdge(
                    id=ref.id,
                    source=ref.child_table_id,
                    target=ref.parent_table_id,
                    source_column="",
                    target_column="",
                    label=ref.name,
                ))

        return ERGraph(nodes=nodes, edges=edges)

    def search_tables(self, model: ParsedModel, query: str, limit: int = 200,
                      module_id: Optional[str] = None) -> list[SearchTableResult]:
        """按关键字搜索表（表元数据 + 字段全量匹配）。

        匹配域：
          - 表级：code / name / comment
          - 字段级：code / name / data_type / comment
        返回命中的表，并附带命中的字段列表。query 为空时返回空列表。
        """
        q = (query or "").strip().lower()
        if not q:
            return []

        tokens = [t for t in q.split() if t]

        def _match_any(value: Optional[str]) -> bool:
            if not value:
                return False
            v = value.lower()
            if len(tokens) == 1:
                return tokens[0] in v
            # 多 token：全部命中（AND）
            return all(t in v for t in tokens)

        results: list[SearchTableResult] = []
        allowed_modules = self.module_ids(model, module_id) if module_id else set()
        for table in model.tables.values():
            if module_id is not None:
                if module_id == "" and table.module_id is not None:
                    continue
                if module_id != "" and table.module_id not in allowed_modules:
                    continue
            table_code_hit = _match_any(table.code)
            table_name_hit = _match_any(table.name)
            table_comment_hit = _match_any(table.comment)
            table_match = table_code_hit or table_name_hit or table_comment_hit

            hit_columns: list[SearchHitColumn] = []
            col_field_hit = False  # 列 代码/名称
            col_type_hit = False   # 列 类型
            col_comment_hit = False  # 列 注释
            for col in table.columns:
                c_code = _match_any(col.code)
                c_name = _match_any(col.name)
                c_type = _match_any(col.data_type)
                c_comment = _match_any(col.comment)
                if c_code or c_name or c_type or c_comment:
                    hit_columns.append(SearchHitColumn(
                        code=col.code,
                        name=col.name,
                        data_type=col.data_type,
                        comment=col.comment,
                    ))
                    if c_code or c_name:
                        col_field_hit = True
                    if c_type:
                        col_type_hit = True
                    if c_comment:
                        col_comment_hit = True
            if not table_match and not hit_columns:
                continue

            if table_match and hit_columns:
                reason = "both"
            elif table_match:
                reason = "table"
            else:
                reason = "column"

            # 命中维度：按 表 / 字段 / 类型 / 注释 的固定顺序组合
            hit_types: list[str] = []
            if table_match:
                hit_types.append("表")
            if col_field_hit:
                hit_types.append("字段")
            if col_type_hit:
                hit_types.append("类型")
            if col_comment_hit:
                hit_types.append("注释")

            results.append(SearchTableResult(
                id=table.id,
                name=table.name,
                code=table.code,
                comment=table.comment,
                module=model.modules[table.module_id].path if table.module_id in model.modules else None,
                module_id=table.module_id,
                column_count=len(table.columns),
                hit_columns=hit_columns,
                hit_reason=reason,
                hit_types=hit_types,
            ))

        # 排序：both > table > column，同级按命中列数倒序，再按表名字典序
        reason_rank = {"both": 0, "table": 1, "column": 2}
        results.sort(key=lambda r: (
            reason_rank.get(r.hit_reason, 9),
            -len(r.hit_columns),
            r.code.lower(),
        ))
        if limit:
            results = results[:limit]
        return results


# 全局单例
store = ModelStore()

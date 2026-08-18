"""内存存储层 — MVP 阶段使用进程内字典存储解析后的模型"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional

from .pdm_parser import ParsedModel, ParsedTable, ParsedReference
from .schemas import (
    ColumnSchema,
    ERGraph,
    GraphEdge,
    GraphNode,
    IndexSchema,
    JoinMapping,
    ModelDetail,
    ReferenceIn,
    ReferenceOut,
    Summary,
    TableDetail,
    TableListItem,
)


class ModelStore:
    def __init__(self):
        self._models: dict[str, ParsedModel] = {}
        self._timestamps: dict[str, str] = {}

    def save(self, model: ParsedModel) -> str:
        self._models[model.id] = model
        self._timestamps[model.id] = datetime.now(timezone.utc).isoformat()
        return model.id

    def get(self, model_id: str) -> Optional[ParsedModel]:
        return self._models.get(model_id)

    def get_timestamp(self, model_id: str) -> str:
        return self._timestamps.get(model_id, "")

    def find_table(self, table_id: str) -> tuple[Optional[ParsedModel], Optional[ParsedTable]]:
        """跨模型查找表"""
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
                module=None,
                column_count=len(t.columns),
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
        )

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
                nullable=not c.mandatory,
                is_pk=c.id in pk_id_set,
                comment=c.comment,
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

            elif ref.parent_table_id == table.id:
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
            module=None,
            columns=columns,
            indexes=indexes,
            references_out=refs_out,
            references_in=refs_in,
        )

    def to_er_graph(self, model: ParsedModel) -> ERGraph:
        """生成 ER 图的 nodes + edges"""
        nodes = [
            GraphNode(
                id=t.id,
                name=t.name,
                code=t.code,
                column_count=len(t.columns),
                module=None,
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


# 全局单例
store = ModelStore()

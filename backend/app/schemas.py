"""PDM Viewer 标准化数据模型 (Pydantic v2)"""

from __future__ import annotations

from typing import Optional
from pydantic import BaseModel, ConfigDict


class Summary(BaseModel):
    tables: int = 0
    columns: int = 0
    references: int = 0
    views: int = 0


class UploadResponse(BaseModel):
    model_config = ConfigDict(protected_namespaces=())
    model_id: str
    name: str
    code: str
    dbms: str
    summary: Summary


class ColumnSchema(BaseModel):
    id: str
    name: str
    code: str
    data_type: str
    length: Optional[int] = None
    nullable: bool = True
    is_pk: bool = False
    comment: Optional[str] = None


class IndexSchema(BaseModel):
    id: str
    name: str
    code: str
    columns: list[str] = []
    unique: bool = False


class JoinMapping(BaseModel):
    column: str
    target_column: str


class ReferenceOut(BaseModel):
    """外键引用 — 当前表引用其他表"""
    id: str
    name: str
    target_table: str
    target_table_id: str
    joins: list[JoinMapping] = []


class ReferenceIn(BaseModel):
    """被其他表引用"""
    id: str
    name: str
    source_table: str
    source_table_id: str
    joins: list[JoinMapping] = []


class TableListItem(BaseModel):
    id: str
    name: str
    code: str
    comment: Optional[str] = None
    module: Optional[str] = None
    column_count: int = 0


class TableDetail(BaseModel):
    id: str
    name: str
    code: str
    comment: Optional[str] = None
    module: Optional[str] = None
    columns: list[ColumnSchema] = []
    indexes: list[IndexSchema] = []
    references_out: list[ReferenceOut] = []
    references_in: list[ReferenceIn] = []


class ModelListItem(BaseModel):
    """模型列表项（/api/v1/models 列表用，不含表明细）"""
    id: str
    name: str
    code: str
    dbms: str
    created_at: str
    summary: Summary


class ModelDetail(BaseModel):
    id: str
    name: str
    code: str
    dbms: str
    created_at: str
    summary: Summary
    tables: list[TableListItem] = []


class GraphNode(BaseModel):
    id: str
    name: str
    code: str
    column_count: int = 0
    module: Optional[str] = None


class GraphEdge(BaseModel):
    id: str
    source: str  # parent table id (外键所在表)
    target: str  # child table id (被引用表)
    source_column: str
    target_column: str
    label: str = ""


class ERGraph(BaseModel):
    nodes: list[GraphNode] = []
    edges: list[GraphEdge] = []


class SearchHitColumn(BaseModel):
    code: str
    name: str
    data_type: Optional[str] = None
    comment: Optional[str] = None


class SearchTableResult(BaseModel):
    """搜索结果：表 + 命中列明细"""
    id: str
    name: str
    code: str
    comment: Optional[str] = None
    module: Optional[str] = None
    column_count: int = 0
    hit_columns: list[SearchHitColumn] = []
    hit_reason: str  # 'table' | 'column' | 'both' — 用于排序兼容
    hit_types: list[str] = []  # 命中维度：['表','字段','类型','注释'] 的子集，按此固定顺序输出

"""PDM Viewer 标准化数据模型 (Pydantic v2)"""

from __future__ import annotations

from typing import Literal, Optional
from pydantic import BaseModel, ConfigDict, Field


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
    precision: Optional[int] = None
    scale: Optional[int] = None
    declared_mandatory: bool = False
    nullable: bool = True
    is_pk: bool = False
    comment: Optional[str] = None
    has_notes: bool = False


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
    module_id: Optional[str] = None
    column_count: int = 0
    notes_count: int = 0


class TableDetail(BaseModel):
    id: str
    name: str
    code: str
    comment: Optional[str] = None
    module: Optional[str] = None
    module_id: Optional[str] = None
    columns: list[ColumnSchema] = []
    indexes: list[IndexSchema] = []
    primary_key_column_ids: list[str] = []
    references_out: list[ReferenceOut] = []
    references_in: list[ReferenceIn] = []
    notes_count: int = 0


class ModelListItem(BaseModel):
    """模型列表项（/api/v1/models 列表用，不含表明细）"""
    id: str
    name: str
    code: str
    dbms: str
    created_at: str
    summary: Summary


class ModuleSchema(BaseModel):
    id: str
    name: str
    code: str
    parent_id: Optional[str] = None
    path: str
    table_count: int = 0  # Includes descendants.
    direct_table_count: int = 0
    diagram_note_count: int = 0


class DiagramSchema(BaseModel):
    id: str
    name: str
    module_id: Optional[str] = None
    note_count: int = 0
    physical: bool = True


class ObjectNotes(BaseModel):
    id: str
    name: str
    code: str
    comment: Optional[str] = None
    description: str = ""
    annotation: str = ""
    warnings: list[str] = []


class ColumnNotesSummary(BaseModel):
    id: str
    name: str
    code: str
    has_notes: bool = False


class TableNotes(BaseModel):
    table: ObjectNotes
    columns: list[ColumnNotesSummary] = []


class DiagramNoteSummary(BaseModel):
    id: str
    name: str
    preview: str
    diagram_id: Optional[str] = None
    module_id: Optional[str] = None
    table_ids: list[str] = []
    warnings: list[str] = []


class DiagramNoteDetail(DiagramNoteSummary):
    text: str


class DiagramNotesPage(BaseModel):
    items: list[DiagramNoteSummary]
    total: int
    offset: int
    limit: int


class ModelDetail(BaseModel):
    id: str
    name: str
    code: str
    dbms: str
    created_at: str
    summary: Summary
    tables: list[TableListItem] = []
    modules: list[ModuleSchema] = []
    diagrams: list[DiagramSchema] = []
    diagram_note_count: int = 0


class GraphNode(BaseModel):
    id: str
    name: str
    code: str
    column_count: int = 0
    module: Optional[str] = None
    module_id: Optional[str] = None
    notes_count: int = 0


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
    module_id: Optional[str] = None
    column_count: int = 0
    hit_columns: list[SearchHitColumn] = []
    hit_reason: str  # 'table' | 'column' | 'both' — 用于排序兼容
    hit_types: list[str] = []  # 命中维度：['表','字段','类型','注释'] 的子集，按此固定顺序输出


class ExportOptions(BaseModel):
    model_config = ConfigDict(extra="forbid")
    format: Literal["xlsx", "csv", "md", "json", "sql"] = "xlsx"
    scope: Literal["all", "module", "tables"] = "all"
    module_id: Optional[str] = None  # Empty string selects root tables.
    include_descendants: bool = True
    table_ids: list[str] = Field(default_factory=list)
    dialect: Literal["mysql", "postgresql", "oracle", "sqlserver", "sqlite"] = "mysql"
    foreign_keys: Literal["internal", "preserve", "expand"] = "internal"
    include_drop: bool = False


class ExportPreview(BaseModel):
    scope_label: str
    summary: Summary
    requested_table_count: int
    added_table_ids: list[str]
    tables: list[TableListItem]
    internal_references: int
    external_references: int
    external_dependencies: list[TableListItem]
    external_tables: list[TableListItem]
    warnings: list[str]
    preview_token: str


class ExportDownloadRequest(ExportOptions):
    preview_token: str = Field(min_length=1)

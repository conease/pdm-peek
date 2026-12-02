"""PDM 文件解析引擎 — 解析 PowerDesigner .pdm (XML) 为标准化数据模型"""

from __future__ import annotations

import logging
import hashlib
import json
import re
import uuid
from dataclasses import dataclass, field
from typing import Optional
from lxml import etree

logger = logging.getLogger(__name__)


@dataclass
class ParsedColumn:
    id: str
    name: str
    code: str
    data_type: str = ""
    length: Optional[int] = None
    mandatory: bool = False
    comment: Optional[str] = None
    description: Optional[str] = None
    annotation: Optional[str] = None
    precision: Optional[int] = None
    scale: Optional[int] = None
    declared_mandatory: bool = False

    @property
    def has_notes(self) -> bool:
        return bool(self.description or self.annotation)


@dataclass
class ParsedIndex:
    id: str
    name: str
    code: str
    column_ids: list[str] = field(default_factory=list)
    unique: bool = False


@dataclass
class ParsedTable:
    id: str
    name: str
    code: str
    comment: Optional[str] = None
    columns: list[ParsedColumn] = field(default_factory=list)
    indexes: list[ParsedIndex] = field(default_factory=list)
    pk_column_ids: list[str] = field(default_factory=list)
    module_id: Optional[str] = None
    description: Optional[str] = None
    annotation: Optional[str] = None
    keys: list[ParsedIndex] = field(default_factory=list)
    primary_key_id: Optional[str] = None

    @property
    def notes_count(self) -> int:
        return sum(bool(text) for text in (self.description, self.annotation)) + sum(
            bool(c.description) + bool(c.annotation) for c in self.columns)


@dataclass
class ParsedDiagram:
    id: str
    name: str
    module_id: Optional[str] = None
    physical: bool = True


@dataclass
class ParsedDiagramNote:
    id: str  # A symbol placement, not a table or foreign-key id.
    name: str
    text: str
    diagram_id: Optional[str] = None
    module_id: Optional[str] = None
    table_ids: list[str] = field(default_factory=list)
    source_rect: Optional[str] = None


@dataclass
class ParsedModule:
    id: str
    name: str
    code: str
    parent_id: Optional[str] = None
    path: str = ""


@dataclass
class ParsedJoin:
    column1_id: str  # child table column (FK)
    column2_id: str  # parent table column (PK)


@dataclass
class ParsedReference:
    id: str
    name: str
    code: str
    parent_table_id: str  # 被引用的表 (PK side)
    child_table_id: str   # 外键所在表 (FK side)
    joins: list[ParsedJoin] = field(default_factory=list)
    parent_key_id: Optional[str] = None


@dataclass
class ParsedModel:
    id: str
    name: str
    code: str
    dbms: str
    tables: dict[str, ParsedTable] = field(default_factory=dict)
    references: list[ParsedReference] = field(default_factory=list)
    modules: dict[str, ParsedModule] = field(default_factory=dict)
    diagrams: dict[str, ParsedDiagram] = field(default_factory=dict)
    diagram_notes: dict[str, ParsedDiagramNote] = field(default_factory=dict)


def _get_attr(elem, tag: str) -> Optional[str]:
    """获取子元素文本 (带命名空间前缀)"""
    child = elem.find(f"{{attribute}}{tag}")
    if child is not None and child.text:
        return child.text.strip()
    return None


def _get_ref(elem, tag: str) -> Optional[str]:
    """获取 Ref 属性"""
    child = elem.find(f"{{collection}}{tag}")
    if child is not None:
        obj = child.find(f"{{object}}Table") if tag in ("Object1", "Object2") else child.find(f"{{object}}Column") if tag == "Key.Columns" else None
        if obj is not None:
            return obj.get("Ref")
        # 也查找其他对象类型
        for obj in child:
            ref = obj.get("Ref")
            if ref:
                return ref
    return None


def _get_collection_children(elem, tag: str):
    """获取集合下的所有对象子元素"""
    container = elem.find(f"{{collection}}{tag}")
    if container is None:
        return []
    return [child for child in container]


def _get_ref_id(parent_elem, coll_tag: str, obj_tag: str = "Column") -> Optional[str]:
    """从 c:Tag/o:Tag 结构中获取 Ref"""
    container = parent_elem.find(f"{{collection}}{coll_tag}")
    if container is None:
        return None
    obj = container.find(f"{{object}}{obj_tag}")
    if obj is not None:
        return obj.get("Ref")
    return None


def _get_all_refs(parent_elem, coll_tag: str, obj_tag: str = "Column") -> list[str]:
    """从 c:Tag 下获取所有 o:Tag 的 Ref"""
    container = parent_elem.find(f"{{collection}}{coll_tag}")
    if container is None:
        return []
    refs = []
    for obj in container.findall(f"{{object}}{obj_tag}"):
        ref = obj.get("Ref")
        if ref:
            refs.append(ref)
    return refs


def read_pdm_xml(file_bytes: bytes):
    parser = etree.XMLParser(resolve_entities=False, no_network=True, strip_cdata=False)
    root = etree.fromstring(file_bytes, parser)
    if root.getroottree().docinfo.doctype:
        raise ValueError("不支持带有 DTD 的 PDM 文件")
    return root


def find_model_element(tree):
    root_object = tree.find(".//{object}RootObject")
    if root_object is not None:
        return root_object.find("{collection}Children/{object}Model")
    return tree.find(".//{object}Model")


def parse_pdm(file_bytes: bytes) -> ParsedModel:
    """解析 PDM 文件内容，返回标准化数据模型

    PowerDesigner PDM 使用命名空间: a=attribute, c=collection, o=object

    典型结构（简化）：
      <Model ...>
        <o:RootObject Id="...">
          <c:Children>
            <!-- 简单 PDM: 表直接挂在 o:Model 下的 c:Tables -->
            <o:Model Id="M1">
              <c:Tables><o:Table>...</o:Table></c:Tables>
              <c:References>...</c:References>
            </o:Model>

            <!-- 复杂 PDM: 使用 Package 嵌套组织表, Tables/References 分散在每个 o:Package 内 -->
            <o:Package Id="P1">
              <c:Packages>
                <o:Package Id="P2">
                  <c:Tables><o:Table>...</o:Table></c:Tables>
                  <c:References>...</c:References>
                </o:Package>
              </c:Packages>
              <c:Tables>...</c:Tables>
              <c:References>...</c:References>
            </o:Package>
          </c:Children>
        </o:RootObject>
      </Model>

    所以表 / 引用关系必须递归查找, 而不是只读根 Model 的直接子集合.
    """
    # PowerDesigner PDM 使用命名空间: a=attribute, c=collection, o=object
    return parse_pdm_tree(read_pdm_xml(file_bytes))


def parse_pdm_tree(tree) -> ParsedModel:
    # 查找根 Model 对象
    # 结构: Model > o:RootObject > c:Children > o:Model
    model_elem = find_model_element(tree)

    if model_elem is None:
        raise ValueError("无法在 PDM 文件中找到 Model 对象")

    model_id = model_elem.get("Id", str(uuid.uuid4()))
    model_name = _get_attr(model_elem, "Name") or "Untitled"
    model_code = _get_attr(model_elem, "Code") or "Untitled"
    model_dbms = _get_attr(model_elem, "DBMS") or ""

    # 如果 DBMS 是 Ref，查找实际名称
    dbms_container = model_elem.find("{collection}DBMS")
    if dbms_container is not None:
        for dbms_obj in dbms_container:
            dbms_name = _get_attr(dbms_obj, "Name")
            if dbms_name:
                model_dbms = dbms_name
                break

    model = ParsedModel(
        id=model_id,
        name=model_name,
        code=model_code,
        dbms=model_dbms,
    )

    # Keep package identity separate from its display name: sibling packages may share names.
    # XML document order visits parents first, including packages beside the root Model.
    package_ids: dict[etree._Element, str] = {}
    for package_elem in tree.findall(".//{object}Package"):
        parent = package_elem.getparent()
        if (parent is None or parent.tag not in ("{collection}Packages", "{collection}Children")
                or package_elem.get("Ref")):
            continue
        package_id = package_elem.get("Id") or str(uuid.uuid4())
        if package_id in model.modules:
            continue
        parent_id = next((package_ids[a] for a in package_elem.iterancestors() if a in package_ids), None)
        name = _get_attr(package_elem, "Name") or _get_attr(package_elem, "Code") or "未命名模块"
        code = _get_attr(package_elem, "Code") or ""
        path = f"{model.modules[parent_id].path} / {name}" if parent_id else name
        model.modules[package_id] = ParsedModule(package_id, name, code, parent_id, path)
        package_ids[package_elem] = package_id

    # 解析表: 递归查找整棵 XML 里所有 {object}Table（处理 Package 嵌套、多 Model 场景）
    #
    # 关键过滤: PDM XML 里有两种 "o:Table":
    #   (A) 真实表定义: 父节点是 c:Tables (在 o:Model 或 o:Package 下) — 这是我们要的
    #   (B) 引用占位符:   父节点是 c:Object1/c:Object2 (在 o:Reference 里) 或 c:PrimaryKey 等 — Ref 指向 (A)，本身不是真表
    # 不加过滤会把 Ref 占位符也解析成"空列空名的表"，导致 tables 计数虚高（sample.pdm 里 13 个 o:Table，实际只有 5 张真表）。
    seen_table_ids: set[str] = set()
    for table_elem in tree.findall(".//{object}Table"):
        parent = table_elem.getparent()
        if parent is None or parent.tag != "{collection}Tables" or table_elem.get("Ref"):
            continue
        table = _parse_table(table_elem)
        if not table.code and not table.name:
            # 双重保险: c:Tables 下的表至少要有 Code/Name 之一
            logger.debug("跳过无 Name/Code 的疑似无效 Table, Id=%s", table.id)
            continue
        if table.id in seen_table_ids:
            continue
        seen_table_ids.add(table.id)
        table.module_id = next((package_ids[a] for a in table_elem.iterancestors() if a in package_ids), None)
        model.tables[table.id] = table

    # 解析引用关系: 同理取父节点是 c:References 的 o:Reference
    # (防止 c:Joins/o:ReferenceJoin 之类的子节点未来被误匹配)
    seen_ref_ids: set[str] = set()
    orphan_refs = 0
    for ref_elem in tree.findall(".//{object}Reference"):
        parent = ref_elem.getparent()
        if parent is None or parent.tag != "{collection}References":
            continue
        ref = _parse_reference(ref_elem)
        if not ref or ref.id in seen_ref_ids:
            continue
        seen_ref_ids.add(ref.id)
        # 防止脏数据 / 跨 Package 引用而解析漏表导致的空引用
        if ref.parent_table_id in model.tables and ref.child_table_id in model.tables:
            model.references.append(ref)
        else:
            orphan_refs += 1

    if orphan_refs:
        logger.warning(
            "PDM 中有 %d 条引用关系的父/子表未被解析到（可能是漏解析或跨文件引用），已跳过",
            orphan_refs,
        )
    _parse_diagram_notes(tree, model, package_ids)
    logger.info(
        "PDM 解析完成: tables=%d, columns=%d, references=%d, dbms=%s",
        len(model.tables),
        sum(len(t.columns) for t in model.tables.values()),
        len(model.references),
        model.dbms,
    )

    return model


def _parse_table(table_elem) -> ParsedTable:
    """解析单个表元素"""
    table_id = table_elem.get("Id", str(uuid.uuid4()))
    name = _get_attr(table_elem, "Name") or ""
    code = _get_attr(table_elem, "Code") or ""
    comment = _get_attr(table_elem, "Comment")

    table = ParsedTable(id=table_id, name=name, code=code, comment=comment,
                        description=_get_attr(table_elem, "Description"),
                        annotation=_get_attr(table_elem, "Annotation"))

    # 解析列
    cols_container = table_elem.find("{collection}Columns")
    if cols_container is not None:
        for col_elem in cols_container.findall("{object}Column"):
            col = _parse_column(col_elem)
            table.columns.append(col)

    # 解析索引/键
    keys_container = table_elem.find("{collection}Keys")
    pk_container = table_elem.find("{collection}PrimaryKey")

    # 确定主键列
    pk_key_ref = None
    if pk_container is not None:
        key_obj = pk_container.find("{object}Key")
        if key_obj is not None:
            pk_key_ref = key_obj.get("Ref")

    table.primary_key_id = pk_key_ref
    # 解析键
    if keys_container is not None:
        for key_elem in keys_container.findall("{object}Key"):
            idx = _parse_key(key_elem, table)
            table.keys.append(idx)
            table.indexes.append(idx)
            if pk_key_ref and key_elem.get("Id") == pk_key_ref:
                table.pk_column_ids = idx.column_ids

    for index in table_elem.findall("{collection}Indexes/{object}Index"):
        columns = _get_all_refs(index, "Index.Columns")
        for entry in index.findall("{collection}IndexColumns/{object}IndexColumn"):
            col_id = _get_ref_id(entry, "Column") or _get_ref_id(entry, "Object")
            if col_id:
                columns.append(col_id)
        table.indexes.append(ParsedIndex(
            index.get("Id") or str(uuid.uuid4()), _get_attr(index, "Name") or "",
            _get_attr(index, "Code") or "", columns,
            (_get_attr(index, "Unique") or _get_attr(index, "Index.Unique")) == "1",
        ))

    # 标记主键列
    pk_id_set = set(table.pk_column_ids)
    for col in table.columns:
        if col.id in pk_id_set:
            col.mandatory = True  # PK 列默认 NOT NULL

    return table


def _parse_column(col_elem) -> ParsedColumn:
    """解析单个列元素"""
    col_id = col_elem.get("Id", str(uuid.uuid4()))
    name = _get_attr(col_elem, "Name") or ""
    code = _get_attr(col_elem, "Code") or ""
    data_type = _get_attr(col_elem, "DataType") or ""
    comment = _get_attr(col_elem, "Comment")

    mandatory_str = _get_attr(col_elem, "Column.Mandatory") or _get_attr(col_elem, "Mandatory")
    mandatory = mandatory_str == "1"
    length, precision, scale = column_dimensions(col_elem)

    return ParsedColumn(
        id=col_id,
        name=name,
        code=code,
        data_type=data_type,
        length=length,
        precision=precision,
        scale=scale,
        mandatory=mandatory,
        declared_mandatory=mandatory,
        comment=comment,
        description=_get_attr(col_elem, "Description"),
        annotation=_get_attr(col_elem, "Annotation"),
    )


DECIMAL_TYPE = re.compile(
    r"(?i)^(?:decimal|numeric|dec|number|fixed)\s*(?:\(\s*(\d+)\s*(?:,\s*(\d+)\s*)?\))?"
    r"(?:\s+(?:signed|unsigned|zerofill)(?:\s+zerofill)?)?$"
)


def column_dimensions(elem):
    length_text = _get_attr(elem, "Length")
    length = int(length_text) if length_text else None
    match = DECIMAL_TYPE.fullmatch(_get_attr(elem, "DataType") or "")
    if not match:
        return length, None, None
    scale_text = _get_attr(elem, "Precision")
    digits, scale = match.groups()
    return None, length if length is not None else (int(digits) if digits else None), (
        int(scale_text) if scale_text else (int(scale) if scale else None)
    )


def _parse_key(key_elem, table: ParsedTable) -> ParsedIndex:
    """解析键/索引元素"""
    key_id = key_elem.get("Id", str(uuid.uuid4()))
    name = _get_attr(key_elem, "Name") or ""
    code = _get_attr(key_elem, "Code") or name

    column_ids = _get_all_refs(key_elem, "Key.Columns", "Column")

    return ParsedIndex(
        id=key_id,
        name=name,
        code=code,
        column_ids=column_ids,
        unique=True,  # Key 默认唯一
    )


def _parse_reference(ref_elem) -> Optional[ParsedReference]:
    """解析外键引用关系"""
    ref_id = ref_elem.get("Id", str(uuid.uuid4()))
    name = _get_attr(ref_elem, "Name") or ""
    code = _get_attr(ref_elem, "Code") or name

    # Object1 = parent table (被引用表, PK side)
    # Object2 = child table (外键所在表, FK side)
    parent_table_id = _get_ref_id(ref_elem, "ParentTable", "Table") or _get_ref_id(ref_elem, "Object1", "Table")
    child_table_id = _get_ref_id(ref_elem, "ChildTable", "Table") or _get_ref_id(ref_elem, "Object2", "Table")
    native = _get_ref_id(ref_elem, "ParentTable", "Table") is not None

    if not parent_table_id or not child_table_id:
        return None

    # 解析 Joins
    joins: list[ParsedJoin] = []
    joins_container = ref_elem.find("{collection}Joins")
    if joins_container is not None:
        for join_elem in joins_container.findall("{object}ReferenceJoin"):
            # PowerDesigner uses parent first. The bundled legacy format uses child first.
            col1_id = _get_ref_id(join_elem, "Object2" if native else "Object1", "Column")
            col2_id = _get_ref_id(join_elem, "Object1" if native else "Object2", "Column")
            if col1_id and col2_id:
                joins.append(ParsedJoin(column1_id=col1_id, column2_id=col2_id))

    return ParsedReference(
        id=ref_id,
        name=name,
        code=code,
        parent_table_id=parent_table_id,
        child_table_id=child_table_id,
        joins=joins,
        parent_key_id=_get_ref_id(ref_elem, "ParentKey", "Key"),
    )


def _parse_diagram_notes(tree, model: ParsedModel, package_ids: dict) -> None:
    """Read text-symbol placements and explicit symbol links without inferring spatial ownership."""
    definitions = {e.get("Id"): e for e in tree.iter()
                   if isinstance(e.tag, str) and e.tag.startswith("{object}")
                   and (e.tag.endswith(("Symbol", "Diagram")) or e.tag in ("{object}Note", "{object}Text"))
                   and e.get("Id") and not e.get("Ref")}
    diagram_elements = {}
    for object_id, elem in definitions.items():
        if not elem.tag.removeprefix("{object}").endswith("Diagram"):
            continue
        module_id = next((package_ids[a] for a in elem.iterancestors() if a in package_ids), None)
        model.diagrams[object_id] = ParsedDiagram(
            object_id, _get_attr(elem, "Name") or _get_attr(elem, "Code") or "未命名图", module_id,
            elem.tag == "{object}PhysicalDiagram")
        diagram_elements[elem] = object_id

    def refs(elem, collection):
        container = elem.find(f"{{collection}}{collection}")
        return [e.get("Ref") for e in container if e.get("Ref")] if container is not None else []

    def owner(elem):
        diagram_id = next((diagram_elements[a] for a in elem.iterancestors() if a in diagram_elements), None)
        module_id = next((package_ids[a] for a in elem.iterancestors() if a in package_ids), None)
        return diagram_id, module_id

    column_tables = {c.id: t.id for t in model.tables.values() for c in t.columns}
    symbol_tables = {}
    for object_id, elem in definitions.items():
        if elem.tag.endswith("Symbol"):
            symbol_tables[object_id] = {
                ref if ref in model.tables else column_tables[ref]
                for ref in refs(elem, "Object") if ref in model.tables or ref in column_tables}

    note_tags = {"{object}TextSymbol", "{object}NoteSymbol"}
    # Referenced free symbols can be placed on multiple diagrams; retain each placement.
    referenced = {e.get("Ref") for e in tree.iter() if e.tag in note_tags and e.get("Ref")}
    placements = {}
    for elem in tree.iter():
        if elem.tag not in note_tags:
            continue
        source_id = elem.get("Ref") or elem.get("Id")
        source = definitions.get(source_id)
        if source is None:
            continue
        diagram_id, module_id = owner(elem)
        if not diagram_id and not elem.get("Ref") and source_id in referenced:
            continue
        object_sources = [definitions[r] for r in refs(source, "Object") if r in definitions]
        text = _get_attr(source, "Text")
        if not text:
            for obj in object_sources:
                if obj.tag in ("{object}Note", "{object}Text"):
                    text = _get_attr(obj, "Text") or _get_attr(obj, "Description") or _get_attr(obj, "Comment")
                    if text:
                        break
        if not text:
            continue
        identity = json.dumps([diagram_id, source_id], ensure_ascii=False).encode()
        note_id = "note-" + hashlib.sha256(identity).hexdigest()[:24]
        linked_tables = symbol_tables.get(source_id, set()).copy()
        model.diagram_notes[note_id] = ParsedDiagramNote(
            id=note_id, name=_get_attr(source, "Name") or "图上便签", text=text,
            diagram_id=diagram_id, module_id=module_id, table_ids=sorted(linked_tables),
            source_rect=_get_attr(source, "Rect"))
        placements[(diagram_id, source_id)] = note_id

    for elem in definitions.values():
        if not elem.tag.endswith("Symbol"):
            continue
        diagram_id, _ = owner(elem)
        sources = refs(elem, "SourceSymbol")
        targets = refs(elem, "DestinationSymbol")
        for note_symbols, table_symbols in ((sources, targets), (targets, sources)):
            for source_id in note_symbols:
                note_id = placements.get((diagram_id, source_id))
                if not note_id:
                    continue
                note = model.diagram_notes[note_id]
                table_ids = set(note.table_ids)
                for target_id in table_symbols:
                    table_ids.update(symbol_tables.get(target_id, set()))
                note.table_ids = sorted(table_ids)

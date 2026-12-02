"""Edit PowerDesigner XML in place, preserving objects outside the requested change."""

from __future__ import annotations

import re
import uuid
from collections import Counter, defaultdict, deque
from typing import Annotated, Literal

from lxml import etree
from pydantic import BaseModel, Field

from .pdm_parser import (
    DECIMAL_TYPE, _get_all_refs, _get_attr, _get_ref_id, _parse_reference,
    column_dimensions, find_model_element, parse_pdm_tree, read_pdm_xml,
)

A, C, O = "{attribute}", "{collection}", "{object}"
TEXT_TYPES = {"char", "varchar", "nchar", "nvarchar", "binary", "varbinary"}
TYPE_WITH_LENGTH = re.compile(r"(?i)^(\w+)\s*(?:\(\s*(\d+)\s*\))?$")
INTEGER_TYPES = {"tinyint", "smallint", "mediumint", "int", "bigint"}
INTEGER_TYPE = re.compile(r"(?i)^(tinyint|smallint|mediumint|int|integer|bigint)\s*(?:\(\s*(\d+)\s*\))?(\s+(?:unsigned|signed|zerofill)(?:\s+zerofill)?)?$")
Dimension = Annotated[int, Field(ge=0)]


class NamedEdit(BaseModel):
    name: str
    code: str
    comment: str | None = ""


class ColumnEdit(NamedEdit):
    id: str
    data_type: str
    length: Dimension | None = None
    precision: Dimension | None = None
    scale: Dimension | None = None
    mandatory: bool = False


class SaveTable(NamedEdit):
    kind: Literal["save_table"]
    table_id: str | None = None
    module_id: str | None = None
    diagram_id: str | None = None
    columns: list[ColumnEdit]
    primary_key: list[str]


class SaveReference(NamedEdit):
    kind: Literal["save_reference"]
    reference_id: str | None = None
    parent_table_id: str
    child_table_id: str
    parent_key_id: str
    child_columns: list[str]
    diagram_id: str | None = None
    comment: str | None = None


class DeleteObject(BaseModel):
    kind: Literal["delete"]
    object_type: Literal["Table", "Reference"]
    id: str


Edit = Annotated[SaveTable | SaveReference | DeleteObject, Field(discriminator="kind")]


def local(element):
    return etree.QName(element).localname


def owner(element, tag):
    return next(element.iterancestors(O + tag), None)


def collection(element, tag):
    node = element.find(C + tag)
    return node if node is not None else etree.SubElement(element, C + tag)


def put(element, tag, value):
    node = element.find(A + tag)
    if value is None or value == "":
        if node is not None:
            element.remove(node)
        return
    if node is None:
        node = etree.Element(A + tag)
        first_collection = next((e for e in element if isinstance(e.tag, str) and e.tag.startswith(C)), None)
        if first_collection is None:
            element.append(node)
        else:
            first_collection.addprevious(node)
    node.text = str(value)


def set_ref(element, group, tag, target):
    parent = collection(element, group)
    node = parent.find(O + tag)
    if node is None:
        node = etree.SubElement(parent, O + tag)
    node.set("Ref", target)


def named(element, change, siblings):
    for tag, value in (("Name", change.name), ("Code", change.code), ("Comment", change.comment)):
        old = _get_attr(element, tag) or ""
        if value is None or value == old:
            continue
        if tag != "Comment" and not value.strip():
            raise ValueError(f"{tag} 不能为空")
        if tag == "Code" and any(
            sibling is not element and (_get_attr(sibling, "Code") or "").casefold() == value.strip().casefold()
            for sibling in siblings
        ):
            raise ValueError(f"代码 {value} 已存在")
        put(element, tag, value if tag == "Comment" else value.strip())


def require_name(change):
    if not change.name.strip() or not change.code.strip():
        raise ValueError("名称和代码不能为空")


def type_spec(raw, length, precision, scale, mysql):
    raw = raw.strip()
    if not raw:
        raise ValueError("请选择或输入数据类型")
    decimal = DECIMAL_TYPE.fullmatch(raw)
    if decimal:
        digits, decimals = decimal.groups()
        if digits and precision is not None and int(digits) != precision:
            raise ValueError("类型中的总位数与精度设置不一致")
        if decimals and scale is not None and int(decimals) != scale:
            raise ValueError("类型中的小数位数与设置不一致")
        precision = precision if precision is not None else (int(digits) if digits else None)
        scale = scale if scale is not None else (int(decimals) if decimals else None)
        if (length is not None or (precision is not None and precision < 1)
                or (scale is not None and (precision is None or scale > precision))
                or (mysql and ((precision or 0) > 65 or (scale or 0) > 30))):
            raise ValueError("请填写有效的小数总位数和小数位数")
        if precision is not None:
            base = re.match(r"\w+", raw).group()
            suffix = re.sub(r"^\w+\s*(?:\([^)]*\))?", "", raw).strip()
            raw = f"{base}({precision}{f',{scale}' if scale is not None else ''})"
            if suffix:
                raw += " " + suffix
        return raw, precision, scale

    simple = TYPE_WITH_LENGTH.fullmatch(raw)
    base = simple[1].lower() if simple else ""
    if precision is not None or scale is not None:
        raise ValueError("当前类型不适用小数总位数或小数位数")
    if base in TEXT_TYPES:
        inline = int(simple[2]) if simple[2] else None
        if inline is not None and length is not None and inline != length:
            raise ValueError("类型中的长度与长度设置不一致")
        length = inline if inline is not None else length
        if length == 0 or (mysql and length is None and base in {"varchar", "nvarchar", "varbinary"}):
            raise ValueError("请填写有效的长度")
        if length is not None:
            raw = f"{simple[1]}({length})"
    elif mysql and (integer := INTEGER_TYPE.fullmatch(raw)):
        keyword, inline_text, suffix = integer.groups()
        inline = int(inline_text) if inline_text else None
        if inline is not None and length is not None and inline != length:
            raise ValueError("类型中的长度与长度设置不一致")
        length = length if length is not None else inline
        if length == 0:
            raise ValueError("请填写有效的长度")
        if length is not None:
            raw = f"{keyword}({length}){suffix or ''}"
    elif length is not None and length < 1:
        raise ValueError("请填写有效的长度")
    elif length is not None:
        raise ValueError("当前类型不适用单独的长度设置，请在数据类型中填写完整声明")
    elif not simple and (keyword := re.match(r"\w+", raw)) and keyword[0].lower() in {
        "decimal", "numeric", "dec", "number", "fixed", *TEXT_TYPES,
    }:
        raise ValueError("数据类型的长度或精度声明无效")
    return raw, length, None


def column_type(element, mysql):
    raw = (_get_attr(element, "DataType") or "").lower()
    length, precision, scale = column_dimensions(element)
    raw = re.sub(r"\s*([(),])\s*", r"\1", " ".join(raw.split()))
    base = re.match(r"\w+", raw)
    if base is None:
        return ()
    base = base[0]
    aliases = {"integer": "int", "dec": "decimal", "numeric": "decimal", "fixed": "decimal"}
    canonical = aliases.get(base, base) if mysql else base
    if mysql and canonical in INTEGER_TYPES:
        tail = re.sub(r"^\(\d+\)", "", raw[len(base):])
        return canonical, "unsigned" in tail or "zerofill" in tail
    if DECIMAL_TYPE.fullmatch(raw):
        return canonical, precision or 10, scale or 0, "unsigned" in raw or "zerofill" in raw
    if base in TEXT_TYPES:
        # MySQL allows different lengths for compatible string types.
        return canonical, None if mysql else length or raw
    return (canonical + raw[len(base):],)


def rect(element):
    raw = _get_attr(element, "Rect") or ""
    coords = re.findall(r"-?\d+", raw)
    if len(coords) == 4:
        x1, y1, x2, y2 = map(int, coords)
        return min(x1, x2), min(y1, y2), max(x1, x2), max(y1, y2)
    return None


def pair_text(points):
    return "(" + ",".join(f"({x},{y})" for x, y in points) + ")"


class PdmEditor:
    def __init__(self, content: bytes, seed: str):
        self.content = content
        self.root = read_pdm_xml(content)
        self.model = find_model_element(self.root)
        if self.model is None:
            raise ValueError("无法在 PDM 文件中找到 Model 对象")
        self.seed = seed
        self.nodes = {}
        self.incoming = defaultdict(list)
        for node in self.root.iter():
            if not isinstance(node.tag, str):
                continue
            if object_id := node.get("Id"):
                if object_id in self.nodes:
                    raise ValueError(f"模型中有重复的 XML 对象标识 {object_id}")
                self.nodes[object_id] = node
            if target := node.get("Ref"):
                self.incoming[target].append(node)
        self.counter = max((int(key[1:]) for key in self.nodes.keys() | self.incoming.keys()
                            if re.fullmatch(r"o[0-9]+", key)), default=0)
        self.mysql = "mysql" in (
            (_get_attr(self.model, "DBMS") or "") + " ".join(
                _get_attr(node, "Name") or "" for node in self.model.findall(C + "DBMS/*")
            )
        ).lower()
        self.removed = set()
        self.modifying_keys = set()
        self.impacts = []
        self.changed_types = set()

    def get(self, object_id, tag, group=None):
        node = self.nodes.get(object_id)
        if node is None or node.tag != O + tag or (group and node.getparent().tag != C + group):
            raise ValueError(f"找不到 {tag} 对象 {object_id}")
        return node

    def create(self, parent, tag, *, symbol=False):
        self.counter += 1
        object_id = f"o{self.counter}"
        node = etree.SubElement(parent, O + tag, Id=object_id)
        self.nodes[object_id] = node
        if not symbol:
            put(node, "ObjectID", str(uuid.uuid5(uuid.NAMESPACE_URL, self.seed + "/" + object_id)).upper())
        return node

    def describe(self, node):
        path = []
        for item in reversed(list(node.iterancestors())):
            if item.tag in {O + tag for tag in ("Package", "Table", "PhysicalDiagram")}:
                path.append(_get_attr(item, "Name") or item.get("Id"))
        object_id = node.get("Id") or node.get("Ref")
        name = _get_attr(node, "Code") or _get_attr(node, "Name") or object_id or local(node)
        if object_id and object_id != name:
            name = f"{name} [{object_id}]"
        kind = {
            "Table": "表", "Column": "字段", "Reference": "外键", "Key": "键", "Index": "索引",
            "TableSymbol": "表符号", "ReferenceSymbol": "关系线", "LinkSymbol": "连线",
        }.get(local(node), local(node))
        return f"{kind} · {' / '.join([*path, name])}"

    def dependent(self, ref, target):
        group = ref.getparent()
        item = group.getparent() if group is not None else None
        if (item is None or not group.tag.startswith(C) or not item.tag.startswith(O)
                or ref.tag != target.tag):
            return None
        pair = (local(item), local(group))
        if pair in {
            ("Reference", "ParentTable"), ("Reference", "ChildTable"), ("Reference", "ParentKey"),
            ("Reference", "Object1"), ("Reference", "Object2"),
            ("Key", "Key.Columns"), ("Index", "Index.Columns"), ("Index", "IndexColumns"),
            ("IndexColumn", "Column"), ("IndexColumn", "Object"),
            ("TableSymbol", "Object"), ("ColumnSymbol", "Object"), ("ReferenceSymbol", "Object"),
            ("ReferenceSymbol", "SourceSymbol"), ("ReferenceSymbol", "DestinationSymbol"),
            ("LinkSymbol", "SourceSymbol"), ("LinkSymbol", "DestinationSymbol"),
            ("Table", "PrimaryKey"),
            ("PhysicalDiagram", "Symbols"),
        }:
            if pair == ("Table", "PrimaryKey"):
                return None if target in self.modifying_keys else ref
            if pair == ("PhysicalDiagram", "Symbols"):
                return ref if local(target).endswith("Symbol") else None
            if item.tag == O + "IndexColumn":
                return owner(item, "Index")
            return item
        if pair in {("ReferenceJoin", "Object1"), ("ReferenceJoin", "Object2")}:
            return owner(item, "Reference")
        if group.tag == C + "Symbols" and local(item).endswith("Diagram") and local(target).endswith("Symbol"):
            return ref
        return None

    def in_plan(self, node):
        return node in self.removed or any(item in self.removed for item in node.iterancestors())

    def plan(self, roots):
        pending = deque(roots)
        scanned = set()
        unresolved = []
        while pending:
            root = pending.popleft()
            if not self.in_plan(root):
                self.removed.add(root)
                self.impacts.append("删除 " + self.describe(root))
            for node in root.iter():
                if node in scanned or not isinstance(node.tag, str):
                    continue
                scanned.add(node)
                for ref in self.incoming.get(node.get("Id"), ()):
                    if self.in_plan(ref):
                        continue
                    if (node in self.modifying_keys and ref.getparent().tag == C + "PrimaryKey"
                            and ref.getparent().getparent() is owner(node, "Table")):
                        continue
                    dep = self.dependent(ref, node)
                    if dep is None:
                        unresolved.append((node, ref))
                    elif dep not in self.modifying_keys and not self.in_plan(dep):
                        pending.append(dep)

        for node, ref in unresolved:
            if not self.in_plan(ref):
                raise ValueError(f"无法安全处理 {self.describe(node)} 的引用，来源 {self.xml_path(ref)}")

    def xml_path(self, node):
        return " / ".join(
            f"{local(item)}[{item.get('Id')}]" if item.get("Id") else local(item)
            for item in [*reversed(list(node.iterancestors())), node]
        )

    def check_extensions(self):
        targets = set()
        for node in set(self.removed) | self.modifying_keys:
            for item in node.iter():
                if isinstance(item.tag, str):
                    targets.update(filter(None, (item.get("Id"), _get_attr(item, "ObjectID"))))
        if not targets:
            return
        tokens = {value.casefold() for value in targets}
        token_pattern = re.compile(r"[\w-]+")
        for node in self.root.iter():
            if not isinstance(node.tag, str) or self.in_plan(node):
                continue
            values = [value for name, value in node.attrib.items() if name not in ("Ref", "Id")]
            field = local(node).lower()
            if node.text and (
                "extend" in field or field.endswith(("targetid", "guid", "objectref"))
                or not node.tag.startswith((A, C, O))
                or (field == "value" and any("extend" in local(parent).lower() for parent in node.iterancestors()))
            ):
                values.append(node.text)
            for value in values:
                hit = next((part.group() for part in token_pattern.finditer(value) if part.group().casefold() in tokens), None)
                if hit:
                    raise ValueError(f"无法安全处理标识 {hit} 的扩展引用，来源 {self.xml_path(node)}")

    def references(self):
        return self.root.findall(f".//{C}References/{O}Reference[@Id]")

    def key_dependents(self, table, key):
        result = []
        key_id = key.get("Id")
        key_columns = _get_all_refs(key, "Key.Columns")
        primary_id = _get_ref_id(table, "PrimaryKey", "Key")
        for element in self.references():
            ref = _parse_reference(element)
            if not ref or ref.parent_table_id != table.get("Id"):
                continue
            if ref.parent_key_id == key_id or (not ref.parent_key_id and (
                [join.column2_id for join in ref.joins] == key_columns
                or (primary_id == key_id and not ref.joins)
            )):
                result.append(element)
        return result

    def check_changed_key(self, key):
        self.modifying_keys.add(key)
        for ref in self.incoming.get(key.get("Id"), ()):
            if self.in_plan(ref):
                continue
            if ref.getparent().tag == C + "PrimaryKey" and ref.getparent().getparent() is owner(key, "Table"):
                continue
            raise ValueError(f"无法安全更新 {self.describe(key)} 的引用，来源 {self.xml_path(ref)}")

    def save_table(self, change):
        if change.table_id:
            table = self.get(change.table_id, "Table", "Tables")
            if change.diagram_id is not None:
                raise ValueError("只能在新建表时选择物理图")
        else:
            require_name(change)
            package = self.get(change.module_id, "Package") if change.module_id else self.model
            table = self.create(collection(package, "Tables"), "Table")
            diagrams = self.physical_diagrams(change.module_id)
            diagram_id = change.diagram_id or (diagrams[0].get("Id") if len(diagrams) == 1 else None)
            if diagrams and not diagram_id:
                raise ValueError("请选择一张物理图")
            if diagram_id:
                diagram = self.get(diagram_id, "PhysicalDiagram")
                if diagram not in diagrams:
                    raise ValueError("请选择所选模块内的物理图")
                self.add_table_symbol(diagram, table, len(change.columns))

        named(table, change, table.getparent().findall(O + "Table"))
        container = table.find(C + "Columns")
        current = {col.get("Id"): col for col in table.findall(f"{C}Columns/{O}Column[@Id]")}
        submitted = {col.id: col for col in change.columns}
        if not submitted and (not change.table_id or current):
            raise ValueError("PowerDesigner 表至少需要一个字段")
        if len(submitted) != len(change.columns):
            raise ValueError("字段标识重复")
        if len(set(change.primary_key)) != len(change.primary_key) or not set(change.primary_key) <= submitted.keys():
            raise ValueError("主键包含重复或不存在的字段")
        removed_cols = [node for object_id, node in current.items() if object_id not in submitted]
        removed_ids = {col.get("Id") for col in removed_cols}
        for key in table.findall(f"{C}Keys/{O}Key[@Id]"):
            if set(_get_all_refs(key, "Key.Columns")) & removed_ids:
                self.plan(self.key_dependents(table, key))

        primary_id = _get_ref_id(table, "PrimaryKey", "Key")
        pk = self.get(primary_id, "Key", "Keys") if primary_id else None
        old_columns = _get_all_refs(pk, "Key.Columns") if pk is not None else []
        if pk is not None and old_columns != change.primary_key:
            self.impacts.append(f"调整 {self.describe(pk)}")
            self.plan(self.key_dependents(table, pk))
            if change.primary_key:
                self.check_changed_key(pk)
            else:
                self.plan([pk])
        self.plan(removed_cols)
        self.check_extensions()
        self.remove_planned()

        ids = {}
        code_counts = Counter(col.code.strip().casefold() for col in change.columns)
        for position, col in enumerate(change.columns, 1):
            label = f"第 {position} 个字段（{col.code or col.name or col.id}）"
            node = current.get(col.id)
            fresh = node is None
            if fresh:
                if not col.id.startswith("new:"):
                    raise ValueError(f"找不到字段 {col.id}")
                if not col.name.strip() or not col.code.strip():
                    raise ValueError(f"{label} · 名称和代码不能为空")
                if container is None:
                    container = collection(table, "Columns")
                node = self.create(container, "Column")
            if col.code != (_get_attr(node, "Code") or "") and code_counts[col.code.strip().casefold()] > 1:
                raise ValueError(f"{label} · 字段代码 {col.code} 已存在")
            try:
                named(node, col, ())
            except ValueError as exc:
                raise ValueError(f"{label} · {exc}") from exc
            self.update_column(node, col, fresh, col.id in change.primary_key and col.id not in old_columns)
            ids[col.id] = node.get("Id")

        if change.primary_key and old_columns != change.primary_key:
            if pk is None:
                keys = collection(table, "Keys")
                pk = self.create(keys, "Key")
                code = "PK_" + (_get_attr(table, "Code") or "TABLE")[:56]
                used = {(_get_attr(key, "Code") or "").casefold() for key in keys}
                unique_code = code
                suffix = 1
                while unique_code.casefold() in used:
                    unique_code = f"{code}_{suffix}"
                    suffix += 1
                put(pk, "Name", unique_code)
                put(pk, "Code", unique_code)
                set_ref(table, "PrimaryKey", "Key", pk.get("Id"))
            cols = collection(pk, "Key.Columns")
            existing = {node.get("Ref"): node for node in cols.findall(O + "Column[@Ref]")}
            for node in existing.values():
                cols.remove(node)
            for col_id in change.primary_key:
                target = ids[col_id]
                if target in existing:
                    cols.append(existing[target])
                else:
                    etree.SubElement(cols, O + "Column", Ref=target)

    def update_column(self, node, change, fresh, newly_primary):
        label = f"字段 {change.code}"
        raw = _get_attr(node, "DataType") or ""
        before = raw, *column_dimensions(node)
        after = change.data_type, change.length, change.precision, change.scale
        mandatory_tag = "Mandatory" if node.find(A + "Mandatory") is not None and node.find(A + "Column.Mandatory") is None else "Column.Mandatory"
        old_mandatory = _get_attr(node, mandatory_tag) == "1"
        is_mandatory = change.mandatory or newly_primary
        domain = node.find(C + "Domain")
        if domain is not None and (before != after or old_mandatory != is_mandatory):
            target = domain.find(O + "PhysicalDomain")
            if (not raw or target is None or not target.get("Ref") or len(domain) != 1
                    or domain.attrib or set(target.attrib) != {"Ref"} or len(target)):
                raise ValueError(f"{label} 的域属性无法安全拆分，来源 {self.xml_path(domain)}")
            domain_id = target.get("Ref")
            definition = self.nodes.get(domain_id)
            if definition is None or definition.tag != O + "PhysicalDomain":
                raise ValueError(f"{label} 的域定义无法解析，来源 {self.xml_path(domain)}")
            domain_name = _get_attr(definition, "Name") or domain_id
            self.impacts.append(f"解除字段 {change.code} 与域 {domain_name} 的绑定")
            node.remove(domain)
        if before != after or fresh:
            try:
                data_type, length, scale = type_spec(*after, self.mysql)
            except ValueError as exc:
                raise ValueError(f"{label} · {exc}") from exc
            put(node, "DataType", data_type)
            put(node, "Length", length)
            put(node, "Precision", scale)
            self.changed_types.add(node.get("Id"))
        if old_mandatory != is_mandatory:
            put(node, mandatory_tag, "1" if is_mandatory else None)

    def physical_diagrams(self, module_id):
        return [node for node in self.root.findall(f".//{O}PhysicalDiagram[@Id]")
                if ((package := owner(node, "Package")) is not None and package.get("Id") == module_id)
                or (package is None and not module_id)]

    def symbols(self, diagram, tag):
        for place in diagram.findall(f"{C}Symbols/{O}{tag}"):
            node = self.nodes.get(place.get("Ref")) if place.get("Ref") else place
            if node is not None and node.tag == O + tag:
                yield node

    def add_table_symbol(self, diagram, table, column_count):
        occupied = []
        for placement in diagram.findall(f"{C}Symbols/*"):
            symbol = self.nodes.get(placement.get("Ref"), placement)
            if isinstance(symbol.tag, str) and (bounds := rect(symbol)):
                occupied.append(bounds)
        width, height, gap = 12000, max(4000, 2200 + 550 * column_count), 1400
        x = min((bound[0] for bound in occupied), default=0)
        y = max((bound[3] for bound in occupied), default=-gap) + gap
        symbol = self.create(collection(diagram, "Symbols"), "TableSymbol", symbol=True)
        put(symbol, "IconMode", "-1")
        put(symbol, "Rect", pair_text([(x, y), (x + width, y + height)]))
        set_ref(symbol, "Object", "Table", table.get("Id"))

    def save_reference(self, change):
        parent = self.get(change.parent_table_id, "Table", "Tables")
        child = self.get(change.child_table_id, "Table", "Tables")
        key = self.get(change.parent_key_id, "Key", "Keys")
        parent_cols = _get_all_refs(key, "Key.Columns")
        if owner(key, "Table") is not parent or not parent_cols:
            raise ValueError("请选择父表上包含字段的键")
        if len(change.child_columns) != len(parent_cols):
            raise ValueError("请按父键顺序为每个父列选择一个子列")
        if len(set(change.child_columns)) != len(parent_cols):
            raise ValueError("每个父列必须对应不同的子列")
        for p, c in zip(parent_cols, change.child_columns):
            self.check_join(parent, child, p, c)

        if change.reference_id:
            ref = self.get(change.reference_id, "Reference", "References")
            previous = _parse_reference(ref)
            if previous is None or previous.child_table_id != change.child_table_id:
                raise ValueError("无法将已有外键转移到另一个子表")
            if previous.parent_table_id != change.parent_table_id:
                self.plan([node for node in self.nodes.values() if node.tag == O + "ReferenceSymbol"
                           and _get_ref_id(node, "Object", "Reference") == ref.get("Id")])
        else:
            require_name(change)
            # The nearest common package owns cross-package references, as in PowerDesigner.
            parents = set(parent.iterancestors(O + "Package"))
            scope = next((module for module in child.iterancestors(O + "Package") if module in parents), self.model)
            ref = self.create(collection(scope, "References"), "Reference")
            put(ref, "Cardinality", "0..n")

        named(ref, change, self.references())
        legacy = ref.find(C + "Object1") is not None and ref.find(C + "ParentTable") is None
        set_ref(ref, "Object1" if legacy else "ParentTable", "Table", change.parent_table_id)
        set_ref(ref, "Object2" if legacy else "ChildTable", "Table", change.child_table_id)
        set_ref(ref, "ParentKey", "Key", change.parent_key_id)
        joins = collection(ref, "Joins")
        parent_tag, child_tag = ("Object2", "Object1") if legacy else ("Object1", "Object2")
        old_joins = joins.findall(O + "ReferenceJoin")
        self.plan(old_joins[len(parent_cols):])
        self.check_extensions()
        self.remove_planned()
        for index, (parent_id, child_id) in enumerate(zip(parent_cols, change.child_columns)):
            join = old_joins[index] if index < len(old_joins) else self.create(joins, "ReferenceJoin")
            set_ref(join, parent_tag, "Column", parent_id)
            set_ref(join, child_tag, "Column", child_id)
        if change.diagram_id:
            self.add_reference_symbol(self.get(change.diagram_id, "PhysicalDiagram"), ref, parent, child)

    def check_join(self, parent, child, parent_id, child_id):
        p = self.get(parent_id, "Column", "Columns")
        label = _get_attr(p, "Code") or parent_id
        if not child_id:
            raise ValueError(f"父列 {label} 缺少对应子列")
        c = self.get(child_id, "Column", "Columns")
        if owner(p, "Table") is not parent or owner(c, "Table") is not child:
            raise ValueError(f"父列 {label} 或所选子列不属于对应表")
        child_type = column_type(c, self.mysql)
        if not child_type or child_type != column_type(p, self.mysql):
            raise ValueError(f"父列 {label} 与子列 {_get_attr(c, 'Code') or child_id} 的数据类型不兼容")

    def add_reference_symbol(self, diagram, ref, parent, child):
        if any(_get_ref_id(node, "Object", "Reference") == ref.get("Id")
               for node in self.symbols(diagram, "ReferenceSymbol")):
            return
        tables = {}
        for node in self.symbols(diagram, "TableSymbol"):
            if target := _get_ref_id(node, "Object", "Table"):
                previous = tables.get(target)
                if previous is None or (rect(previous) is None and rect(node) is not None):
                    tables[target] = node
        if parent.get("Id") not in tables or child.get("Id") not in tables:
            return
        source, destination = tables[child.get("Id")], tables[parent.get("Id")]
        sx, sy, sr, sb = rect(source) or (0, 0, 0, 0)
        tx, ty, tr, tb = rect(destination) or (1400, 1400, 1400, 1400)
        sm, tm = (sy + sb) // 2, (ty + tb) // 2
        if source is destination:
            points = [(sr, sm), (sr + 1400, sm), (sr + 1400, sy - 1400), ((sx + sr) // 2, sy - 1400), ((sx + sr) // 2, sy)]
        elif sr <= tx:
            mid = (sr + tx) // 2
            points = [(sr, sm), (mid, sm), (mid, tm), (tx, tm)]
        elif tr <= sx:
            mid = (sx + tr) // 2
            points = [(sx, sm), (mid, sm), (mid, tm), (tr, tm)]
        else:
            start_y, end_y = (sb, ty) if sm <= tm else (sy, tb)
            mid = (start_y + end_y) // 2
            start_x, end_x = (sx + sr) // 2, (tx + tr) // 2
            points = [(start_x, start_y), (start_x, mid), (end_x, mid), (end_x, end_y)]
        points = list(dict.fromkeys(points))
        if len(points) == 1:
            x, y = points[0]
            points.extend([(x + 1400, y), (x + 1400, y + 1400), (x, y + 1400), (x, y)])
        xs, ys = zip(*points)
        left, right = min(xs), max(xs)
        top, bottom = min(ys), max(ys)
        if left == right:
            left, right = left - 225, right + 225
        if top == bottom:
            top, bottom = top - 225, bottom + 225
        symbol = self.create(collection(diagram, "Symbols"), "ReferenceSymbol", symbol=True)
        put(symbol, "Rect", pair_text([(left, top), (right, bottom)]))
        put(symbol, "ListOfPoints", pair_text(points))
        put(symbol, "CornerStyle", "2")
        put(symbol, "ArrowStyle", "1")
        set_ref(symbol, "SourceSymbol", "TableSymbol", source.get("Id"))
        set_ref(symbol, "DestinationSymbol", "TableSymbol", destination.get("Id"))
        set_ref(symbol, "Object", "Reference", ref.get("Id"))

    def remove_planned(self):
        for node in tuple(self.removed):
            if any(parent in self.removed for parent in node.iterancestors()):
                continue
            parent = node.getparent()
            if parent is None:
                continue
            parent.remove(node)
            if (parent.tag == C + "PrimaryKey" and not len(parent) and not parent.attrib
                    and not (parent.text or "").strip()):
                parent.getparent().remove(parent)

    def edit(self, change):
        if isinstance(change, SaveTable):
            self.save_table(change)
        elif isinstance(change, SaveReference):
            self.save_reference(change)
        else:
            group = "Tables" if change.object_type == "Table" else "References"
            root = self.get(change.id, change.object_type, group)
            if change.object_type == "Table":
                self.impacts.extend(
                    "删除 " + self.describe(node) for node in root.iter(O + "Key", O + "Index") if node.get("Id")
                )
            self.plan([root])
            self.check_extensions()
            self.remove_planned()

        if self.changed_types:
            for node in self.references():
                ref = _parse_reference(node)
                if not ref:
                    continue
                for join in ref.joins:
                    if self.changed_types.intersection((join.column1_id, join.column2_id)):
                        self.check_join(self.get(ref.parent_table_id, "Table"), self.get(ref.child_table_id, "Table"),
                                        join.column2_id, join.column1_id)
        remaining = {node.get("Id") for node in self.root.iter() if isinstance(node.tag, str) and node.get("Id")}
        for node in self.root.iter():
            if isinstance(node.tag, str) and (target := node.get("Ref")) in self.nodes and target not in remaining:
                raise ValueError(f"操作会使引用 {target} 失效，来源 {self.xml_path(node)}")
        return list(dict.fromkeys(self.impacts))

    def serialize(self):
        tree = self.root.getroottree()
        return etree.tostring(tree, encoding=tree.docinfo.encoding or "UTF-8", xml_declaration=True)

    def parsed(self):
        return parse_pdm_tree(self.root)

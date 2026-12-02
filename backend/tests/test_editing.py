import json
import unittest
import uuid
from unittest.mock import patch

from fastapi.testclient import TestClient
from lxml import etree

from app.main import app
from app.pdm_edit import A, C, O
from app.pdm_parser import parse_pdm


MODEL = br"""<?xml version="1.0" encoding="UTF-8"?>
<?PowerDesigner signature="PDM_DATA_MODEL_XML" version="16.5"?>
<Model xmlns:a="attribute" xmlns:c="collection" xmlns:o="object" xmlns:x="extension">
<o:RootObject Id="o1"><c:Children><o:Model Id="o2">
<a:Name>Test model</a:Name><a:Code>test</a:Code>
<c:DBMS><o:Shortcut Id="dbms"><a:Name>MySQL 5.5</a:Name><a:Code>MYSQL55</a:Code></o:Shortcut></c:DBMS>
<c:Packages>
<o:Package Id="orders"><a:Name>Sales</a:Name>
<c:PhysicalDiagrams>
<o:PhysicalDiagram Id="main"><a:Name>Orders</a:Name><c:Symbols>
<o:TableSymbol Id="source"><a:Rect>((-100,-100),(3000,2000))</a:Rect><c:Object><o:Table Ref="parent"/></c:Object></o:TableSymbol>
<o:TableSymbol Id="childsymbol"><a:Rect>((20000,-100),(25000,2000))</a:Rect><c:Object><o:Table Ref="child"/></c:Object></o:TableSymbol>
<o:TextSymbol Id="note"><a:Rect>((100,2500),(5000,5000))</a:Rect><a:Text><![CDATA[{\rtf1\ansi Hello \b world}]]></a:Text></o:TextSymbol>
</c:Symbols></o:PhysicalDiagram>
<o:PhysicalDiagram Id="archive"><a:Name>Archive</a:Name><c:Symbols>
<o:TableSymbol Id="second"><a:Rect>((0,0),(8000,10000))</a:Rect><c:Object><o:Table Ref="parent"/></c:Object></o:TableSymbol>
</c:Symbols></o:PhysicalDiagram>
</c:PhysicalDiagrams>
<c:Tables><o:Table Id="parent"><a:ObjectID>F605BB18-1A85-435F-AB59-BA6B401CAC52</a:ObjectID><a:Name>Orders</a:Name><a:Code>orders</a:Code>
<a:Description><![CDATA[{\rtf1\ansi \i Order Notes}]]></a:Description>
<a:ExtendedAttributesText>{B78C887D},example=value</a:ExtendedAttributesText>
<c:Columns>
<o:Column Id="p1"><a:Name>Order</a:Name><a:Code>order_id</a:Code><a:DataType>bigint</a:DataType><a:Column.Mandatory>1</a:Column.Mandatory></o:Column>
<o:Column Id="p2"><a:Name>Line</a:Name><a:Code>line_id</a:Code><a:DataType>int</a:DataType><a:Column.Mandatory>1</a:Column.Mandatory></o:Column>
</c:Columns>
<c:Keys><o:Key Id="pk"><a:Name>PK</a:Name><a:Code>PK</a:Code><c:Key.Columns><o:Column Ref="p1"/><o:Column Ref="p2"/></c:Key.Columns></o:Key></c:Keys>
<c:PrimaryKey><o:Key Ref="pk"/></c:PrimaryKey>
</o:Table></c:Tables>
</o:Package>
<o:Package Id="other"><a:Name>Sales</a:Name><c:Packages><o:Package Id="nested"><a:Name>Lines</a:Name>
<c:Tables><o:Table Id="child"><a:Name>Lines</a:Name><a:Code>line</a:Code><c:Columns>
<o:Column Id="c1"><a:Name>Order</a:Name><a:Code>order_id</a:Code><a:DataType>bigint</a:DataType></o:Column>
<o:Column Id="c2"><a:Name>Line</a:Name><a:Code>line_id</a:Code><a:DataType>int</a:DataType></o:Column>
<o:Column Id="c3"><a:Name>Line original</a:Name><a:Code>original_line_id</a:Code><a:DataType>int</a:DataType></o:Column>
</c:Columns><c:Indexes><o:Index Id="ix"><a:Name>Index</a:Name><a:Code>idx</a:Code>
<c:IndexColumns><o:IndexColumn Id="ixc"><c:Column><o:Column Ref="c3"/></c:Column></o:IndexColumn></c:IndexColumns>
</o:Index></c:Indexes></o:Table></c:Tables>
</o:Package></c:Packages></o:Package>
</c:Packages>
</o:Model></c:Children></o:RootObject></Model>
"""


def xml_object(content, object_id):
    return etree.fromstring(content).find(f".//*[@Id='{object_id}']")


def column(id, name, code, data_type, **attrs):
    return dict(id=id, name=name, code=code, data_type=data_type, **attrs)


class EditingTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.model_id = self.upload(MODEL)

    def upload(self, content):
        response = self.client.post("/api/v1/pdm/upload", files={"file": ("model.pdm", content)})
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()["model_id"]

    def edit(self, content, change, confirmation=None, request_id=None):
        data = {"change": json.dumps(change), "edit_id": request_id or str(uuid.uuid4())}
        if confirmation:
            data["confirmation"] = confirmation
        return self.client.post("/api/v1/pdm/edit", files={"file": ("model.pdm", content)}, data=data)

    def table_change(self, table_id, model_id=None):
        model_id = model_id or self.model_id
        data = self.client.get(f"/api/v1/models/{model_id}/tables/{table_id}/editing").json()
        table = self.client.get(f"/api/v1/tables/{table_id}", params={"model_id": model_id}).json()
        return dict(kind="save_table", table_id=table_id, name=table["name"], code=table["code"],
                    columns=data["columns"], primary_key=data["primary_key"])

    def confirm(self, content, change):
        request_id = str(uuid.uuid4())
        response = self.edit(content, change, request_id=request_id)
        self.assertEqual(response.status_code, 200, response.text)
        preview = response.json()
        result = self.edit(content, change, preview["confirmation"], request_id)
        self.assertEqual(result.status_code, 200, result.text)
        self.assertEqual(result.headers["content-type"], "application/xml")
        return preview["impacts"], result

    def reference_change(self):
        return dict(kind="save_reference", name="Orders link", code="fk_order_lines",
                    parent_table_id="parent", child_table_id="child", parent_key_id="pk",
                    child_columns=["c1", "c2"], diagram_id="main")

    def test_noop_and_comment_preserve_identity_and_original_payloads(self):
        change = self.table_change("parent")
        self.assertEqual(self.edit(MODEL, change).content, MODEL)
        change["columns"][1]["comment"] = "Line position"
        response = self.edit(MODEL, change)
        self.assertEqual(response.status_code, 200, response.text)
        result = response.content
        self.assertIn(b"<?PowerDesigner", result)
        self.assertIn(b"<![CDATA[", result)
        for object_id in ("dbms", "main", "archive", "note", "p1", "pk"):
            self.assertEqual(etree.tostring(xml_object(MODEL, object_id)), etree.tostring(xml_object(result, object_id)))
        updated = xml_object(result, "parent")
        original = xml_object(MODEL, "parent")
        for tag in ("ObjectID", "Description", "ExtendedAttributesText"):
            self.assertEqual(updated.findtext(A + tag), original.findtext(A + tag))
        self.assertEqual(parse_pdm(result).tables["parent"].columns[1].comment, "Line position")
        restored = self.client.post("/api/v1/pdm/restore", files={"file": ("model.pdm", result)}).json()
        self.assertNotEqual(restored["id"], response.headers["x-pdm-model-id"])
        original_again = self.upload(MODEL)
        self.assertNotEqual(original_again, self.model_id)
        for model_id, expected in ((original_again, None), (restored["id"], "Line position")):
            table = self.client.get("/api/v1/tables/parent", params={"model_id": model_id}).json()
            self.assertEqual(table["columns"][1]["comment"], expected)
        search = self.client.get(f"/api/v1/models/{restored['id']}/search", params={"q": "Line position"})
        self.assertEqual(search.json()[0]["hit_columns"][0]["code"], "line_id")

    def test_inline_batch_preserves_separate_dimensions_and_reports_the_failing_row(self):
        source = MODEL.replace(b"<a:DataType>int</a:DataType>", b"<a:DataType>varchar</a:DataType><a:Length>64</a:Length>", 1)
        model_id = self.upload(source)
        change = self.table_change("parent", model_id)
        change["columns"][1]["comment"] = "Only the comment changed"
        change["columns"][0].update(name="Total", code="total", data_type="decimal(8,10)")
        invalid = self.edit(source, change)
        self.assertEqual(invalid.status_code, 422)
        self.assertIn("total", invalid.json()["detail"])
        before = self.client.get("/api/v1/tables/parent", params={"model_id": model_id}).json()
        self.assertIsNone(before["columns"][1]["comment"])

        change["columns"][0].update(code="line_id", data_type="decimal(12,4)")
        duplicate = self.edit(source, change)
        self.assertEqual(duplicate.status_code, 422)
        self.assertIn("第 1 个字段", duplicate.json()["detail"])
        change["columns"][0]["code"] = "total"
        result = self.edit(source, change)
        self.assertEqual(result.status_code, 200, result.text)
        saved_column = xml_object(result.content, "p2")
        self.assertEqual(saved_column.findtext(A + "DataType"), "varchar")
        self.assertEqual(saved_column.findtext(A + "Length"), "64")
        restored_id = self.upload(result.content)
        table = self.client.get("/api/v1/tables/parent", params={"model_id": restored_id}).json()
        self.assertEqual(table["columns"][1]["comment"], "Only the comment changed")
        self.assertEqual(table["columns"][0]["data_type"], "decimal(12,4)")
        ddl = self.client.get("/api/v1/tables/parent/ddl", params={"model_id": restored_id}).text
        self.assertIn("DECIMAL(12,4)", ddl)
        self.assertIn("VARCHAR(64)", ddl)

    def test_decimal_declaration_with_separate_scale(self):
        source = MODEL.replace(b"<a:DataType>int</a:DataType>",
                               b"<a:DataType>decimal(12) unsigned</a:DataType><a:Precision>4</a:Precision>", 1)
        model_id = self.upload(source)
        table = self.table_change("parent", model_id)
        self.assertEqual((table["columns"][1]["precision"], table["columns"][1]["scale"]), (12, 4))
        ddl = self.client.get("/api/v1/tables/parent/ddl", params={"model_id": model_id}).text
        self.assertIn("DECIMAL(12,4) unsigned", ddl)
        self.assertEqual(self.edit(source, table).content, source)
        table["columns"][1]["scale"] = -1
        invalid = self.edit(source, table)
        self.assertEqual(invalid.status_code, 422)
        self.assertIn("第 2 个字段", invalid.json()["detail"])

    def test_new_table_is_placed_on_one_diagram_with_ordered_key_and_decimal(self):
        change = dict(kind="save_table", module_id="orders", name="Extra", code="extra",
                      columns=[column("new:first", "ID", "id", "int"), column("new:second", "Line", "line", "int"),
                               column("new:amount", "Amount", "amount", "decimal", precision=12, scale=3)],
                      primary_key=["new:second", "new:first"])
        self.assertEqual(self.edit(MODEL, change).status_code, 422)
        change["diagram_id"] = "main"
        request_id = str(uuid.uuid4())
        response = self.edit(MODEL, change, request_id=request_id)
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(self.edit(MODEL, change, request_id=request_id).content, response.content)
        result = response.content
        parsed = parse_pdm(result)
        extra = next(table for table in parsed.tables.values() if table.code == "extra")
        self.assertEqual(extra.module_id, "orders")
        self.assertEqual(extra.pk_column_ids, [extra.columns[1].id, extra.columns[0].id])
        self.assertEqual((extra.columns[2].precision, extra.columns[2].scale), (12, 3))
        symbol = xml_object(result, "main").find(f".//{O}Table[@Ref='{extra.id}']").getparent().getparent()
        self.assertGreaterEqual(int(symbol.findtext(A + "Rect").split(",")[1].split(")")[0]), 5000)
        self.assertIsNone(xml_object(result, "archive").find(f".//{O}Table[@Ref='{extra.id}']"))
        ddl = self.client.get(f"/api/v1/tables/{extra.id}/ddl", params={"model_id": response.headers["x-pdm-model-id"]}).text
        self.assertIn("PRIMARY KEY (`line`, `id`)", ddl)
        self.assertIn("DECIMAL(12,3)", ddl)

        change.update(module_id="nested", diagram_id=None, code="without_diagram")
        without_diagram = parse_pdm(self.edit(result, change).content)
        self.assertTrue(any(t.module_id == "nested" and t.code == "without_diagram" for t in without_diagram.tables.values()))

    def test_cross_module_reference_mapping_update_and_dependency_preview(self):
        change = self.reference_change()
        for bad_mapping in (["c1", ""], ["c2", "c1"], ["c1"], ["c1", "c1"]):
            self.assertEqual(self.edit(MODEL, {**change, "child_columns": bad_mapping}).status_code, 422)
        response = self.edit(MODEL, change)
        self.assertEqual(response.status_code, 200, response.text)
        parsed = parse_pdm(response.content)
        ref = parsed.references[0]
        self.assertEqual([(j.column1_id, j.column2_id) for j in ref.joins], [("c1", "p1"), ("c2", "p2")])
        ref_elem = xml_object(response.content, ref.id)
        self.assertEqual(ref_elem.find(f"{C}Joins/{O}ReferenceJoin/{C}Object1/{O}Column").get("Ref"), "p1")
        self.assertEqual(ref_elem.getparent().getparent().get("Id"), "o2")
        self.assertIsNotNone(xml_object(response.content, "main").find(f".//{O}ReferenceSymbol"))
        self.assertIsNone(xml_object(response.content, "archive").find(f".//{O}ReferenceSymbol"))

        updated = self.edit(response.content, {**change, "reference_id": ref.id, "child_columns": ["c1", "c3"]})
        model_id = updated.headers["x-pdm-model-id"]
        self.assertEqual(parse_pdm(updated.content).references[0].joins[1].column1_id, "c3")
        change = self.table_change("child", model_id)
        change["columns"] = [col for col in change["columns"] if col["id"] != "c3"]
        impacts, result = self.confirm(updated.content, change)
        for label in ("外键", "索引", "关系线", "字段"):
            self.assertTrue(any(label in impact for impact in impacts))
        self.assertEqual(len(parse_pdm(result.content).references), 0)
        self.assertIsNone(xml_object(result.content, "ix"))
        self.assertIsNone(xml_object(result.content, "c3"))
        self.assertIsNotNone(xml_object(result.content, "c2"))

        impacts, result = self.confirm(updated.content, dict(kind="delete", object_type="Reference", id=ref.id))
        self.assertTrue(any("关系线" in impact for impact in impacts))
        self.assertIsNotNone(xml_object(result.content, "c3"))
        self.assertIsNotNone(xml_object(result.content, "ix"))
        self.assertEqual(etree.tostring(xml_object(updated.content, "parent")), etree.tostring(xml_object(result.content, "parent")))

    def test_delete_parent_spans_diagrams_and_unknown_dependency_blocks(self):
        source = self.edit(MODEL, self.reference_change()).content
        change = dict(kind="delete", object_type="Table", id="parent")
        impacts, result = self.confirm(source, change)
        self.assertTrue(any("Orders / source" in impact for impact in impacts))
        self.assertTrue(any("Archive / second" in impact for impact in impacts))
        self.assertEqual(len(parse_pdm(result.content).tables), 1)
        self.assertEqual(len(parse_pdm(result.content).references), 0)
        for extra in (b'<x:Unknown Ref="parent"/>',
                      b'<a:ExtendedAttributesText>{F605BB18-1A85-435F-AB59-BA6B401CAC52}</a:ExtendedAttributesText>'):
            blocked = source.replace(b"</o:Model>", extra + b"</o:Model>")
            response = self.edit(blocked, change)
            self.assertEqual(response.status_code, 422)
            self.assertIn("来源", response.json()["detail"])

    def test_change_primary_key_removes_affected_reference_and_retains_key_id(self):
        source = self.edit(MODEL, self.reference_change())
        change = self.table_change("parent", source.headers["x-pdm-model-id"])
        change["columns"] = [col for col in change["columns"] if col["id"] != "p1"]
        change["primary_key"] = ["p2"]
        impacts, result = self.confirm(source.content, change)
        self.assertTrue(any("调整 键" in impact for impact in impacts))
        parsed = parse_pdm(result.content)
        self.assertEqual(parsed.tables["parent"].primary_key_id, "pk")
        self.assertEqual(parsed.tables["parent"].pk_column_ids, ["p2"])
        self.assertFalse(parsed.references)

    def test_input_error_kinds_and_unicode_xml(self):
        with patch("app.routers.pdm._dump_pdm_debug"):
            for content, status in ((b"PDM\x00binary", 415), (b"<Model>", 422),
                                    (b"x" * (50 * 1024 * 1024 + 1), 413)):
                response = self.client.post("/api/v1/pdm/upload", files={"file": ("model.pdm", content)})
                self.assertEqual(response.status_code, status)
        utf16 = MODEL.decode().replace("UTF-8", "UTF-16").encode("utf-16")
        self.assertTrue(self.upload(utf16))

    def test_domain_binding_is_preserved_for_comments_and_previewed_for_type_changes(self):
        source = MODEL.replace(b"</o:Column>", b'<c:Domain><o:PhysicalDomain Ref="domain"/></c:Domain></o:Column>', 1)
        source = source.replace(b"</o:Model>", b'<c:Domains><o:PhysicalDomain Id="domain"><a:Name>Order ID</a:Name>'
                                b"<a:DataType>bigint</a:DataType></o:PhysicalDomain></c:Domains></o:Model>")
        change = self.table_change("parent", self.upload(source))
        change["columns"][0]["comment"] = "Attached column"
        result = self.edit(source, change)
        self.assertIsNotNone(xml_object(result.content, "p1").find(C + "Domain"))

        change["columns"][0]["data_type"] = "int"
        impacts, result = self.confirm(source, change)
        self.assertIn("解除字段 order_id 与域 Order ID 的绑定", impacts)
        self.assertIsNone(xml_object(result.content, "p1").find(C + "Domain"))
        self.assertEqual(xml_object(result.content, "domain").findtext(A + "DataType"), "bigint")

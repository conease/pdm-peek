import csv
import io
import json
import unittest
import zipfile
from pathlib import Path

from lxml import etree
from openpyxl import load_workbook
from app.exporters import export_model
from app.pdm_parser import parse_pdm, ParsedTable, ParsedColumn
from app.storage import ModelStore

FIXTURE = Path(__file__).parent / "fixtures" / "modules.pdm"


class ModuleTests(unittest.TestCase):
    def setUp(self):
        self.model = parse_pdm(FIXTURE.read_bytes())
        self.store = ModelStore()

    def test_hierarchy_identity_counts_and_root_tables(self):
        self.assertEqual(len(self.model.tables), 5)
        self.assertEqual(len(self.model.modules), 5)
        self.assertIsNone(self.model.tables["root-table"].module_id)
        self.assertEqual(self.model.tables["items-table"].module_id, "order-common")
        self.assertEqual(self.model.modules["order-common"].parent_id, "orders")
        self.assertEqual(self.model.modules["order-common"].path, "订单中心 / 公共")
        self.assertNotEqual(self.model.modules["order-common"].id, self.model.modules["user-common"].id)
        modules = {m.id: m for m in self.store.to_model_detail(self.model).modules}
        self.assertEqual(modules["orders"].table_count, 2)
        self.assertEqual(modules["orders"].direct_table_count, 1)
        self.assertEqual(modules["empty"].table_count, 0)

    def test_membership_is_preserved_in_every_response(self):
        details = {t.id: t for t in self.store.to_model_detail(self.model).tables}
        graph = {n.id: n for n in self.store.to_er_graph(self.model).nodes}
        search = {t.id: t for t in self.store.search_tables(self.model, "status")}
        table = self.store.to_table_detail(self.model, self.model.tables["items-table"])
        for result in (details[table.id], graph[table.id], search[table.id], table):
            self.assertEqual(result.module_id, "order-common")
            self.assertEqual(result.module, "订单中心 / 公共")
        self.assertEqual(len(self.store.to_er_graph(self.model).edges), 3)

    def test_search_scopes_before_limit(self):
        for i in range(220):
            table = ParsedTable(f"outside-{i}", "外部", f"a_{i}", module_id="users")
            table.columns.append(ParsedColumn(f"outside-col-{i}", "状态", "status"))
            self.model.tables[table.id] = table
        result = self.store.search_tables(self.model, "status", limit=2, module_id="orders")
        self.assertEqual({t.id for t in result}, {"orders-table", "items-table"})
        self.assertEqual([t.id for t in self.store.search_tables(self.model, "status", module_id="")], ["root-table"])
        self.assertEqual(self.store.search_tables(self.model, "status", module_id="empty"), [])

    def test_legacy_flat_sample_still_works(self):
        model = parse_pdm((FIXTURE.parents[2] / "sample.pdm").read_bytes())
        self.assertEqual(len(model.tables), 5)
        self.assertEqual(self.store.to_model_detail(model).modules, [])
        self.assertTrue(all(t.module_id is None for t in model.tables.values()))

    def test_unnamed_packages_and_packages_next_to_model(self):
        xml = b'''<Model xmlns:o="object" xmlns:c="collection" xmlns:a="attribute">
          <o:RootObject><c:Children><o:Model Id="m"/>
          <o:Package><a:Code>fallback</a:Code><c:Tables><o:Table Id="t"><a:Code>t</a:Code></o:Table></c:Tables></o:Package>
          </c:Children></o:RootObject></Model>'''
        model = parse_pdm(xml)
        module = next(iter(model.modules.values()))
        self.assertEqual(module.name, "fallback")
        self.assertEqual(model.tables["t"].module_id, module.id)

    def test_malformed_input_is_rejected(self):
        with self.assertRaises(etree.XMLSyntaxError):
            parse_pdm(b"<Model>")
        with self.assertRaises(ValueError):
            parse_pdm(b"<Model/>")

    def test_existing_exports_keep_all_tables_and_module_paths(self):
        detail = self.store.to_model_detail(self.model)
        tables = [self.store.to_table_detail(self.model, t) for t in self.model.tables.values()]
        payload = json.loads(export_model("json", detail, tables)[0])
        self.assertEqual(len(payload["tables"]), 5)
        item = next(t for t in payload["tables"] if t["id"] == "items-table")
        self.assertEqual(item["module"], "订单中心 / 公共")
        workbook = load_workbook(io.BytesIO(export_model("xlsx", detail, tables)[0]))
        directory = list(workbook["目录"].values)
        self.assertEqual(len(directory), 6)
        self.assertEqual(next(r for r in directory if r[1] == "order_items")[4], "订单中心 / 公共")
        with zipfile.ZipFile(io.BytesIO(export_model("csv", detail, tables)[0])) as archive:
            rows = list(csv.DictReader(io.StringIO(archive.read("tables.csv").decode("utf-8"))))
        self.assertEqual(len(rows), 5)
        self.assertEqual(next(r for r in rows if r["表代码"] == "order_items")["模块"], "订单中心 / 公共")
        markdown = export_model("md", detail, tables)[0].decode("utf-8")
        for table in tables:
            self.assertIn(f"## {table.code} ", markdown)


if __name__ == "__main__":
    unittest.main()

import csv
import io
import json
import logging
import sqlite3
import unittest
import zipfile
from pathlib import Path

from fastapi.testclient import TestClient
from openpyxl import load_workbook

from app.main import app
from app.pdm_parser import ParsedColumn, ParsedIndex, ParsedJoin, ParsedReference, parse_pdm
from app.storage import store


class ScopedExportTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.loggers = [logging.getLogger(name) for name in ("httpx", "app.pdm_parser")]
        cls.old_levels = [logger.level for logger in cls.loggers]
        for logger in cls.loggers:
            logger.setLevel(logging.WARNING)

    @classmethod
    def tearDownClass(cls):
        for logger, level in zip(cls.loggers, cls.old_levels):
            logger.setLevel(level)

    def setUp(self):
        self.model = parse_pdm((Path(__file__).parent / "fixtures/modules.pdm").read_bytes())
        for table in self.model.tables.values():
            table.pk_column_ids = [table.columns[0].id]
            table.columns.append(ParsedColumn(f"{table.id}-memo", "备注", "memo", "varchar", 100,
                                              comment="中文、逗号,换行\n和竖线|"))
        self.model.tables["orders-table"].indexes.append(
            ParsedIndex("memo-index", "idx_memo", "idx_memo", ["orders-table-memo"]))
        for ref in self.model.references:
            ref.joins = [ParsedJoin(self.model.tables[ref.child_table_id].columns[0].id,
                                   self.model.tables[ref.parent_table_id].columns[0].id)]
        self.model.references.append(ParsedReference("cycle", "FK_role_order", "FK_role_order",
                                                    "orders-table", "roles-table",
                                                    [ParsedJoin("roles-id", "orders-id")]))
        store.save(self.model)
        self.client = TestClient(app)
        self.base = f"/api/v1/models/{self.model.id}/export"

    def preview(self, **options):
        response = self.client.post(self.base + "/preview", json=options)
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def download(self, **options):
        preview = self.preview(**options)
        response = self.client.post(self.base, json={**options, "preview_token": preview["preview_token"]})
        self.assertEqual(response.status_code, 200, response.text[:200] if response.status_code != 200 else "")
        return preview, response

    def test_scopes_counts_identity_and_deduplication(self):
        cases = [
            ({}, ["root-table", "orders-table", "items-table", "users-table", "roles-table"]),
            ({"scope": "module", "module_id": "orders"}, ["orders-table", "items-table"]),
            ({"scope": "module", "module_id": "orders", "include_descendants": False}, ["orders-table"]),
            ({"scope": "module", "module_id": ""}, ["root-table"]),
            ({"scope": "module", "module_id": "order-common"}, ["items-table"]),
            ({"scope": "module", "module_id": "user-common"}, ["roles-table"]),
            ({"scope": "tables", "table_ids": ["items-table", "root-table", "items-table"]}, ["root-table", "items-table"]),
        ]
        for options, expected in cases:
            with self.subTest(options=options):
                result = self.preview(**options)
                self.assertEqual([t["id"] for t in result["tables"]], expected)
                self.assertEqual(result["summary"]["tables"], len(expected))
                self.assertEqual(result["summary"]["columns"], len(expected) * 2)

    def test_empty_range_can_be_previewed_but_not_downloaded(self):
        for options in [{"scope": "tables"}, {"scope": "module", "module_id": "empty"}]:
            preview = self.preview(**options)
            self.assertEqual(preview["summary"]["tables"], 0)
            response = self.client.post(self.base, json={**options, "preview_token": preview["preview_token"]})
            self.assertEqual(response.status_code, 422)

    def test_invalid_requests_are_rejected(self):
        for options, status in [
            ({"scope": "module"}, 422), ({"scope": "module", "module_id": "missing"}, 404),
            ({"scope": "tables", "table_ids": ["foreign-model-table"]}, 422),
            ({"scope": "unknown"}, 422), ({"format": "pdf"}, 422),
            ({"dialect": "unknown"}, 422), ({"foreign_keys": "unknown"}, 422), ({"typo": True}, 422),
        ]:
            with self.subTest(options=options):
                self.assertEqual(self.client.post(self.base + "/preview", json=options).status_code, status)
        self.assertEqual(self.client.post('/api/v1/models/missing/export/preview', json={}).status_code, 404)
        self.assertEqual(self.client.post(self.base, json={}).status_code, 422)

    def test_preview_token_rejects_changed_options_and_replaced_model(self):
        preview = self.preview()
        self.assertEqual(self.client.post(self.base, json={"format": "json", "preview_token": preview["preview_token"]}).status_code, 409)
        store.save(self.model)
        self.assertEqual(self.client.post(self.base, json={"preview_token": preview["preview_token"]}).status_code, 409)

    def test_dependency_closure_handles_cycles_and_excludes_incoming_tables(self):
        preview = self.preview(format="sql", scope="tables", table_ids=["orders-table"], foreign_keys="expand")
        self.assertEqual({t["id"] for t in preview["tables"]}, {"orders-table", "users-table", "roles-table"})
        self.assertEqual(set(preview["added_table_ids"]), {"users-table", "roles-table"})
        self.assertEqual(preview["external_dependencies"], [])
        self.assertEqual(preview["summary"]["references"], 3)
        self.assertEqual([t["id"] for t in preview["external_tables"]], ["items-table"])
        # The SQL-only option never expands a data dictionary.
        dictionary = self.preview(format="json", scope="tables", table_ids=["orders-table"], foreign_keys="expand")
        self.assertEqual(dictionary["summary"]["tables"], 1)

    def test_all_sql_dialects_honor_fk_policy_and_drop_switch(self):
        for dialect in ["mysql", "postgresql", "oracle", "sqlserver", "sqlite"]:
            for policy, tables, refs in [("internal", 2, 1), ("preserve", 2, 2), ("expand", 4, 4)]:
                with self.subTest(dialect=dialect, policy=policy):
                    options = dict(format="sql", scope="module", module_id="orders", dialect=dialect, foreign_keys=policy)
                    preview, response = self.download(**options)
                    sql = response.text
                    self.assertEqual(preview["summary"]["references"], refs)
                    self.assertEqual(sql.count("CREATE TABLE "), tables)
                    self.assertEqual(sql.count("FOREIGN KEY ("), refs)
                    self.assertNotIn("DROP TABLE", sql)
                    self.assertNotIn("REFERENCES 用户", sql)  # Resolve external table codes by ID.
                    if policy != "internal":
                        self.assertRegex(sql, r'REFERENCES [\["`]users[\]"`]')
                    _, dropped = self.download(**options, include_drop=True)
                    self.assertEqual(dropped.text.count("DROP TABLE"), tables)

    def test_sqlite_output_executes_with_cycles_and_composite_keys(self):
        table = self.model.tables["root-table"]
        table.pk_column_ids.append(table.columns[1].id)
        _, response = self.download(format="sql", dialect="sqlite", foreign_keys="expand")
        with sqlite3.connect(":memory:") as db:
            db.execute("PRAGMA foreign_keys = ON")
            db.executescript(response.text)
            self.assertEqual(len(db.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()), 5)
            self.assertEqual(len(db.execute("PRAGMA foreign_key_list(orders)").fetchall()), 1)
            self.assertEqual(len([r for r in db.execute("PRAGMA table_info(app_config)") if r[5]]), 2)
            self.assertEqual(db.execute("PRAGMA foreign_key_check").fetchall(), [])

    def test_incomplete_join_is_warned_and_not_exported_as_partial_constraint(self):
        self.model.references[0].joins.append(ParsedJoin("missing-column", "users-id"))
        preview, response = self.download(format="sql", scope="tables", table_ids=["orders-table"], foreign_keys="preserve")
        self.assertEqual(preview["summary"]["references"], 0)
        self.assertTrue(any("字段映射" in text for text in preview["warnings"]))
        self.assertNotIn("FOREIGN KEY", response.text)

    def test_json_subset_metadata_and_external_flags(self):
        preview, response = self.download(format="json", scope="module", module_id="orders")
        payload = response.json()
        self.assertEqual(payload["model"]["summary"], preview["summary"])
        self.assertEqual(len(payload["tables"]), 2)
        self.assertEqual(len(payload["model"]["tables"]), 2)
        self.assertEqual(payload["model"]["summary"]["references"], 3)
        counts = {m["id"]: m["table_count"] for m in payload["model"]["modules"]}
        self.assertEqual(counts["orders"], 2)
        self.assertEqual(counts["users"], 0)
        order = next(t for t in payload["tables"] if t["id"] == "orders-table")
        self.assertTrue(order["references_out"][0]["external"])
        self.assertEqual({r["source_table_id"]: r["external"] for r in order["references_in"]},
                         {"items-table": False, "roles-table": True})
        self.assertEqual(len(order["indexes"]), 1)
        self.assertIn("UTF-8''", response.headers["content-disposition"])

    def test_excel_and_csv_include_both_boundary_directions_once(self):
        options = dict(scope="tables", table_ids=["orders-table"])
        preview, excel = self.download(format="xlsx", **options)
        workbook = load_workbook(io.BytesIO(excel.content))
        self.assertEqual(workbook["目录"].max_row, 2)
        self.assertEqual(workbook["字段"].max_row, 3)
        self.assertEqual(workbook["索引"].max_row, 2)
        relations = list(workbook["关系"].values)
        self.assertEqual(len(relations) - 1, preview["summary"]["references"])
        self.assertEqual({r[-1] for r in relations[1:]}, {"父表未包含在导出中", "子表未包含在导出中"})
        _, response = self.download(format="csv", **options)
        with zipfile.ZipFile(io.BytesIO(response.content)) as archive:
            read_rows = lambda name: list(csv.reader(io.StringIO(archive.read(name).decode("utf-8"))))
            csv_relations = read_rows("relations.csv")
            self.assertEqual(csv_relations, [list(row) for row in relations])
            columns = read_rows("columns.csv")
            self.assertEqual(len(columns), 3)
            self.assertEqual(columns[-1][-1], "中文、逗号,换行\n和竖线|")
            self.assertEqual(len(read_rows("tables.csv")), 2)

    def test_markdown_subset_and_incoming_column_direction(self):
        # Different column codes make an accidental reversal visible.
        self.model.tables["items-table"].columns[0].code = "order_status"
        _, response = self.download(format="md", scope="tables", table_ids=["orders-table"])
        self.assertIn("- 表数量：1，字段数量：2，关系数量：3", response.text)
        self.assertIn("| `明细所属订单` | `订单明细`（未包含在导出中） | `order_status` | `status` |", response.text)
        self.assertIn("## orders ", response.text)
        self.assertNotIn("## order_items ", response.text)

    def test_legacy_sample_exports_and_default_drop_still_work(self):
        sample = parse_pdm((Path(__file__).parents[1] / "sample.pdm").read_bytes())
        store.save(sample)
        for fmt in ["xlsx", "csv", "md", "json"]:
            response = self.client.get(f"/api/v1/models/{sample.id}/export/{fmt}")
            self.assertEqual(response.status_code, 200)
            self.assertTrue(response.content)
        for dialect in ["mysql", "postgresql", "oracle", "sqlserver", "sqlite"]:
            response = self.client.get(f"/api/v1/models/{sample.id}/ddl", params={"dialect": dialect})
            self.assertEqual(response.status_code, 200)
            self.assertIn("DROP TABLE", response.text)
            self.assertEqual(response.text.count("CREATE TABLE "), 5)


if __name__ == "__main__":
    unittest.main()

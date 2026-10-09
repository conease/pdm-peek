import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.main import app
from app.note_text import read_note_text
from app.pdm_parser import parse_pdm
from app.storage import ModelStore, store


FIXTURE = Path(__file__).parent / "fixtures/notes.pdm"


class NoteTextTests(unittest.TestCase):
    def test_plain_text_and_markup_are_preserved_as_text(self):
        self.assertEqual(read_note_text(" 第一行\r\n<script>标签只是文本</script> ").text,
                         "第一行\n<script>标签只是文本</script>")
        self.assertEqual(read_note_text(None).text, "")

    def test_rtf_chinese_unicode_paragraphs_tabs_and_escaped_characters(self):
        text = read_note_text(r"{\rtf1\ansi\ansicpg936 \'d6\'d0\'ce\'c4\par \uc1\u20013?\u25991?\tab \{ok\}\\}").text
        self.assertEqual(text, "中文\n中文\t{ok}\\")
        self.assertEqual(read_note_text(r"{\rtf1\uc1\u-10179?\u-8704?}").text, "😀")

    def test_font_and_picture_payloads_do_not_leak_into_text(self):
        raw = r"{\rtf1{\fonttbl{\f0 Arial;}}{\pict\pngblip 01020304}正文\par 第二段}"
        self.assertEqual(read_note_text(raw).text, "正文\n第二段")

    def test_invalid_rtf_does_not_break_model_reading(self):
        result = read_note_text(r"{\rtf1\ansi\ansicpg99999 可读备注}")
        self.assertIn("可读备注", result.text)
        self.assertTrue(result.warnings)
        self.assertIn("正文", read_note_text(r"{\rtf1 正文").text)


class NotesTests(unittest.TestCase):
    def setUp(self):
        self.model = parse_pdm(FIXTURE.read_bytes())
        store.save(self.model)
        self.client = TestClient(app)
        self.base = f"/api/v1/models/{self.model.id}"

    def test_parser_preserves_notes_and_placements_without_counting_links_as_fks(self):
        self.assertEqual(len(self.model.tables), 3)
        self.assertEqual(len(self.model.references), 0)
        self.assertEqual(len(self.model.diagrams), 4)
        self.assertEqual(len(self.model.diagram_notes), 6)
        table = self.model.tables["order"]
        self.assertEqual(table.notes_count, 4)
        self.assertTrue(table.columns[1].has_notes)
        retention = [n for n in self.model.diagram_notes.values() if n.name == "订单归档规则"]
        self.assertEqual(len(retention), 2)
        self.assertEqual(len({n.id for n in retention}), 2)
        linked = next(n for n in retention if n.diagram_id == "order-diagram")
        self.assertEqual(linked.table_ids, ["order"])
        self.assertTrue(linked.source_rect)
        self.assertEqual(next(n for n in retention if n.diagram_id == "order-archive").table_ids, [])

    def test_note_symbols_read_referenced_text_objects_without_duplicate_root_notes(self):
        for object_type, attribute in [("Note", "Description"), ("Text", "Text"), ("Note", "Comment")]:
            with self.subTest(object_type=object_type, attribute=attribute):
                xml = f'''<Model xmlns:a="attribute" xmlns:c="collection" xmlns:o="object">
                  <o:Model Id="referenced-notes"><a:Name>Referenced notes</a:Name>
                    <c:Notes><o:{object_type} Id="body"><a:{attribute}>引用正文</a:{attribute}></o:{object_type}></c:Notes>
                    <c:FreeSymbols><o:NoteSymbol Id="symbol"><a:Name>说明</a:Name>
                      <c:Object><o:{object_type} Ref="body"/></c:Object>
                    </o:NoteSymbol></c:FreeSymbols>
                    <c:PhysicalDiagrams><o:PhysicalDiagram Id="diagram"><a:Name>来源图</a:Name>
                      <c:Symbols><o:NoteSymbol Ref="symbol"/></c:Symbols>
                    </o:PhysicalDiagram></c:PhysicalDiagrams>
                  </o:Model>
                </Model>'''
                model = parse_pdm(xml.encode())
                self.assertEqual(len(model.diagram_notes), 1)
                note = next(iter(model.diagram_notes.values()))
                self.assertEqual((note.name, note.text, note.diagram_id), ("说明", "引用正文", "diagram"))
                self.assertEqual(note.table_ids, [])

    def test_model_and_graph_do_not_convert_or_include_note_bodies(self):
        with patch("app.storage.read_note_text", side_effect=AssertionError("must be lazy")):
            detail = self.client.get(self.base).json()
            graph = self.client.get(self.base + "/graph").json()
            table = self.client.get("/api/v1/tables/order").json()
        self.assertEqual(detail["diagram_note_count"], 6)
        self.assertEqual(next(m for m in detail["modules"] if m["id"] == "orders")["diagram_note_count"], 4)
        self.assertEqual(next(m for m in detail["modules"] if m["id"] == "empty-module")["diagram_note_count"], 1)
        self.assertEqual(len(graph["nodes"]), 3)
        self.assertEqual(graph["edges"], [])
        self.assertEqual(table["notes_count"], 4)
        self.assertTrue(table["columns"][1]["has_notes"])
        for payload in [detail, graph, table]:
            self.assertNotIn("每笔订单", str(payload))
            self.assertNotIn("已完成订单", str(payload))

    def test_table_and_column_bodies_are_loaded_separately(self):
        response = self.client.get(self.base + "/tables/order/notes")
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertIn("\n可包含", data["table"]["description"])
        self.assertEqual([c["id"] for c in data["columns"]], ["order-id", "order-status"])
        self.assertNotIn("支付回调", str(data["columns"]))
        column = self.client.get(self.base + "/tables/order/columns/order-status/notes").json()
        self.assertTrue(column["description"].startswith("中文\n"))
        self.assertIn("幂等", column["annotation"])

    def test_note_scopes_pages_identity_and_unassigned_diagrams(self):
        cases = [("", 6), ("?module_id=orders", 4), ("?module_id=empty-module", 1),
                 ("?module_id=users", 1), ("?module_id=", 1), ("?diagram_id=order-diagram", 2),
                 ("?diagram_id=", 1), ("?module_id=users&diagram_id=order-diagram", 0)]
        for query, total in cases:
            with self.subTest(query=query):
                data = self.client.get(self.base + "/diagram-notes" + query).json()
                self.assertEqual(data["total"], total)
                self.assertTrue(all("text" not in n for n in data["items"]))
        page1 = self.client.get(self.base + "/diagram-notes?limit=2").json()
        page2 = self.client.get(self.base + "/diagram-notes?limit=2&offset=2").json()
        self.assertFalse({n["id"] for n in page1["items"]} & {n["id"] for n in page2["items"]})
        for note in page1["items"]:
            body = self.client.get(self.base + "/diagram-notes/" + note["id"]).json()
            self.assertTrue(body["text"])

    def test_invalid_ids_scopes_pagination_and_stale_model_revision(self):
        for path, status in [
            ("/tables/user/columns/order-status/notes", 404), ("/tables/missing/notes", 404),
            ("/diagram-notes/missing", 404), ("/diagram-notes?module_id=missing", 404),
            ("/diagram-notes?diagram_id=missing", 404), ("/diagram-notes?offset=-1", 422),
            ("/diagram-notes?limit=51", 422), ("/tables/order/notes?revision=old", 409),
        ]:
            self.assertEqual(self.client.get(self.base + path).status_code, status, path)
        self.assertEqual(self.client.get("/api/v1/models/missing/diagram-notes").status_code, 404)

    def test_conversion_cache_is_bounded_and_invalidated_on_reupload(self):
        local = ModelStore()
        local.save(self.model)
        with patch("app.storage.read_note_text", wraps=read_note_text) as convert:
            local.table_notes(self.model, self.model.tables["order"])
            calls = convert.call_count
            local.table_notes(self.model, self.model.tables["order"])
            self.assertEqual(convert.call_count, calls)
            changed = parse_pdm(FIXTURE.read_bytes())
            changed.tables["order"].description = "新版描述"
            local.save(changed)
            self.assertEqual(local.table_notes(changed, changed.tables["order"]).table.description, "新版描述")
        for i in range(150):
            local._read_note(changed, str(i), "test", "内容" * 10000)
        self.assertLessEqual(len(local._note_cache), 128)
        self.assertLessEqual(local._note_cache_chars, 2_000_000)

    def test_existing_sample_and_malformed_xml(self):
        sample = parse_pdm((FIXTURE.parents[2] / "sample.pdm").read_bytes())
        self.assertEqual(len(sample.tables), 5)
        self.assertEqual(len(sample.diagram_notes), 2)
        self.assertEqual(sample.tables["t_order"].notes_count, 4)
        with self.assertRaises(Exception):
            parse_pdm(b"<Model><broken></Model>")

    def test_long_note_full_text_is_not_truncated_or_added_to_overview(self):
        text = "完整段落：中文、符号与换行。\n" * 5000
        self.model.tables["order"].description = text
        store.save(self.model)
        self.assertNotIn(text[:100], self.client.get(self.base).text)
        self.assertEqual(self.client.get(self.base + "/tables/order/notes").json()["table"]["description"], text.strip())


if __name__ == "__main__":
    unittest.main()

"""Convert PDM note text for display. No source markup is sent as renderable HTML."""

import re
import codecs
from dataclasses import dataclass

from striprtf.striprtf import rtf_to_text


@dataclass(frozen=True)
class NoteText:
    text: str
    warnings: tuple[str, ...] = ()


def read_note_text(raw: str | None) -> NoteText:
    if not raw:
        return NoteText("")
    raw = raw.strip()
    warnings = []
    text = raw
    if re.match(r"^\{\\rtf\d", raw):
        def codepage(match):
            try:
                codecs.lookup("cp" + match[1])
                return match[0]
            except LookupError:
                warnings.append("备注包含未知字符编码，已使用兼容编码读取。")
                return r"\ansicpg1252"
        raw = re.sub(r"\\ansicpg(-?\d+)", codepage, raw)
        balance = 0
        malformed = False
        for match in re.finditer(r"\\[\\{}]|[{}]", raw):
            if match[0] == "{":
                balance += 1
            elif match[0] == "}":
                balance -= 1
                malformed = malformed or balance < 0
        if balance or malformed:
            warnings.append("备注的富文本分组不完整，已尽可能读取正文。")
        try:
            text = rtf_to_text(raw, errors="replace")
        except (LookupError, ValueError, IndexError, OverflowError):
            # Broken codepages/Unicode must not break the surrounding model or drop the note.
            try:
                repaired = re.sub(r"\\ansicpg-?\d+", r"\\ansicpg1252", raw)
                repaired = re.sub(r"\\u(-?\d+)", lambda m: "\\u" + str(int(m[1]) % 65536), repaired)
                text = rtf_to_text(repaired, errors="replace")
            except (LookupError, ValueError, IndexError, OverflowError):
                text = raw
            warnings.append("此备注的富文本格式异常，已尽可能保留可读内容。")
        # striprtf returns individual UTF-16 surrogate units for supplementary characters.
        text = text.encode("utf-16", "surrogatepass").decode("utf-16", "replace")
        if "\ufffd" in text:
            warnings.append("部分字符无法解码，已使用替代字符显示。")
    return NoteText(text.replace("\r\n", "\n").replace("\r", "\n").strip(), tuple(warnings))

"""Pure-Python PDF validation, text extraction, and clean Study Notes PDF export."""

from __future__ import annotations

import re
import textwrap
import zlib
from typing import Any, Dict, List


MAX_NOTE_PDF_BYTES = 10 * 1024 * 1024  # 10 MB per attached PDF


def validate_pdf_bytes(data: bytes) -> None:
    if not data:
        raise ValueError("Uploaded PDF file is empty.")
    if len(data) > MAX_NOTE_PDF_BYTES:
        raise ValueError("PDF exceeds maximum allowed size of 10 MB.")
    head = data.lstrip()[:8]
    if not head.startswith(b"%PDF-"):
        raise ValueError("Invalid PDF file: missing %PDF- header signature.")


def _unescape_pdf_literal(raw: str) -> str:
    out: List[str] = []
    i = 0
    n = len(raw)
    while i < n:
        ch = raw[i]
        if ch == "\\" and i + 1 < n:
            nxt = raw[i + 1]
            esc_map = {"n": "\n", "r": " ", "t": "\t", "\\": "\\", "(": "(", ")": ")", "b": "", "f": " "}
            if nxt in esc_map:
                out.append(esc_map[nxt])
                i += 2
                continue
            if nxt.isdigit():
                oct_digits = raw[i + 1 : i + 4]
                if re.fullmatch(r"[0-7]{1,3}", oct_digits):
                    out.append(chr(int(oct_digits, 8)))
                    i += 1 + len(oct_digits)
                    continue
        out.append(ch)
        i += 1
    return "".join(out)


def _extract_text_operators(stream_bytes: bytes) -> List[str]:
    text = stream_bytes.decode("latin-1", errors="ignore")
    chunks: List[str] = []
    # Literal strings before Tj / ' / "
    for m in re.finditer(r"\(((?:\\.|[^\\)])*)\)\s*(?:Tj|'|\" )", text.replace(')"', ') "')):
        val = _unescape_pdf_literal(m.group(1)).strip()
        if val:
            chunks.append(val)
    # Array text positioning operators [(...) -20 (...)] TJ
    for arr_m in re.finditer(r"\[(.*?)\]\s*TJ", text, re.DOTALL):
        parts = re.findall(r"\(((?:\\.|[^\\)])*)\)", arr_m.group(1))
        joined = "".join(_unescape_pdf_literal(p) for p in parts).strip()
        if joined:
            chunks.append(joined)
    return chunks


def extract_pdf_metadata_and_text(data: bytes, max_chars: int = 8000) -> Dict[str, Any]:
    """Inspect PDF page count and extract readable text from uncompressed/FlateDecode streams."""
    validate_pdf_bytes(data)
    page_hits = len(re.findall(rb"/Type\s*/Page\b(?!s)", data))
    root_counts = [int(m.group(1)) for m in re.finditer(rb"/Type\s*/Pages\b[^>]*?/Count\s+(\d+)", data, re.DOTALL)]
    max_root_count = max(root_counts) if root_counts else 0
    page_count = max(1, page_hits, min(max_root_count, 5000))

    extracted: List[str] = []
    for sm in re.finditer(rb"stream[ \t]*(?:\r\n|\r|\n)(.*?)(?:\r\n|\r|\n)?endstream", data, re.DOTALL):
        raw_stream = sm.group(1)
        extracted.extend(_extract_text_operators(raw_stream))
        # Try zlib decompression in case the stream is FlateDecode compressed
        for cand in (raw_stream, raw_stream.rstrip(b"\r\n")):
            try:
                decomp = zlib.decompress(cand)
                extracted.extend(_extract_text_operators(decomp))
                break
            except Exception:
                pass

    cleaned_lines: List[str] = []
    seen_last = ""
    for item in extracted:
        no_ctrl = "".join(ch for ch in item if ch in "\t " or ord(ch) >= 32)
        norm = re.sub(r"\s+", " ", no_ctrl).strip()
        if not norm or norm == seen_last:
            continue
        printable_ratio = sum(1 for c in norm if 32 <= ord(c) < 127) / len(norm)
        alnum_count = sum(1 for c in norm if c.isalnum())
        if printable_ratio >= 0.85 and alnum_count >= 1:
            cleaned_lines.append(norm)
            seen_last = norm

    full_text = "\n".join(cleaned_lines)[:max_chars]
    return {
        "pageCount": page_count,
        "extractedText": full_text,
    }


_UNICODE_TO_ASCII = str.maketrans(
    {
        "•": "*",
        "◦": "-",
        "—": "--",
        "–": "-",
        "−": "-",
        "→": "->",
        "←": "<-",
        "↔": "<->",
        "⇒": "=>",
        "≤": "<=",
        "≥": ">=",
        "≠": "!=",
        "×": "x",
        "÷": "/",
        "±": "+/-",
        "“": '"',
        "”": '"',
        "‘": "'",
        "’": "'",
        "…": "...",
        "\u00a0": " ",
    }
)


def _escape_pdf_output(line: str) -> str:
    trans = (line or "").translate(_UNICODE_TO_ASCII)
    ascii_line = trans.encode("latin-1", errors="replace").decode("latin-1")
    return ascii_line.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def generate_notes_pdf(title: str, notes: List[Dict[str, Any]], scratchpad: str = "") -> bytes:
    """Build a valid multi-page PDF 1.4 document from VIDORA Study Notes."""
    lines: List[tuple[str, int]] = [(f"VIDORA Study Notes: {title}", 14), ("", 10)]
    if notes:
        for idx, n in enumerate(notes, start=1):
            ntitle = str(n.get("title") or f"Note {idx}").strip()
            ntag = str(n.get("tag") or "Concept").strip()
            lines.append((f"{idx}. {ntitle} [{ntag}]", 11))
            body = str(n.get("body") or "").strip()
            for para in body.splitlines():
                clean_para = para.translate(_UNICODE_TO_ASCII)
                wrapped = textwrap.wrap(clean_para, width=84) or [""]
                for w in wrapped:
                    lines.append((f"   {w}", 10))
            code = str(n.get("code") or "").strip()
            if code:
                lines.append(("   Verilog Snippet:", 9))
                for cline in code.splitlines():
                    for w in textwrap.wrap(cline, width=84) or [""]:
                        lines.append((f"     {w}", 9))
            atts = n.get("attachments") or []
            if atts:
                names = ", ".join(str(a.get("filename", "attachment.pdf")) for a in atts if isinstance(a, dict))
                if names:
                    lines.append((f"   Attached PDFs: {names}", 9))
            lines.append(("", 9))
    else:
        lines.append(("No structured notes added yet.", 10))

    if scratchpad.strip():
        lines.append(("Quick Revision Scratchpad:", 12))
        for para in scratchpad.strip().splitlines():
            clean_para = para.translate(_UNICODE_TO_ASCII)
            for w in textwrap.wrap(clean_para, width=84) or [""]:
                lines.append((f"  {w}", 10))

    # Paginate dynamically by exact vertical y-coordinate so tall headings never clip
    pages_lines: List[List[tuple[str, int]]] = []
    cur: List[tuple[str, int]] = []
    y_cursor = 750
    for txt, sz in lines:
        step = max(13, sz + 4)
        if y_cursor - step < 52 and cur:
            pages_lines.append(cur)
            cur = []
            y_cursor = 750
        cur.append((txt, sz))
        y_cursor -= step
    if cur or not pages_lines:
        pages_lines.append(cur)

    # Objects: 1=Catalog, 2=Pages, 3=Font, then per-page Content & Page pairs
    objects: List[bytes] = []
    # placeholders inserted cleanly
    page_obj_nums: List[int] = []
    content_obj_nums: List[int] = []
    next_id = 4
    for _ in pages_lines:
        page_obj_nums.append(next_id)
        content_obj_nums.append(next_id + 1)
        next_id += 2

    objects.append(b"<< /Type /Catalog /Pages 2 0 R >>")
    kids = " ".join(f"{pid} 0 R" for pid in page_obj_nums)
    objects.append(f"<< /Type /Pages /Kids [ {kids} ] /Count {len(pages_lines)} >>".encode("latin-1"))
    objects.append(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")

    for pid, cid, plines in zip(page_obj_nums, content_obj_nums, pages_lines):
        objects.append(
            f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents {cid} 0 R >>".encode(
                "latin-1"
            )
        )
        ops = ["BT"]
        y = 750
        for txt, sz in plines:
            ops.append(f"/F1 {sz} Tf")
            ops.append(f"1 0 0 1 46 {y} Tm")
            ops.append(f"({_escape_pdf_output(txt)}) Tj")
            y -= max(13, sz + 4)
        ops.append("ET")
        stream_data = "\n".join(ops).encode("latin-1")
        objects.append(f"<< /Length {len(stream_data)} >>\nstream\n".encode("latin-1") + stream_data + b"\nendstream")

    buf = bytearray(b"%PDF-1.4\n")
    offsets: List[int] = [0]
    for obj_id, obj_bytes in enumerate(objects, start=1):
        offsets.append(len(buf))
        buf.extend(f"{obj_id} 0 obj\n".encode("latin-1"))
        buf.extend(obj_bytes)
        buf.extend(b"\nendobj\n")

    xref_pos = len(buf)
    buf.extend(f"xref\n0 {len(objects) + 1}\n".encode("latin-1"))
    buf.extend(b"0000000000 65535 f \n")
    for off in offsets[1:]:
        buf.extend(f"{off:010d} 00000 n \n".encode("latin-1"))
    buf.extend(
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("latin-1")
    )
    return bytes(buf)

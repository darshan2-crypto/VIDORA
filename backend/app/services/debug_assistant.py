"""Module 10: Scoped AI & Deterministic Verilog/SystemVerilog Debugging Assistant."""

from __future__ import annotations

import difflib
import ipaddress
import json
import math
import os
import re
import socket
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Dict, List, Optional, Tuple

from app.config import get_settings


SAFE_CODE_FILE_RE = re.compile(r"^[a-zA-Z0-9_][a-zA-Z0-9_./-]*\.(?:v|sv|vh|svh)$", re.IGNORECASE)

_DIAGNOSTIC_PATTERNS = [
    (
        re.compile(r"^(?P<file>[^:\s]+):(?P<line>\d+):\s*syntax error", re.IGNORECASE),
        "error",
        "Syntax Error",
        "The Verilog parser encountered an unexpected token near this line.",
        "Check for a missing semicolon ';', unmatched 'begin'/'end', missing 'endmodule', or misplaced parenthesis.",
    ),
    (
        re.compile(r"^(?P<file>[^:\s]+):(?P<line>\d+):\s*error:\s*Unknown module type:\s*(?P<sym>\S+)", re.IGNORECASE),
        "error",
        "Missing Module Definition",
        "Instantiated module '{sym}' could not be found in the compiled source files.",
        "Verify the module name spelling and ensure the file defining 'module {sym}(...);' is included in this project.",
    ),
    (
        re.compile(r"^(?P<file>[^:\s]+):(?P<line>\d+):\s*error:\s*Port\s+(?P<sym>\S+)\s+of module", re.IGNORECASE),
        "error",
        "Port Mismatch",
        "Module instantiation port '{sym}' does not match the module definition.",
        "Check port names, directions (input/output/inout), and connection order in the module header and instantiation.",
    ),
    (
        re.compile(r"^(?P<file>[^:\s]+):(?P<line>\d+):\s*error:\s*(?P<sym>\S+)\s+is not a valid l-value", re.IGNORECASE),
        "error",
        "Invalid Assignment Target (wire vs reg)",
        "Signal '{sym}' is being assigned inside an 'always' or 'initial' procedural block, but it is declared as a 'wire' (or implicit net) instead of 'reg'/'logic'.",
        "Declare 'reg {sym};' (or 'output reg {sym}' / SystemVerilog 'logic {sym}') when driving it inside 'always' or 'initial'. Keep 'wire' for 'assign' and module port connections.",
    ),
    (
        re.compile(r"^(?P<file>[^:\s]+):(?P<line>\d+):\s*error:\s*Unable to bind wire/reg/memory\s+`(?P<sym>[^']+)'", re.IGNORECASE),
        "error",
        "Undeclared Signal",
        "Signal '{sym}' is referenced before being declared in the current module scope.",
        "Add a 'wire' or 'reg' declaration for '{sym}' (with matching bit width if it is a vector).",
    ),
    (
        re.compile(r"^(?P<file>[^:\s]+):(?P<line>\d+):\s*warning:\s*Port\s+.*width|concatenation.*width|mismatch", re.IGNORECASE),
        "warning",
        "Bit-Width Mismatch",
        "Connected expressions or ports have different bit widths, which can silently truncate MSBs or zero-pad.",
        "Match vector widths explicitly (e.g., [3:0] to [3:0]) or slice/concatenate intentionally (e.g., {{4'b0, sig}}).",
    ),
    (
        re.compile(r"^(?P<file>[^:\s]+):(?P<line>\d+):\s*error:\s*Variable\s+(?P<sym>\S+)\s+cannot be driven by continuous", re.IGNORECASE),
        "error",
        "Continuous Assignment to 'reg'",
        "Signal '{sym}' is declared as 'reg', so it cannot be driven by a continuous 'assign' statement in Verilog-2005.",
        "Change '{sym}' to 'wire' if driven by 'assign' or a module output, or move the assignment into an 'always @(*)' block.",
    ),
    (
        re.compile(r"^(?P<file>[^:\s]+):(?P<line>\d+):\s*(?:error|warning):.*signed", re.IGNORECASE),
        "warning",
        "Signed / Unsigned Mismatch",
        "Arithmetic or comparison mixes signed values/negative literals with unsigned signals.",
        "Declare signed signals explicitly using 'signed' (e.g., 'input wire signed [7:0] a' or 'reg signed [7:0] x').",
    ),
    (
        re.compile(r"^(?P<file>[^:\s]+):(?P<line>\d+):\s*error:.*invalid port declaration separator", re.IGNORECASE),
        "error",
        "Invalid Port Separator (Use ',' Not ';')",
        "ANSI module port lists separate ports with commas (','), not semicolons (';'), and the final port before ');' must have no trailing comma or semicolon.",
        "Replace ';' between ports with ',' and remove any trailing ',' or ';' before ');'.",
    ),
    (
        re.compile(r"^(?P<file>[^:\s]+):(?P<line>\d+):\s*error:\s*Syntax error in variable list", re.IGNORECASE),
        "error",
        "Declaration Syntax Error (Missing ';')",
        "A variable or signal declaration (such as 'integer', 'reg', or 'wire') is missing a terminating semicolon ';' or has an extra separator.",
        "Inspect the declaration lines above the reported line and ensure each terminates cleanly with ';'.",
    ),
    (
        re.compile(r"^(?P<file>[^:\s]+):(?P<line>\d+):\s*error:\s*Malformed statement", re.IGNORECASE),
        "error",
        "Malformed Statement (Check Preceding ';')",
        "The compiler failed parsing this statement, typically because a previous statement (like 'always #5 clk = ~clk') is missing a semicolon ';' or block wrapper.",
        "Inspect this line and the preceding non-blank line for a missing semicolon ';', missing 'begin'/'end', or stray operator.",
    ),
    (
        re.compile(r"^(?P<file>[^:\s]+):(?P<line>\d+):\s*error:\s*Invalid module (?:item|instantiation)", re.IGNORECASE),
        "error",
        "Invalid Module Item / Unclosed Block Above",
        "A procedural statement or port expression appeared at module scope, often triggered when a missing ';' or unmatched 'begin'/'end' breaks 'initial'/'always' above.",
        "Check immediately above this line for a missing ';' on 'always'/'assign'/instantiations or an extra/missing 'begin'/'end'.",
    ),
]


def validate_target_code_file(path: str) -> str:
    """Strictly validate that Debug Assistant only reads/edits an HDL code file inside project scope."""
    clean = (path or "").replace("\\", "/").strip().lstrip("/")
    if not clean or ".." in clean.split("/") or not SAFE_CODE_FILE_RE.match(clean):
        raise ValueError(
            f"Debug Assistant edit access is strictly restricted to valid HDL code files (.v/.sv/.vh/.svh); rejected '{path}'."
        )
    return clean


def analyze_compile_and_rtl(
    files: List[Dict[str, str]],
    compile_stderr: str = "",
    sim_stderr: str = "",
) -> List[dict]:
    """Produce structured diagnostics from compiler output and static RTL heuristics."""
    diagnostics: List[dict] = []

    for raw_line in (compile_stderr + "\n" + sim_stderr).splitlines():
        line = raw_line.strip()
        if not line:
            continue

        matched = False
        for pattern, severity, title, explanation, suggestion in _DIAGNOSTIC_PATTERNS:
            m = pattern.search(line)
            if m:
                groups = m.groupdict()
                sym = groups.get("sym", "")
                diagnostics.append(
                    {
                        "source": "compiler",
                        "severity": severity,
                        "file": groups.get("file", ""),
                        "line": int(groups["line"]) if groups.get("line") else None,
                        "title": title,
                        "message": line,
                        "explanation": explanation.format(sym=sym),
                        "suggestion": suggestion.format(sym=sym),
                    }
                )
                matched = True
                break

        if not matched:
            generic = re.match(r"^(?P<file>[^:\s]+):(?P<line>\d+):\s*(?P<kind>error|warning|sorry):\s*(?P<msg>.+)$", line, re.IGNORECASE)
            if generic:
                kind = generic.group("kind").lower()
                sev = "warning" if kind == "warning" else "error"
                explanation = "Compiler reported a diagnostic at this line."
                suggestion = "Inspect syntax, signal declarations, and Verilog-2005/2012 compatibility around this line."
                if "sorry:" in line.lower():
                    explanation = "Icarus Verilog does not support this specific construct in the selected standard mode."
                    suggestion = "Switch standard to SystemVerilog (-g2012) if using SV features, or rewrite using Verilog-2005 constructs."
                diagnostics.append(
                    {
                        "source": "compiler",
                        "severity": sev,
                        "file": generic.group("file"),
                        "line": int(generic.group("line")),
                        "title": "Compiler Warning" if sev == "warning" else "Compiler Error",
                        "message": line,
                        "explanation": explanation,
                        "suggestion": suggestion,
                    }
                )

    for f in files:
        path = f.get("path", "")
        content = f.get("content", "")
        if not path.endswith((".v", ".sv")):
            continue

        is_testbench = "tb_" in path.lower() or "_tb" in path.lower() or "$dumpfile" in content or "initial begin" in content
        lines = content.splitlines()

        in_seq_always = False
        seq_depth = 0
        awaiting_single_stmt = False
        for idx, line in enumerate(lines, start=1):
            stripped = re.sub(r"//.*$", "", line).strip()
            if not stripped:
                continue

            if re.search(r"\b(?:always\s*@\s*\(\s*(pos|neg)edge|always_ff\s*@\s*\(\s*(pos|neg)edge)\b", stripped):
                in_seq_always = True
                seq_depth = len(re.findall(r"\bbegin\b", stripped)) - len(re.findall(r"\bend\b", stripped))
                # Detect begin-less single-line statement right on the header vs next line
                after_hdr = re.sub(r"^\s*(?:always|always_ff)\s*@\s*\([^)]*\)\s*", "", stripped).strip()
                if after_hdr:
                    awaiting_single_stmt = False
                    if not re.search(r"\bbegin\b", after_hdr):
                        if (
                            not is_testbench
                            and re.search(r"^[a-zA-Z_][a-zA-Z0-9_\[\]:]*\s*(?<![!<>=])=(?![=])\s*", after_hdr)
                            and not after_hdr.startswith(("for", "integer", "localparam", "parameter"))
                        ):
                            diagnostics.append(
                                {
                                    "source": "rtl_lint",
                                    "severity": "warning",
                                    "file": path,
                                    "line": idx,
                                    "title": "Blocking Assignment '=' in Sequential Block",
                                    "message": f"Line {idx}: Blocking assignment '=' used inside edge-triggered always block.",
                                    "explanation": "In sequential flip-flop blocks (always @(posedge clk)), blocking '=' executes immediately and can cause race conditions between simulation and synthesized hardware.",
                                    "suggestion": "Use non-blocking assignment '<=' for flip-flop registers inside edge-triggered always blocks (e.g., q <= d;).",
                                }
                            )
                        in_seq_always = False
                else:
                    awaiting_single_stmt = True
                continue

            if in_seq_always:
                if awaiting_single_stmt:
                    if re.search(r"\bbegin\b", stripped):
                        awaiting_single_stmt = False
                        seq_depth += len(re.findall(r"\bbegin\b", stripped)) - len(re.findall(r"\bend\b", stripped))
                        continue
                    # Single statement inside begin-less always @(posedge clk)
                    stmt = re.sub(r"^(?:else\s+)?(?:if\s*\([^)]*\)\s*)?", "", stripped).strip()
                    if (
                        not is_testbench
                        and re.search(r"^[a-zA-Z_][a-zA-Z0-9_\[\]:]*\s*(?<![!<>=])=(?![=])\s*", stmt)
                        and not stmt.startswith(("for", "integer", "localparam", "parameter"))
                    ):
                        diagnostics.append(
                            {
                                "source": "rtl_lint",
                                "severity": "warning",
                                "file": path,
                                "line": idx,
                                "title": "Blocking Assignment '=' in Sequential Block",
                                "message": f"Line {idx}: Blocking assignment '=' used inside edge-triggered always block.",
                                "explanation": "In sequential flip-flop blocks (always @(posedge clk)), blocking '=' executes immediately and can cause race conditions between simulation and synthesized hardware.",
                                "suggestion": "Use non-blocking assignment '<=' for flip-flop registers inside edge-triggered always blocks (e.g., q <= d;).",
                            }
                        )
                    if not stripped.endswith(")") and ";" in stripped and not stripped.startswith(("if", "else")):
                        in_seq_always = False
                        awaiting_single_stmt = False
                    elif ";" in stripped and "if" not in stripped:
                        in_seq_always = False
                        awaiting_single_stmt = False
                    continue

                seq_depth += len(re.findall(r"\bbegin\b", stripped))
                seq_depth -= len(re.findall(r"\bend\b", stripped))
                stmt = re.sub(r"^(?:else\s+)?(?:if\s*\([^)]*\)\s*)?", "", stripped).strip()
                if (
                    not is_testbench
                    and re.search(r"^[a-zA-Z_][a-zA-Z0-9_\[\]:]*\s*(?<![!<>=])=(?![=])\s*", stmt)
                    and not stmt.startswith(("for", "integer", "localparam", "parameter"))
                ):
                    diagnostics.append(
                        {
                            "source": "rtl_lint",
                            "severity": "warning",
                            "file": path,
                            "line": idx,
                            "title": "Blocking Assignment '=' in Sequential Block",
                            "message": f"Line {idx}: Blocking assignment '=' used inside edge-triggered always block.",
                            "explanation": "In sequential flip-flop blocks (always @(posedge clk)), blocking '=' executes immediately and can cause race conditions between simulation and synthesized hardware.",
                            "suggestion": "Use non-blocking assignment '<=' for flip-flop registers inside edge-triggered always blocks (e.g., q <= d;).",
                        }
                    )
                if seq_depth <= 0 and re.search(r"\bend\b", stripped):
                    in_seq_always = False

            if re.search(r"\balways\s*@\s*\(\s*\*\s*\)", stripped):
                window = "\n".join(lines[idx - 1 : min(len(lines), idx + 12)])
                if "<=" in window and "always @" not in "\n".join(lines[idx : min(len(lines), idx + 2)]):
                    diagnostics.append(
                        {
                            "source": "rtl_lint",
                            "severity": "info",
                            "file": path,
                            "line": idx,
                            "title": "Non-Blocking '<=' Near Combinational Block",
                            "message": f"Line {idx}: Ensure combinational 'always @(*)' blocks use blocking '=' assignments.",
                            "explanation": "Combinational always blocks model logic gates and typically use blocking '=' assignments for predictable evaluation within the same delta cycle.",
                            "suggestion": "Use '=' inside 'always @(*)' and reserve '<=' for clocked 'always @(posedge clk)' blocks.",
                        }
                    )

        if re.search(r"#\d+", content) and "`timescale" not in content:
            diagnostics.append(
                {
                    "source": "rtl_lint",
                    "severity": "info",
                    "file": path,
                    "line": 1,
                    "title": "Missing `timescale Directive",
                    "message": "Delay '#...' used without an explicit `timescale directive.",
                    "explanation": "Without `timescale, simulators default to implementation-defined time units, which affects VCD timestamps.",
                    "suggestion": "Add `timescale 1ns/1ps at the top of your testbench file.",
                }
            )

        if is_testbench and "$finish" not in content and "$stop" not in content:
            diagnostics.append(
                {
                    "source": "rtl_lint",
                    "severity": "warning",
                    "file": path,
                    "line": 1,
                    "title": "Testbench Missing $finish",
                    "message": "Testbench does not call $finish; simulations with free-running clocks may hit the execution timeout.",
                    "explanation": "A clock generator using 'always #5 clk = ~clk;' runs forever unless an initial block terminates simulation with $finish.",
                    "suggestion": "Add $finish; at the end of your stimulus initial block.",
                }
            )

        # Detect mismatched $dumpvars(level, target) scope in testbench (causes empty or 1-signal VCD)
        if is_testbench:
            tb_mod_m = re.search(r"\bmodule\s+([a-zA-Z_]\w*)\b", content)
            tb_mod_name = tb_mod_m.group(1) if tb_mod_m else None
            if tb_mod_name:
                for dm in re.finditer(r"\$dumpvars\s*\(\s*\d+\s*,\s*([a-zA-Z_]\w*)\s*\)", content):
                    dump_target = dm.group(1)
                    if dump_target != tb_mod_name:
                        is_scalar_decl = bool(re.search(rf"\b(?:reg|wire|logic)\b[^;]*\b{re.escape(dump_target)}\b", content))
                        is_inst = bool(re.search(rf"\b[a-zA-Z_]\w*\s+(?:#\s*\([^)]*\)\s*)?{re.escape(dump_target)}\s*\(", content))
                        if is_scalar_decl or not is_inst:
                            line_no = content[: dm.start()].count("\n") + 1
                            diagnostics.append(
                                {
                                    "source": "rtl_lint",
                                    "severity": "warning",
                                    "file": path,
                                    "line": line_no,
                                    "title": "$dumpvars Scope Mismatch (Incomplete Waveform)",
                                    "message": f"Line {line_no}: '$dumpvars(..., {dump_target})' does not match testbench module '{tb_mod_name}'.",
                                    "explanation": (
                                        f"Your testbench module is named '{tb_mod_name}', but $dumpvars targets '{dump_target}'. "
                                        "When targeting an unrelated scalar variable or nonexistent module name, VCD waveforms omit clock and bus signals."
                                    ),
                                    "suggestion": f"Use $dumpvars(0, {tb_mod_name}); (and remove any dummy 'reg {dump_target};' declaration).",
                                }
                            )

        # Detect operator / sign typos (=</=>/=! / '=' inside condition / unsigned '< 0')
        for idx, line in enumerate(lines, start=1):
            code_only = re.sub(r"//.*$", "", line)
            code_only = re.sub(r'"(?:\\.|[^"\\])*"', '""', code_only)
            if "=<" in code_only or re.search(r"[a-zA-Z0-9_\])]\s*=>\s*[a-zA-Z0-9_(\-']", code_only) or "=!" in code_only:
                diagnostics.append(
                    {
                        "source": "rtl_lint",
                        "severity": "error",
                        "file": path,
                        "line": idx,
                        "title": "Invalid Operator / Sign Typo",
                        "message": f"Line {idx}: Detected malformed operator ('=<', '=>', or '=!').",
                        "explanation": "Verilog uses '<=' for non-blocking assignment or less-than-or-equal, '>=' for greater-than-or-equal, and '!=' for inequality.",
                        "suggestion": "Replace '=<' with '<=', '=>' with '>=', and '=!' with '!='.",
                    }
                )
            if re.search(r"\b(?:if|else\s+if|while)\s*\([^)]*[a-zA-Z_]\w*\s*(?<![!<>=])=(?![=])[^)]*\)", code_only):
                diagnostics.append(
                    {
                        "source": "rtl_lint",
                        "severity": "error",
                        "file": path,
                        "line": idx,
                        "title": "Assignment '=' Inside Condition",
                        "message": f"Line {idx}: Assignment operator '=' used inside an 'if'/'while' condition.",
                        "explanation": "Conditions must test equality with '==' or '===' rather than assignment '='.",
                        "suggestion": "Use '==' (or '===') inside the condition expression.",
                    }
                )
            neg_cmp = re.search(r"\b([a-zA-Z_]\w*)\s*(?:<|<=|>|>=)\s*-\s*\d+|\b([a-zA-Z_]\w*)\s*<\s*0\b", code_only)
            if neg_cmp:
                sig_n = neg_cmp.group(1) or neg_cmp.group(2)
                if sig_n and not re.search(rf"\bsigned\b[^;,\n]*\b{re.escape(sig_n)}\b", content):
                    diagnostics.append(
                        {
                            "source": "rtl_lint",
                            "severity": "warning",
                            "file": path,
                            "line": idx,
                            "title": "Unsigned Signal Compared With Negative / Zero Bound",
                            "message": f"Line {idx}: '{sig_n}' is unsigned when compared against a negative value or '< 0'.",
                            "explanation": "Unsigned vectors can never be less than 0 in Verilog; comparisons like 'x < 0' always evaluate to false unless 'x' is declared 'signed'.",
                            "suggestion": f"Declare '{sig_n}' as 'signed' (e.g., 'reg signed [...]' or 'input wire signed [...]').",
                        }
                    )

    return diagnostics


def _retype_signal_decl(
    code: str,
    sig: str,
    from_kinds: Tuple[str, ...],
    to_kind: str,
    add_signed: bool = False,
) -> Tuple[str, bool]:
    """Safely retype or mark signed a single signal, splitting comma lists cleanly so neighbor signals are untouched."""
    sig_esc = re.escape(sig)
    changed = False

    # 1. Handle ANSI/module header or standalone port lines like `output reg [3:0] sum`
    if to_kind in ("wire", "reg", "logic"):
        def _port_sub(m: re.Match) -> str:
            nonlocal changed
            prefix_dir = m.group(1)
            cur_kind = (m.group(2) or "").strip()
            cur_signed = (m.group(3) or "").strip()
            width = (m.group(4) or "").strip()
            name = m.group(5)
            kind_ok = cur_kind in from_kinds or (cur_kind == "" and "" in from_kinds) or (add_signed and cur_signed != "signed")
            if not kind_ok:
                return m.group(0)
            new_kind = to_kind if (cur_kind in from_kinds or (cur_kind == "" and "" in from_kinds)) else cur_kind
            new_signed = "signed" if (add_signed or cur_signed == "signed") else ""
            parts = [prefix_dir]
            if new_kind:
                parts.append(new_kind)
            if new_signed:
                parts.append(new_signed)
            if width:
                parts.append(width)
            parts.append(name)
            changed = True
            return " ".join(parts)

        code = re.sub(
            rf"\b(output|input|inout)\b\s*(?:(wire|reg|logic)\s+)?(?:(signed)\s+)?(\[[^\]]+\]\s*)?\b({sig_esc})\b(?!\s*,)",
            _port_sub,
            code,
        )
        if changed:
            return code, True

    # 2. Scan module-body declaration lines (preserve comma-separated neighbor signals)
    lines = code.splitlines(keepends=True)
    for li, raw in enumerate(lines):
        mc = re.match(r"^(.*?)(\s*//[^\r\n]*)?(\r?\n)?$", raw)
        c_seg = mc.group(1) if mc else raw
        c_cmt = (mc.group(2) or "") if mc else ""
        c_eol = (mc.group(3) or "") if mc else ""

        dm = re.match(
            r"^([ \t]*)(?:(input|output|inout)\s+)?(reg|wire|logic|integer)\b(\s+signed)?(\s*\[[^\]]+\])?\s+([^;]+);\s*$",
            c_seg,
        )
        if not dm or dm.group(2):
            continue
        indent = dm.group(1)
        cur_kind = dm.group(3)
        cur_signed = (dm.group(4) or "").strip()
        width = (dm.group(5) or "").strip()
        items = [it.strip() for it in dm.group(6).split(",") if it.strip()]
        target_idx = -1
        for idx_it, it in enumerate(items):
            if re.match(rf"^({sig_esc})\b(?:\s*\[|\s*=|$)", it):
                target_idx = idx_it
                break
        if target_idx == -1:
            continue

        kind_matches = cur_kind in from_kinds
        needs_signed = add_signed and cur_signed != "signed"
        if not kind_matches and not needs_signed:
            continue

        new_kind = to_kind if kind_matches else cur_kind
        new_signed = "signed" if (add_signed or cur_signed == "signed") else ""
        target_item = items[target_idx]

        def _fmt_decl(k: str, s: str, w: str, body: str) -> str:
            toks = [k]
            if s and k != "integer":
                toks.append(s)
            if w and k != "integer":
                toks.append(w)
            toks.append(body)
            return f"{indent}{' '.join(toks)};"

        if len(items) == 1:
            new_line = _fmt_decl(new_kind, new_signed, width, target_item) + c_cmt + c_eol
            if new_line != raw:
                lines[li] = new_line
                return "".join(lines), True
        else:
            remaining = [it for k_i, it in enumerate(items) if k_i != target_idx]
            kept_line = _fmt_decl(cur_kind, cur_signed, width, ", ".join(remaining)) + c_cmt + (c_eol or "\n")
            split_line = _fmt_decl(new_kind, new_signed, width, target_item) + (c_eol or "\n")
            lines[li] = kept_line + split_line
            return "".join(lines), True

    return code, changed


_VERILOG_KEYWORDS = frozenset({
    "module", "endmodule", "input", "output", "inout", "wire", "reg", "logic",
    "signed", "unsigned", "integer", "real", "time", "genvar", "parameter",
    "localparam", "defparam", "assign", "always", "always_comb", "always_ff",
    "always_latch", "initial", "begin", "end", "if", "else", "for", "while",
    "repeat", "forever", "case", "casex", "casez", "endcase", "default",
    "function", "endfunction", "task", "endtask", "generate", "endgenerate",
    "posedge", "negedge", "or", "and", "not", "nand", "nor", "xor", "xnor",
    "buf", "return", "fork", "join", "wait", "disable", "specify", "endspecify",
})


def _sub_outside_strings(seg: str, transform) -> str:
    """Apply transform only to non-string portions of a single line segment."""
    parts = re.split(r'("(?:\\.|[^"\\])*")', seg)
    for pi in range(0, len(parts), 2):
        parts[pi] = transform(parts[pi])
    return "".join(parts)


_SUFFIX_NAME_KW = frozenset({"reg", "wire", "logic", "in", "out", "time"})


def _join_space_broken_ident(phrase: str, allow_suffix_kw: bool = False) -> Optional[str]:
    tokens = [t for t in re.split(r"\s+", phrase.strip()) if t]
    if len(tokens) < 2:
        return None
    if not all(re.match(r"^[a-zA-Z_][a-zA-Z0-9_]*$", t) for t in tokens):
        return None
    blocked_first = _VERILOG_KEYWORDS
    blocked_rest = (_VERILOG_KEYWORDS - _SUFFIX_NAME_KW) if allow_suffix_kw else _VERILOG_KEYWORDS
    if tokens[0].lower() in blocked_first or any(t.lower() in blocked_rest for t in tokens[1:]):
        return None
    joined = "_".join(t.strip("_") or t for t in tokens)
    joined = re.sub(r"_+", "_", joined)
    return joined


def _repair_ocr_and_structure(
    file_path: str,
    content: str,
    ctx_files: List[Dict[str, str]],
    changes: List[str],
) -> str:
    """Repair common OCR/copy-paste corruptions, unwrapped headers, and broken testbench blocks."""
    patched = content

    # 1. Strip illegal trailing ';' on preprocessor directives such as `timescale 1ns/1ps;
    ts_fixed, ts_cnt = re.subn(
        r"^(\s*`(?:timescale|define|include)\s+[^;\r\n]+?)\s*;(\s*(?://.*)?)$",
        r"\1\2",
        patched,
        flags=re.MULTILINE,
    )
    if ts_cnt > 0 and ts_fixed != patched:
        patched = ts_fixed
        changes.append("Removed illegal ';' after compiler directive (e.g. `timescale).")

    # 2. Quarantine garbled orphaned display/string fragments at statement level (e.g. leading `%0d", ...`)
    #    and repair broken/unclosed $display/$monitor strings + OCR task names.
    q_lines = patched.splitlines(keepends=True)
    quarantined = 0
    display_repaired = 0
    for qi, raw_q in enumerate(q_lines):
        m_qe = re.match(r"^(.*?)(\r?\n)?$", raw_q)
        body_q = m_qe.group(1) if m_qe else raw_q
        eol_q = (m_qe.group(2) or "") if m_qe else ""
        stripped_q = body_q.strip()
        if not stripped_q or stripped_q.startswith("//"):
            continue

        # Orphaned fragment starting with `%0d"` / `",` outside any display call
        if (
            re.match(r'^%[0-9]*[a-zA-Z]*"', stripped_q)
            or ('%0d"' in stripped_q and not re.search(r"(?:\$|[sS])(?:display|dlsplay|dispaly|dispay|monitor|write|strobe|fdisplay|fwrite|sformat)\s*\(", stripped_q))
        ):
            indent_q = body_q[: len(body_q) - len(body_q.lstrip())]
            q_lines[qi] = f"{indent_q}// [AI quarantined garbled OCR fragment]: {stripped_q}{eol_q}"
            quarantined += 1
            continue

        # Normalize OCR task/keyword glitches like Sdisplay/sdisplay and $stop:/$finish:
        fixed_q = body_q
        fixed_q = _sub_outside_strings(
            fixed_q,
            lambda s: re.sub(
                r"(?<![a-zA-Z0-9_$])[sS](?:display|dlsplay|dispaly|dispay)\b|\$dlsplay\b",
                "$display",
                s,
            ),
        )
        fixed_q = _sub_outside_strings(
            fixed_q,
            lambda s: re.sub(r"(?<![a-zA-Z0-9_$])[sS]monitor\b", "$monitor", s),
        )
        fixed_q = _sub_outside_strings(
            fixed_q,
            lambda s: re.sub(r"(\$(?:stop|finish))\s*:", r"\1;", s),
        )

        # Fix unclosed string literals inside $display/$monitor/$write/$strobe calls
        if re.search(r"\$(?:display|monitor|write|strobe)\s*\(", fixed_q):
            # Split off obvious trailing `// comment` when quotes are unbalanced
            quote_count = len(re.findall(r'(?<!\\)"', fixed_q))
            cmt_tail = ""
            code_part = fixed_q
            if quote_count % 2 == 1:
                m_tail_cmt = re.search(r"(\s+//[^\r\n]*)$", code_part)
                if m_tail_cmt:
                    cmt_tail = m_tail_cmt.group(1)
                    code_part = code_part[: m_tail_cmt.start(1)]
                code_part = re.sub(r"\\+\s+(?=%|$)", r"\\t ", code_part)
                code_part = code_part.replace("%@d", "%0d").replace("\\E", "\\t")
                # Replace stray `]` right before `%` table column if used instead of `|`
                code_part = re.sub(r"\s+\]\s+(?=%[bhdoxBHD])", " | ", code_part)
                code_part = re.sub(r"\s*;\s*$", "", code_part.rstrip())
                if not code_part.endswith('"'):
                    code_part = code_part + '"'
                if not code_part.endswith(");"):
                    code_part = code_part + ");"
                fixed_q = code_part + cmt_tail
                display_repaired += 1
        if fixed_q != body_q:
            if display_repaired == 0 and fixed_q != body_q:
                display_repaired += 1
            q_lines[qi] = fixed_q + eol_q
    if quarantined > 0 or display_repaired > 0:
        patched = "".join(q_lines)
        if quarantined > 0:
            changes.append(f"Quarantined {quarantined} garbled non-Verilog OCR fragment line(s).")
        if display_repaired > 0:
            changes.append("Repaired broken '$display'/'$stop' syntax or unclosed string literal(s).")

    # 3. Repair OCR radix/binary literals (`1'bl` -> `1'b1`, `8 bo` -> `8'b0`, `4 b0101` -> `4'b0101`)
    lit_lines = patched.splitlines(keepends=True)
    lit_changed = False
    for li, raw_l in enumerate(lit_lines):
        m_lc = re.match(r"^(.*?)(\s*//[^\r\n]*)?(\r?\n)?$", raw_l)
        seg = m_lc.group(1) if m_lc else raw_l
        cmt = (m_lc.group(2) or "") if m_lc else ""
        eol = (m_lc.group(3) or "") if m_lc else ""

        def _fix_lits(s: str) -> str:
            def _norm_bin(m: re.Match) -> str:
                w, rad, bits = m.group(1), m.group(2).lower(), m.group(3)
                if re.search(r"[oOlI]", bits) or "'" not in m.group(0) or " " in m.group(0):
                    norm = bits.replace("o", "0").replace("O", "0").replace("l", "1").replace("I", "1")
                    return f"{w}'{rad}{norm}"
                return m.group(0)

            s = re.sub(r"\b(\d+)\s*'\s*([bB])\s*([01xXzZoOlI_]+)\b", _norm_bin, s)
            s = re.sub(r"\b(\d+)\s+([bB])([oO01lI][01oOlI]{0,31})\b", _norm_bin, s)
            return s

        new_seg = _sub_outside_strings(seg, _fix_lits)
        if new_seg != seg:
            lit_lines[li] = new_seg + cmt + eol
            lit_changed = True
    if lit_changed:
        patched = "".join(lit_lines)
        changes.append("Corrected OCR bit literals (e.g. '8 bo' -> 8'b0, '1'bl' -> 1'b1).")

    # 4. Join space-broken multi-word identifiers (`shift add multiplier`, `prod reg`, `a tb`, etc.)
    ident_map: Dict[str, str] = {}
    all_scan_texts = [patched] + [str(cf.get("content") or "") for cf in ctx_files]
    for src_txt in all_scan_texts:
        # Existing underscore identifiers suggest space-split forms elsewhere
        for uid in re.findall(r"\b([a-zA-Z][a-zA-Z0-9]*(?:_[a-zA-Z0-9]+)+)\b", src_txt):
            parts = uid.split("_")
            if (
                len(parts) >= 2
                and parts[0].lower() not in _VERILOG_KEYWORDS
                and not any(p.lower() in (_VERILOG_KEYWORDS - _SUFFIX_NAME_KW) for p in parts[1:])
            ):
                ident_map[" ".join(parts)] = uid
            # Also handle partially joined forms like `tb_shift_add multiplier`
            if len(parts) >= 3:
                for split_at in range(1, len(parts)):
                    ident_map["_".join(parts[:split_at]) + " " + "_".join(parts[split_at:])] = uid
        # Module headers with space-broken module name
        for mh in re.finditer(r"^\s*module\s+([^\r\n(#;]+)", src_txt, re.MULTILINE):
            mod_phrase = re.sub(r"//.*$", "", mh.group(1)).strip()
            joined_m = _join_space_broken_ident(mod_phrase, allow_suffix_kw=True)
            if joined_m:
                ident_map[mod_phrase] = joined_m
        # Declarations with space-broken variable names (e.g. `reg [7:0] prod reg;`)
        for dm in re.finditer(
            r"^\s*(?:input|output|inout|wire|reg|logic|integer)(?:\s+(?:wire|reg|logic|signed|unsigned))?\s*(?:\[[^\]]+\]\s*)?([a-zA-Z_]\w*(?:\s+[a-zA-Z_]\w*)+)\s*(?:,|;|//|$)",
            src_txt,
            re.MULTILINE,
        ):
            decl_phrase = dm.group(1).strip()
            joined_d = _join_space_broken_ident(decl_phrase, allow_suffix_kw=True)
            if joined_d:
                ident_map[decl_phrase] = joined_d
        # Instantiation with space-broken module type (`shift add multiplier dut (`)
        for im in re.finditer(
            r"^\s*([a-zA-Z_]\w*(?:\s+[a-zA-Z_]\w*)+)\s+([a-zA-Z_]\w*)\s*\(",
            src_txt,
            re.MULTILINE,
        ):
            mod_phr, inst_tok = im.group(1).strip(), im.group(2).strip()
            if inst_tok.lower() not in _VERILOG_KEYWORDS:
                joined_im = _join_space_broken_ident(mod_phr)
                if joined_im:
                    ident_map[mod_phr] = joined_im

    if ident_map:
        # Sort longest phrases first so multi-word module names match before shorter substrings
        ordered_phrases = sorted(ident_map.items(), key=lambda kv: len(kv[0]), reverse=True)
        id_lines = patched.splitlines(keepends=True)
        id_changed = False
        fixed_ident_pairs: List[str] = []
        for ii, raw_i in enumerate(id_lines):
            m_ic = re.match(r"^(.*?)(\s*//[^\r\n]*)?(\r?\n)?$", raw_i)
            seg = m_ic.group(1) if m_ic else raw_i
            cmt = (m_ic.group(2) or "") if m_ic else ""
            eol = (m_ic.group(3) or "") if m_ic else ""

            def _join_idents(s: str) -> str:
                out_s = s
                for bad_phr, good_id in ordered_phrases:
                    pat = rf"(?<![a-zA-Z0-9_]){re.escape(bad_phr).replace(r'\ ', r'[ \t]+')}(?![a-zA-Z0-9_])"
                    ns, cnt = re.subn(pat, good_id, out_s)
                    if cnt > 0 and ns != out_s:
                        out_s = ns
                        label = f"'{bad_phr}' -> '{good_id}'"
                        if label not in fixed_ident_pairs:
                            fixed_ident_pairs.append(label)
                return out_s

            new_seg = _sub_outside_strings(seg, _join_idents)
            if new_seg != seg:
                id_lines[ii] = new_seg + cmt + eol
                id_changed = True
        if id_changed:
            patched = "".join(id_lines)
            changes.append("Joined space-split identifier(s): " + ", ".join(fixed_ident_pairs[:6]) + ".")

    # 5. Bind missing integer loop variable (`integer;` -> `integer i;`, or add `integer i;` for undeclared `for` var)
    for_vars: List[str] = []
    for fm in re.finditer(r"\bfor\s*\(\s*([a-zA-Z_]\w*)\s*=", patched):
        fv = fm.group(1)
        if fv not in for_vars:
            for_vars.append(fv)
    if re.search(r"^\s*integer\s*;\s*(?://.*)?$", patched, re.MULTILINE):
        vars_decl = ", ".join(for_vars) if for_vars else "i"
        new_int, int_cnt = re.subn(
            r"^(\s*integer)\s*;(\s*(?://.*)?)$",
            rf"\1 {vars_decl};\2",
            patched,
            count=1,
            flags=re.MULTILINE,
        )
        if int_cnt > 0 and new_int != patched:
            patched = new_int
            changes.append(f"Added missing variable name '{vars_decl}' to bare 'integer;' declaration.")

    # 6. Wrap unwrapped ANSI module headers (`module name\n input ...\n output ...` lacking `(` and `);`)
    hdr_lines = patched.splitlines(keepends=True)
    hdr_changed = False
    hi = 0
    while hi < len(hdr_lines):
        raw_h = hdr_lines[hi]
        m_hc = re.match(r"^(.*?)(\s*//[^\r\n]*)?(\r?\n)?$", raw_h)
        h_seg = (m_hc.group(1) if m_hc else raw_h).rstrip()
        h_cmt = (m_hc.group(2) or "") if m_hc else ""
        h_eol = (m_hc.group(3) or "") if m_hc else ""
        if re.match(r"^\s*module\s+[a-zA-Z_]\w*\s*$", h_seg):
            port_indices: List[int] = []
            scan = hi + 1
            while scan < len(hdr_lines):
                sc_code = re.sub(r"//.*$", "", hdr_lines[scan]).strip()
                if not sc_code:
                    scan += 1
                    continue
                if re.match(r"^(?:input|output|inout)\b", sc_code):
                    port_indices.append(scan)
                    scan += 1
                    continue
                break
            if port_indices:
                hdr_lines[hi] = h_seg + " (" + h_cmt + (h_eol or "\n")
                for p_pos, pi in enumerate(port_indices):
                    mp = re.match(r"^(.*?)(\s*//[^\r\n]*)?(\r?\n)?$", hdr_lines[pi])
                    p_seg = (mp.group(1) if mp else hdr_lines[pi]).rstrip()
                    p_cmt = (mp.group(2) or "") if mp else ""
                    p_eol = (mp.group(3) or "") if mp else ""
                    if p_pos < len(port_indices) - 1:
                        p_seg = re.sub(r";\s*$", ",", p_seg)
                        if not p_seg.endswith(","):
                            p_seg += ","
                        hdr_lines[pi] = p_seg + p_cmt + (p_eol or "\n")
                    else:
                        p_seg = re.sub(r"[,;]\s*$", "", p_seg)
                        hdr_lines[pi] = p_seg + p_cmt + (p_eol or "\n") + ");\n"
                hdr_changed = True
                changes.append("Wrapped unwrapped ANSI module port list in '( ... );'.")
                hi = port_indices[-1] + 1
                continue
        hi += 1
    if hdr_changed:
        patched = "".join(hdr_lines)

    # Declare any remaining undeclared `for (i = ...)` loop variable right after module header
    for fv in for_vars:
        if not re.search(rf"\b(?:integer|genvar|reg|wire|logic|int)\b[^;]*\b{re.escape(fv)}\b", patched):
            mh_end = re.search(r"\bmodule\s+\w+[\s\S]*?\);\s*\n|\bmodule\s+\w+\s*;\s*\n", patched)
            if mh_end:
                patched = patched[: mh_end.end()] + f"    integer {fv};\n" + patched[mh_end.end() :]
                changes.append(f"Declared missing loop variable 'integer {fv};'.")

    # 7. Repair missing leading '.' on named port connections (`b(b_tb),` -> `.b(b_tb),`)
    #    and close unclosed module instantiations (`dut (\n .a(a)\n initial begin` -> inserts `);`)
    inst_lines = patched.splitlines(keepends=True)
    inst_changed = False
    in_inst = False
    inst_has_dot_port = False
    last_port_line_idx = -1
    inst_closed_added = False
    inst_dot_added = False
    ii = 0
    while ii < len(inst_lines):
        raw_il = inst_lines[ii]
        il_code = re.sub(r"//.*$", "", raw_il).strip()
        if not il_code:
            ii += 1
            continue
        if not in_inst:
            if (
                re.match(r"^[a-zA-Z_]\w*(?:\s*#\s*\([^;]*\))?\s+[a-zA-Z_]\w*\s*\(\s*$", il_code)
                and not re.match(r"^(?:module|function|task|for|if|else|while|case[xz]?|always|initial|assign|wire|reg|logic)\b", il_code)
            ):
                in_inst = True
                inst_has_dot_port = False
                last_port_line_idx = -1
            ii += 1
            continue

        # Currently inside an open module instantiation
        if re.match(r"^\)\s*;", il_code) or il_code.endswith(");"):
            in_inst = False
            ii += 1
            continue

        if re.match(r"^(?:initial|always(?:_ff|_comb|_latch)?|assign|reg|wire|logic|integer|localparam|parameter|endmodule|module)\b", il_code):
            # Instantiation was left unclosed right before this statement!
            if last_port_line_idx >= 0:
                mp = re.match(r"^(.*?)(\s*//[^\r\n]*)?(\r?\n)?$", inst_lines[last_port_line_idx])
                p_seg = (mp.group(1) if mp else inst_lines[last_port_line_idx]).rstrip()
                p_cmt = (mp.group(2) or "") if mp else ""
                p_eol = (mp.group(3) or "") if mp else ""
                p_seg = re.sub(r",\s*$", "", p_seg)
                inst_lines[last_port_line_idx] = p_seg + p_cmt + (p_eol or "\n") + ");\n"
                inst_changed = True
                inst_closed_added = True
            in_inst = False
            ii += 1
            continue

        if re.match(r"^\.[a-zA-Z_]\w*\s*\([^)]*\)", il_code):
            inst_has_dot_port = True
            last_port_line_idx = ii
        elif re.match(r"^[a-zA-Z_]\w*\s*\([^)]+\)\s*,?$", il_code):
            pm_bare = re.match(r"^(\s*)([a-zA-Z_]\w*\s*\([^)]+\)\s*,?)(\s*(?://.*)?\r?\n?)$", raw_il)
            if pm_bare and pm_bare.group(2).split("(")[0].strip() not in _VERILOG_KEYWORDS:
                if inst_has_dot_port or any(
                    re.match(r"^\s*\.[a-zA-Z_]\w*\s*\(", re.sub(r"//.*$", "", inst_lines[lk]))
                    for lk in range(ii + 1, min(len(inst_lines), ii + 10))
                ):
                    inst_lines[ii] = f"{pm_bare.group(1)}.{pm_bare.group(2)}{pm_bare.group(3)}"
                    inst_has_dot_port = True
                    inst_changed = True
                    inst_dot_added = True
                last_port_line_idx = ii
        ii += 1

    if inst_changed:
        patched = "".join(inst_lines)
        if inst_dot_added:
            changes.append("Added missing '.' prefix on named port connection in module instantiation.")
        if inst_closed_added:
            changes.append("Closed unclosed module instantiation with ');'.")

    # 8. Bind missing arguments into `$display` / `$monitor` lines left empty by OCR truncation
    decl_sigs_tb: List[str] = []
    for dm in re.finditer(r"^\s*(?:reg|wire|logic)(?:\s+signed)?(?:\s*\[[^\]]+\])?\s+([a-zA-Z_]\w*(?:\s*,\s*[a-zA-Z_]\w*)*)\s*;", patched, re.MULTILINE):
        for sn in dm.group(1).split(","):
            s_clean = sn.strip()
            if s_clean and s_clean not in decl_sigs_tb:
                decl_sigs_tb.append(s_clean)
    if decl_sigs_tb:
        disp_lines = patched.splitlines(keepends=True)
        disp_arg_changed = False
        for di, raw_dl in enumerate(disp_lines):
            md = re.match(r'^(\s*\$(?:display|monitor|write)\s*\(\s*"([^"]*)"\s*)(\)\s*;.*)$', raw_dl.rstrip("\r\n"))
            if not md:
                continue
            fmt_str = md.group(2)
            specs = re.findall(r"%[0-9]*[bBdDhHoOxXtTsS]", fmt_str)
            if not specs:
                continue
            bind_args: List[str] = []
            sig_cursor = 0
            for idx_sp, sp in enumerate(specs):
                if idx_sp == 0 and (sp.lower().endswith("d") or sp.lower().endswith("t")) and ("ns" in fmt_str.lower() or "time" in fmt_str.lower()):
                    bind_args.append("$time")
                elif sig_cursor < len(decl_sigs_tb):
                    bind_args.append(decl_sigs_tb[sig_cursor])
                    sig_cursor += 1
                else:
                    bind_args.append(decl_sigs_tb[-1])
            if bind_args:
                eol_d = "\n" if raw_dl.endswith("\n") else ""
                disp_lines[di] = f"{md.group(1)}, {', '.join(bind_args)}{md.group(3)}{eol_d}"
                disp_arg_changed = True
        if disp_arg_changed:
            patched = "".join(disp_lines)
            changes.append("Supplied matching signal arguments to '$display' format string(s).")

    return patched


def _apply_deterministic_rtl_fixes(
    file_path: str,
    content: str,
    compile_stderr: str,
    sim_stderr: str,
    user_question: str,
    context_files: Optional[List[Dict[str, str]]] = None,
) -> Tuple[str, List[str]]:
    """Build exact, deterministic, single-file patches for common Verilog compiler, testbench, signedness & RTL issues."""
    patched = content
    changes: List[str] = []
    q_lower = (user_question or "").lower()
    ctx_files = context_files or []

    # 00. Clean invisible/Unicode copy-paste characters (BOM, smart quotes, Unicode minus) & OCR/structure repairs
    cleaned_unicode = (
        patched.replace("\ufeff", "")
        .replace("\u200b", "")
        .replace("\u00a0", " ")
        .replace("\u2018", "'")
        .replace("\u2019", "'")
        .replace("\u201c", '"')
        .replace("\u201d", '"')
        .replace("\u2212", "-")
        .replace("\u2013", "-")
        .replace("\u2014", "-")
    )
    if cleaned_unicode != patched:
        patched = cleaned_unicode
        changes.append("Normalized Unicode quotes, dashes/minus signs, or invisible whitespace to ASCII.")

    kw_typos: Tuple[Tuple[str, str, str], ...] = (
        (r"['`]\s*timescal\b", "`timescale", "`timescale"),
        (r"'\s*timescale\b", "`timescale", "`timescale"),
        (r"\bmoduel\b|\bmoduie\b|\bmodui\b", "module", "module"),
        (r"\bendmoduel\b|\bendmodul\b|\bendmoduie\b", "endmodule", "endmodule"),
        (r"\bend\s+module\b", "endmodule", "endmodule"),
        (r"\bend\s+case\b", "endcase", "endcase"),
        (r"\balwyas\b|\baiways\b", "always", "always"),
        (r"\bbeqin\b|\bbegni\b|\bbeign\b|\bbegln\b", "begin", "begin"),
        (r"\bwrie\b|\bwier\b", "wire", "wire"),
        (r"\brge\b", "reg", "reg"),
        (r"\binterger\b|\blnteger\b", "integer", "integer"),
        (r"\bassgin\b|\basgin\b", "assign", "assign"),
        (r"\binital\b|\bintial\b|\binitiai\b|\blnitial\b", "initial", "initial"),
        (r"\bposedeg\b|\bposdge\b", "posedge", "posedge"),
        (r"\bnegedeg\b|\bnegdge\b", "negedge", "negedge"),
        (r"\bendcas\b", "endcase", "endcase"),
        (r"\bparamter\b", "parameter", "parameter"),
        (r"\blocaparam\b", "localparam", "localparam"),
        (r"\$finsih\b", "$finish", "$finish"),
        (r"\$dumvars\b", "$dumpvars", "$dumpvars"),
        (r"\$dumfile\b", "$dumpfile", "$dumpfile"),
        (r"\$dispay\b|\$dispaly\b", "$display", "$display"),
    )
    fixed_kw_names: List[str] = []
    kw_lines = patched.splitlines(keepends=True)
    for ki, raw_kw in enumerate(kw_lines):
        m_kc = re.match(r"^(.*?)(\s*//[^\r\n]*)?(\r?\n)?$", raw_kw)
        k_seg = m_kc.group(1) if m_kc else raw_kw
        k_cmt = (m_kc.group(2) or "") if m_kc else ""
        k_eol = (m_kc.group(3) or "") if m_kc else ""

        def _apply_kw(s: str) -> str:
            cur = s
            for pat, rep, label in kw_typos:
                k_sub, k_cnt = re.subn(pat, rep, cur)
                if k_cnt > 0:
                    cur = k_sub
                    if label not in fixed_kw_names:
                        fixed_kw_names.append(label)
            return cur

        k_new = _sub_outside_strings(k_seg, _apply_kw)
        if k_new != k_seg:
            kw_lines[ki] = k_new + k_cmt + k_eol
    if fixed_kw_names:
        patched = "".join(kw_lines)
        changes.append("Corrected Verilog keyword/system-task typo(s): " + ", ".join(fixed_kw_names) + ".")

    patched = _repair_ocr_and_structure(file_path, patched, ctx_files, changes)
    is_tb = (
        "tb_" in file_path.lower()
        or "_tb" in file_path.lower()
        or bool(re.search(r"\binitial\b", patched))
        or "$dumpfile" in patched
        or "$stop" in patched
        or "$finish" in patched
    )

    # 0. Fix sign/operator typos (=<, = <, < =, <== -> <= ; =>, = >, > = -> >= ; =! -> != in conditions ; '=' in if/while)
    op_lines = patched.splitlines(keepends=True)
    op_changed = False
    fixed_op_notes: set[str] = set()
    for oi, raw_op in enumerate(op_lines):
        # Preserve trailing inline comment safely
        m_cmt = re.match(r"^(.*?)(\s*//[^\r\n]*)?(\r?\n)?$", raw_op)
        code_seg = m_cmt.group(1) if m_cmt else raw_op
        cmt_seg = (m_cmt.group(2) or "") if m_cmt else ""
        eol_seg = (m_cmt.group(3) or "") if m_cmt else ""

        updated_seg = code_seg
        if re.search(r"=\s*<", updated_seg):
            updated_seg = re.sub(r"=\s*<", "<=", updated_seg)
            fixed_op_notes.add("Corrected '=<' / '= <' operator typo to '<='.")
        if "<==" in updated_seg and "<===" not in updated_seg:
            updated_seg = re.sub(r"<==(?!=)", "<=", updated_seg)
            fixed_op_notes.add("Corrected '<==' operator typo to '<='.")
        if re.search(r"([a-zA-Z0-9_\])'])\s*<\s+=\s*([a-zA-Z0-9_(\-'{\[])", updated_seg):
            updated_seg = re.sub(r"([a-zA-Z0-9_\])'])\s*<\s+=\s*([a-zA-Z0-9_(\-'{\[])", r"\1 <= \2", updated_seg)
            fixed_op_notes.add("Corrected spaced '< =' operator to '<='.")
        if re.search(r"[a-zA-Z0-9_\])]\s*=\s*>\s*[a-zA-Z0-9_(\-']", updated_seg):
            updated_seg = re.sub(r"=\s*>", ">=", updated_seg)
            fixed_op_notes.add("Corrected '=>' / '= >' operator typo to '>='.")
        if re.search(r"([a-zA-Z0-9_\])'])\s*>\s+=\s*([a-zA-Z0-9_(\-'{\[])", updated_seg):
            updated_seg = re.sub(r"([a-zA-Z0-9_\])'])\s*>\s+=\s*([a-zA-Z0-9_(\-'{\[])", r"\1 >= \2", updated_seg)
            fixed_op_notes.add("Corrected spaced '> =' operator to '>='.")

        # Fix single '=' and '=!' inside if (...) / else if (...) / while (...) / wait (...) / case (...)
        def _fix_cond_eq(cm: re.Match) -> str:
            inner = cm.group(2)
            fixed_inner = inner
            if "=!" in fixed_inner:
                fixed_inner = fixed_inner.replace("=!", "!=")
                fixed_op_notes.add("Corrected '=!' condition operator typo to '!='.")
            fixed_eq = re.sub(r"(?<![!<>=])=(?![=])", "==", fixed_inner)
            if fixed_eq != fixed_inner:
                fixed_op_notes.add("Changed assignment '=' inside condition to equality '=='.")
                fixed_inner = fixed_eq
            return f"{cm.group(1)}{fixed_inner}{cm.group(3)}"

        updated_seg = re.sub(
            r"\b((?:else\s+)?(?:if|while|wait|case[xz]?)\s*\()([^()]+)(\))",
            _fix_cond_eq,
            updated_seg,
        )
        if updated_seg != code_seg:
            op_lines[oi] = updated_seg + cmt_seg + eol_seg
            op_changed = True
    if op_changed:
        patched = "".join(op_lines)
        changes.extend(sorted(fixed_op_notes))

    # 0a. Fix control-header syntax mistakes (always posedge clk, missing 'or' in sensitivity list, else (cond), stray ';')
    ctrl_lines = patched.splitlines(keepends=True)
    ctrl_changed = False
    ctrl_notes: set[str] = set()
    for ci_l, raw_cl in enumerate(ctrl_lines):
        m_cc = re.match(r"^(.*?)(\s*//[^\r\n]*)?(\r?\n)?$", raw_cl)
        c_seg = m_cc.group(1) if m_cc else raw_cl
        c_cmt = (m_cc.group(2) or "") if m_cc else ""
        c_eol = (m_cc.group(3) or "") if m_cc else ""
        c_new = c_seg

        if re.match(r"^\s*endmodule\s*;\s*$", c_new):
            c_new = re.sub(r"\bendmodule\s*;", "endmodule", c_new)
            ctrl_notes.add("Removed illegal semicolon after 'endmodule'.")

        if re.match(r"^\s*always\s+(?:pos|neg)edge\s+[a-zA-Z_]\w*", c_new):
            c_new = re.sub(
                r"^(\s*always)\s+((?:(?:pos|neg)edge\s+[a-zA-Z_]\w*(?:\s+(?:or|,)\s*)?)+)(.*)$",
                lambda m: f"{m.group(1)} @({m.group(2).strip()}) {m.group(3)}".rstrip(),
                c_new,
            )
            ctrl_notes.add("Added missing '@(...)' sensitivity wrapper on 'always' block.")

        if re.match(r"^\s*(?:always(?:_ff|_comb|_latch)?(?:\s*@\s*(?:\([^)]*\)|\*))?|initial|else)\s*;\s*$", c_new):
            c_new = re.sub(r";\s*$", "", c_new)
            ctrl_notes.add("Removed stray ';' right after procedural/else header.")

        sens_m = re.search(r"(@\s*\()([^)]+)(\))", c_new)
        if sens_m and "edge" in sens_m.group(2):
            fixed_sens, s_cnt = re.subn(
                r"\b((?:pos|neg)edge\s+[a-zA-Z_]\w*)\s+(?!(?:or)\b)((?:pos|neg)edge\b)",
                r"\1 or \2",
                sens_m.group(2),
            )
            if s_cnt > 0:
                c_new = c_new[:sens_m.start(2)] + fixed_sens + c_new[sens_m.end(2):]
                ctrl_notes.add("Inserted missing 'or' separator inside edge sensitivity list.")

        if re.match(r"^\s*(?:end\s+)?else\s+\(", c_new):
            c_new = re.sub(r"\belse\s+\(", "else if (", c_new, count=1)
            ctrl_notes.add("Replaced invalid 'else (...)' with 'else if (...)'.")

        if c_new != c_seg:
            ctrl_lines[ci_l] = c_new + c_cmt + c_eol
            ctrl_changed = True
    if ctrl_changed:
        patched = "".join(ctrl_lines)
        changes.extend(sorted(ctrl_notes))

    # 0b. Add missing 'signed' keyword for signals compared with negative numbers / < 0 or assigned negative literals
    clean_no_cmt = re.sub(r'("(?:\\.|[^"\\])*"|//[^\n]*|/\*[\s\S]*?\*/)', " ", patched)
    signed_candidates: set[str] = set()
    for nm in re.finditer(
        r"\b([a-zA-Z_]\w*)\s*(?:<|<=|>|>=|==|!=)\s*-\s*\d+|\b-\s*\d+\s*(?:<|<=|>|>=|==|!=)\s*([a-zA-Z_]\w*)|\b([a-zA-Z_]\w*)\s*<\s*0\b|\b0\s*>\s*([a-zA-Z_]\w*)",
        clean_no_cmt,
    ):
        cand_sig = nm.group(1) or nm.group(2) or nm.group(3) or nm.group(4)
        if cand_sig:
            signed_candidates.add(cand_sig)
    for nm in re.finditer(
        r"(?:^|[;\n]|begin|else)\s*(?:if\s*\([^)]*\)\s*)?(?:assign\s+)?([a-zA-Z_]\w*)\s*(?:<=|(?<![!<>=])=(?![=]))\s*-\s*\d+\b",
        clean_no_cmt,
    ):
        cand_sig = nm.group(1)
        if cand_sig and cand_sig not in ("parameter", "localparam", "integer"):
            signed_candidates.add(cand_sig)

    for sig_s in sorted(signed_candidates):
        if re.search(rf"\bsigned\b[^;,\n]*\b{re.escape(sig_s)}\b", patched):
            continue
        new_s, s_did = _retype_signal_decl(patched, sig_s, ("reg", "wire", "logic"), "reg", add_signed=True)
        if not s_did:
            new_s, sc = re.subn(
                rf"\b((?:input|output|inout)(?:\s+(?:wire|reg|logic))?|(?:wire|reg|logic))\s+(?!signed\b)(\[[^\]]+\]\s*)?\b({re.escape(sig_s)})\b",
                lambda m: f"{m.group(1)} signed {m.group(2) or ''}{m.group(3)}",
                patched,
            )
            s_did = sc > 0 and new_s != patched
        if s_did and new_s != patched:
            patched = new_s
            changes.append(f"Added missing 'signed' modifier to '{sig_s}' for negative/signed arithmetic.")

    # 0b-bis. Fix unsigned reg countdown loop trap (`reg [N:0] i; ... for (i = ...; i >= 0; i = i - 1)`) -> `integer i;`
    for lm in re.finditer(r"\bfor\s*\(\s*([a-zA-Z_]\w*)\s*=[^;]+;\s*\1\s*>=\s*0\s*;\s*\1\s*=\s*\1\s*-\s*1\b", clean_no_cmt):
        lvar = lm.group(1)
        if re.search(rf"\breg\b(?!\s+signed\b)\s*(?:\[[^\]]+\]\s*)?[^;]*\b{re.escape(lvar)}\b", patched):
            new_lp, lp_did = _retype_signal_decl(patched, lvar, ("reg", "logic", "wire"), "integer")
            if lp_did and new_lp != patched:
                patched = new_lp
                changes.append(f"Converted unsigned countdown loop variable '{lvar}' to signed 'integer' to avoid infinite loop.")

    # 0b-ter. Hoist SystemVerilog `for (int i = ...)` in `.v` Verilog-2005 files
    if not file_path.lower().endswith(".sv"):
        for_int_vars = list(dict.fromkeys(re.findall(r"\bfor\s*\(\s*int\s+([a-zA-Z_]\w*)\b", patched)))
        if for_int_vars:
            for fv in for_int_vars:
                patched = re.sub(rf"\bfor\s*\(\s*int\s+{re.escape(fv)}\b", f"for ({fv}", patched)
                if not re.search(rf"\b(?:integer|genvar|reg|int)\b[^;]*\b{re.escape(fv)}\b", patched):
                    mod_hdr_end = re.search(r"\bmodule\s+\w+[\s\S]*?\);\s*\n|\bmodule\s+\w+\s*;\s*\n", patched)
                    if mod_hdr_end:
                        patched = patched[:mod_hdr_end.end()] + f"    integer {fv};\n" + patched[mod_hdr_end.end():]
            changes.append(f"Converted SystemVerilog 'for (int ...)' loop variable(s) ({', '.join(for_int_vars)}) to Verilog-2005 'integer'.")

    # 0c. Fix ANSI module port list & parameter list separators (replace ';' with ',', add missing ',' between ports, remove stray trailing ',' or ';' before ');')
    port_lines = patched.splitlines(keepends=True)
    port_changed = False
    port_notes: set[str] = set()
    p_idx = 0
    while p_idx < len(port_lines):
        raw_hdr_line = port_lines[p_idx]
        code_hdr = re.sub(r"//.*$", "", raw_hdr_line)
        if re.match(r"^\s*module\b", code_hdr) and "(" in code_hdr and not re.search(r"\);\s*$", code_hdr.strip()):
            # Scan header span up to closing ');'
            hdr_start = p_idx
            hdr_end = -1
            for scan_i in range(p_idx, len(port_lines)):
                sc_code = re.sub(r"//.*$", "", port_lines[scan_i]).strip()
                if sc_code.endswith(");") or re.match(r"^\)\s*;", sc_code):
                    hdr_end = scan_i
                    break
                if scan_i > p_idx and re.match(r"^\s*(?:assign|always|initial|wire|reg|logic|integer|localparam|endmodule)\b", sc_code):
                    break
            if hdr_end > hdr_start:
                # Find exact line where the port list's '(' opens (after any '#(...)' parameter block)
                port_open_line = hdr_start
                after_param = code_hdr
                if "#(" in code_hdr:
                    p_depth = 0
                    found_param_end = False
                    for scan_p in range(hdr_start, hdr_end + 1):
                        pc_full = re.sub(r"//.*$", "", port_lines[scan_p])
                        start_pos = pc_full.index("#(") + 1 if scan_p == hdr_start else 0
                        for ch_i in range(start_pos, len(pc_full)):
                            ch = pc_full[ch_i]
                            if ch == "(":
                                p_depth += 1
                            elif ch == ")":
                                p_depth -= 1
                                if p_depth == 0:
                                    # Check if '(' for port list is on rest of this line or a later line
                                    rest_after = pc_full[ch_i + 1 :]
                                    if "(" in rest_after:
                                        port_open_line = scan_p
                                    else:
                                        for find_po in range(scan_p + 1, hdr_end + 1):
                                            if "(" in re.sub(r"//.*$", "", port_lines[find_po]):
                                                port_open_line = find_po
                                                break
                                    found_param_end = True
                                    break
                        if found_param_end:
                            break

                port_body_lines = []
                for li in range(port_open_line, hdr_end + 1):
                    c_tmp = re.sub(r"//.*$", "", port_lines[li]).strip()
                    if not c_tmp:
                        continue
                    if li == port_open_line:
                        # Only inspect content after opening port '(' if ports begin on same line (not bare '(')
                        continue
                    if re.match(r"^\)\s*;", c_tmp):
                        continue
                    port_body_lines.append(li)
                for pos_i, li in enumerate(port_body_lines):
                    raw_pl = port_lines[li]
                    mp = re.match(r"^(.*?)(\s*//[^\r\n]*)?(\r?\n)?$", raw_pl)
                    c_seg = (mp.group(1) if mp else raw_pl).rstrip()
                    c_cmt = (mp.group(2) or "") if mp else ""
                    c_eol = (mp.group(3) or "") if mp else ""
                    c_trim = c_seg.strip()
                    if not c_trim:
                        continue
                    # Handle closing ');' on same line as last port e.g. 'output reg y,);' or 'output y;);'
                    if re.search(r"\)\s*;$", c_trim):
                        fixed_last, fl_cnt = re.subn(r"[,;]\s*(\)\s*;)$", r"\1", c_seg)
                        if fl_cnt > 0 and fixed_last != c_seg:
                            port_lines[li] = fixed_last + c_cmt + c_eol
                            port_changed = True
                            port_notes.add("Removed stray trailing separator before closing ');' in module header.")
                        continue

                    is_last_port = pos_i == len(port_body_lines) - 1
                    if is_last_port:
                        if c_trim.endswith((",", ";")):
                            port_lines[li] = c_seg[:-1] + c_cmt + c_eol
                            port_changed = True
                            port_notes.add("Removed stray trailing ',' / ';' before closing ');' in module header.")
                    else:
                        next_trim = re.sub(r"//.*$", "", port_lines[port_body_lines[pos_i + 1]]).strip()
                        if c_trim.endswith(";"):
                            port_lines[li] = c_seg[:-1] + "," + c_cmt + c_eol
                            port_changed = True
                            port_notes.add("Replaced invalid ';' port separator with ',' in module header.")
                        elif (
                            not c_trim.endswith((",", "(", "["))
                            and re.search(r"[a-zA-Z0-9_\]]$", c_trim)
                            and re.match(r"^(?:input|output|inout|ref|wire|reg|logic|signed|bit|integer|parameter|localparam)\b", next_trim)
                        ):
                            port_lines[li] = c_seg + "," + c_cmt + c_eol
                            port_changed = True
                            port_notes.add("Inserted missing ',' between ANSI module ports.")
                p_idx = hdr_end + 1
                continue
        p_idx += 1

    if port_changed:
        patched = "".join(port_lines)
        changes.extend(sorted(port_notes))

    # Inline fallback: stray comma/semicolon right before ');'
    new_hdr, tc_cnt = re.subn(r"[,;]\s*(\n\s*\)\s*;|\)\s*;)", r"\1", patched)
    if tc_cnt > 0 and new_hdr != patched:
        patched = new_hdr
        changes.append("Removed stray trailing separator before closing ');' in module header.")

    # 0d. Add missing 'assign' keyword for bare module-level equations outside procedural blocks when syntax error occurs
    if "syntax error" in compile_stderr.lower() or "invalid module item" in compile_stderr.lower() or not is_tb:
        m_lines = patched.splitlines(keepends=True)
        in_proc = False
        proc_depth = 0
        in_mod_hdr = False
        assign_changed = False
        for mi, m_raw in enumerate(m_lines):
            mc = re.sub(r"//.*$", "", m_raw).strip()
            if not mc:
                continue
            if re.match(r"^\s*module\b", mc) and not mc.endswith(";"):
                in_mod_hdr = True
                continue
            if in_mod_hdr:
                if ");" in mc or mc.endswith(";"):
                    in_mod_hdr = False
                continue
            if re.search(r"^\s*(?:always(?:_comb|_ff|_latch)?|initial|function|task|generate)\b", mc):
                in_proc = True
                proc_depth = len(re.findall(r"\bbegin\b", mc)) - len(re.findall(r"\bend\b", mc))
                if not re.search(r"\bbegin\b", mc) and ";" in mc and not mc.endswith(")"):
                    in_proc = False
                continue
            if in_proc:
                proc_depth += len(re.findall(r"\bbegin\b", mc)) - len(re.findall(r"\bend\b", mc))
                if re.search(r"\bend(?:function|task|generate)?\b", mc) and proc_depth <= 0:
                    in_proc = False
                elif proc_depth <= 0 and ";" in mc and not mc.endswith(("begin", ")")) and "end" not in mc:
                    in_proc = False
                continue
            # Module-scope line: e.g. `y = a & b;` missing `assign `
            bm = re.match(
                r"^(\s*)(?!assign\b|parameter\b|localparam\b|defparam\b|wire\b|reg\b|logic\b|input\b|output\b|inout\b|integer\b|genvar\b|module\b|endmodule\b)([a-zA-Z_]\w*(?:\[[^\]]+\])?\s*(?<![!<>=])=(?![=]).+;\s*(?://.*)?\r?\n?)$",
                m_raw,
            )
            if bm and re.search(rf"\b(?:output|wire)\b[^;]*\b{re.escape(bm.group(2).split('=')[0].strip().split('[')[0].strip())}\b", patched):
                m_lines[mi] = f"{bm.group(1)}assign {bm.group(2)}"
                assign_changed = True
        if assign_changed:
            patched = "".join(m_lines)
            changes.append("Inserted missing 'assign' keyword on continuous module-level assignment.")

    # 0e. Add missing semicolons reported via syntax error (file-scoped, walks back across blank/comment lines) + static statements missing ';'
    # Pre-clean `end;` (invalid semicolon after `end`), `for (init, cond, step)` commas, and `always #N;` before clock toggle
    pre_semi_fixed, end_semi_cnt = re.subn(r"(^[ \t]*)end\s*;\s*(?=//|$)", r"\1end", patched, flags=re.MULTILINE)
    if end_semi_cnt > 0 and pre_semi_fixed != patched:
        patched = pre_semi_fixed
        changes.append("Removed illegal ';' after 'end' keyword.")
    pre_for_fixed, for_comma_cnt = re.subn(
        r"\bfor\s*\(\s*([^;()]+?)\s*,\s*([^;()]+?(?:<=|>=|<|>|==|!=)[^;()]+?)\s*,\s*([^;()]+?)\s*\)",
        r"for (\1; \2; \3)",
        patched,
    )
    if for_comma_cnt > 0 and pre_for_fixed != patched:
        patched = pre_for_fixed
        changes.append("Replaced ',' with ';' inside 'for (...; ...; ...)' loop header.")

    def _is_inline_complete_ctrl_stmt(s: str) -> bool:
        """Return True if a line starts with always/initial/if/else and has a complete inline assignment/$task missing ';'."""
        m_ctrl = re.match(
            r"^(?:always(?:_ff|_comb|_latch)?\s*(?:@\s*\([^)]*\)|@\s*\*|#\s*\d+(?:\.\d+)?)\s*|initial\s+(?:#\s*\d+(?:\.\d+)?\s*)?|(?:else\s+)?if\s*\([^()]*\)\s*(?:#\s*\d+(?:\.\d+)?\s*)?|else\s+)(.+)$",
            s,
        )
        if not m_ctrl:
            return False
        rest = m_ctrl.group(1).strip()
        if not rest or rest.startswith(("begin", "if", "case", "for", "while", "repeat", "forever")):
            return False
        if rest.endswith((";", ",", "(", "{", "[", ":", "+", "-", "*", "/", "&", "|", "^", "~", "?", "=", "<", ">", "begin", "\\")):
            return False
        # Must look like an assignment or system call
        return bool(re.search(r"(?:<=|(?<![!<>=])=(?![=]))|^\$\w+", rest))

    s_lines = patched.splitlines(keepends=True)
    semi_changed = False
    fname_base = os.path.basename(file_path.replace("\\", "/"))
    all_syn = list(
        re.finditer(
            r"([^\s:\n]+):(\d+):\s*(?:syntax error|error:\s*(?:Syntax error in variable list|Malformed statement|Invalid module (?:item|instantiation)|Syntax in assignment))",
            compile_stderr,
            re.IGNORECASE,
        )
    )
    scoped_syn = [m for m in all_syn if os.path.basename(m.group(1).replace("\\", "/")) == fname_base]
    syn_matches = scoped_syn if scoped_syn else ([m for m in all_syn if not re.search(r"\.(?:v|sv|vh|svh)$", m.group(1), re.IGNORECASE)])

    syn_lines: set[int] = set()
    for sm in syn_matches:
        ln_num = int(sm.group(2))
        syn_lines.add(ln_num)
        # Walk backwards skipping blank/comment lines up to 5 non-empty lines so preceding statements (e.g. `always #5 clk = ~clk`) are checked
        checked_prev = 0
        for prev_ln in range(ln_num - 1, max(0, ln_num - 8), -1):
            p_raw = s_lines[prev_ln - 1] if 1 <= prev_ln <= len(s_lines) else ""
            p_code = re.sub(r"//.*$", "", p_raw).strip()
            if not p_code:
                continue
            syn_lines.add(prev_ln)
            checked_prev += 1
            if checked_prev >= 3:
                break

    # Also statically detect standalone statements/decls/inline-always/instantiations missing ';' inside module body
    in_hdr_parens = 0
    in_block_cmt = False
    hdr_line_nums: set[int] = set()
    stripped_body_lines: Dict[int, str] = {}
    for li_zero, raw_st in enumerate(s_lines):
        st_code = raw_st
        if in_block_cmt:
            if "*/" in st_code:
                st_code = st_code.split("*/", 1)[1]
                in_block_cmt = False
            else:
                continue
        if "/*" in st_code:
            before_c, rest_c = st_code.split("/*", 1)
            if "*/" in rest_c:
                st_code = before_c + rest_c.split("*/", 1)[1]
            else:
                st_code = before_c
                in_block_cmt = True
        st_code = re.sub(r"//.*$", "", st_code).strip()
        stripped_body_lines[li_zero] = st_code
        if not st_code:
            if in_hdr_parens > 0:
                hdr_line_nums.add(li_zero + 1)
            continue
        if re.match(r"^\s*module\b", st_code) or in_hdr_parens > 0:
            hdr_line_nums.add(li_zero + 1)
            in_hdr_parens += st_code.count("(") - st_code.count(")")
            if in_hdr_parens < 0 or st_code.endswith(");"):
                in_hdr_parens = 0
            continue
        if re.match(
            r"^(?:reg|wire|logic|integer|real|time|genvar|localparam|parameter|assign|\$finish|\$stop|\$display|\$monitor|\$dumpfile|\$dumpvars)\b",
            st_code,
        ):
            if not st_code.endswith((";", ",", "(", "+", "-", "*", "&", "|", "^", "=", "?", ":", "\\")):
                syn_lines.add(li_zero + 1)
        elif _is_inline_complete_ctrl_stmt(st_code):
            syn_lines.add(li_zero + 1)
        elif re.match(r"^[a-zA-Z_]\w*(?:\s*#\s*\([^;]*\))?\s+[a-zA-Z_]\w*\s*\([^;]*\)$", st_code):
            syn_lines.add(li_zero + 1)
        elif re.match(
            r"^(?:[a-zA-Z0-9_'\[\]:]+\s*:\s*)?(?!parameter\b|localparam\b|input\b|output\b|inout\b|reg\b|wire\b|logic\b|integer\b|for\b|while\b|if\b|else\b)(?:\{[^}]+\}|[a-zA-Z_]\w*(?:\s*\[[^\]]+\])?)\s*(?:<=|(?<![!<>=])=(?![=]))\s*.+$",
            st_code,
        ) and not st_code.endswith((";", ",", "(", "{", "[", ":", "+", "-", "*", "/", "&", "|", "^", "~", "?", "=", "<", ">", "\\")):
            syn_lines.add(li_zero + 1)

    for target_ln in sorted(syn_lines):
        if target_ln in hdr_line_nums:
            continue
        idx_l = target_ln - 1
        if not (0 <= idx_l < len(s_lines)):
            continue
        raw_s = s_lines[idx_l]
        m_parts = re.match(r"^(.*?)(\s*//[^\r\n]*)?(\r?\n)?$", raw_s)
        code_part_s = (m_parts.group(1) if m_parts else raw_s).rstrip()
        cmt_part_s = (m_parts.group(2) or "") if m_parts else ""
        eol_part_s = (m_parts.group(3) or "") if m_parts else ""
        stripped_s = code_part_s.strip()
        if not stripped_s:
            continue
        if stripped_s.endswith((";", ",", "(", "{", "[", ":", "+", "-", "*", "/", "&", "|", "^", "~", "?", "=", "<", ">", "begin", "end", "else", "endmodule", "endcase", "generate", "endgenerate", "fork", "join", "\\")):
            continue
        is_inline_ctrl = _is_inline_complete_ctrl_stmt(stripped_s)
        if not is_inline_ctrl and re.match(r"^(?:`timescale|`define|`ifdef|`ifndef|`else|`endif|`include|module\b|always\b|always_ff\b|always_comb\b|initial\b|if\b|else\b|for\b|while\b|repeat\b|forever\b|case[xz]?\b|function\b|task\b|generate\b)", stripped_s):
            continue
        if not is_inline_ctrl and stripped_s.endswith(")") and not re.match(r"^(?:\$\w+|assign\b|[a-zA-Z_]\w*(?:\s*#\s*\([^;]*\))?\s+[a-zA-Z_]\w*\s*\(|(?:\{[^}]+\}|[a-zA-Z_]\w*(?:\[[^\]]+\])?)\s*(?:<=|=))", stripped_s):
            continue
        # Guard against splitting a multi-line expression continued on next non-empty line (unless inline/err line)
        next_nonempty = ""
        for nj in range(idx_l + 1, min(len(s_lines), idx_l + 4)):
            nc_tmp = re.sub(r"//.*$", "", s_lines[nj]).strip()
            if nc_tmp:
                next_nonempty = nc_tmp
                break
        if next_nonempty.startswith(("&&", "||", "?", ":", "+", "-", "*", "/", "&", "|", "^", ")")):
            continue
        s_lines[idx_l] = code_part_s + ";" + cmt_part_s + eol_part_s
        semi_changed = True
        changes.append(f"Inserted missing ';' on line {target_ln}.")
    if semi_changed:
        patched = "".join(s_lines)

    # 1. Fix wire -> reg when signal is not a valid l-value (splitting comma-separated decls cleanly)
    for m in re.finditer(r"error:\s*([a-zA-Z_]\w*)\s+is not a valid l-value", compile_stderr, re.IGNORECASE):
        sig = m.group(1)
        new_code, did = _retype_signal_decl(patched, sig, ("wire",), "reg")
        if not did:
            new_code, cnt = re.subn(
                rf"\b(output\s+)(?!reg\b|wire\b|logic\b)(\[[^\]]+\]\s*)?({re.escape(sig)}\b)",
                r"\1reg \2\3",
                patched,
            )
            did = cnt > 0 and new_code != patched
        if did and new_code != patched:
            patched = new_code
            changes.append(f"Changed '{sig}' from wire to reg for procedural assignment.")

    # 2. Fix reg -> wire when driven by continuous assign or DUT output port primitive
    reg_cont_sigs = sorted(
        {
            (m.group(1) or m.group(2))
            for m in re.finditer(
                r"error:\s*(?:Variable\s+([a-zA-Z_]\w*)\s+cannot be driven by continuous|reg\s+([a-zA-Z_]\w*);?\s+cannot be driven by primitives or continuous)",
                compile_stderr,
                re.IGNORECASE,
            )
            if (m.group(1) or m.group(2))
        }
    )
    for sig in reg_cont_sigs:
        new_code, did = _retype_signal_decl(patched, sig, ("reg",), "wire")
        if did and new_code != patched:
            patched = new_code
            changes.append(f"Changed '{sig}' from reg to wire for continuous/port assignment.")

    # 2a. Fix 'elseif' typo, unnamed procedural block decls, and trailing comma in module instantiations (e.g. 'dut (.a(a), );')
    new_elseif, ei_cnt = re.subn(r"\belseif\b", "else if", patched)
    if ei_cnt > 0 and new_elseif != patched:
        patched = new_elseif
        changes.append("Replaced 'elseif' with valid Verilog keyword 'else if'.")
    new_inst, inst_cnt = re.subn(r"(\.[a-zA-Z_]\w*\s*\([^()]*\))\s*,\s*(\)\s*;)", r"\1\2", patched)
    if inst_cnt > 0 and new_inst != patched:
        patched = new_inst
        changes.append("Removed stray trailing comma before closing ');' in module instantiation.")
    if "variable declaration in unnamed block" in compile_stderr.lower():
        patched_blk, blk_cnt = re.subn(
            r"(\b(?:initial|always(?:\s*@\s*(?:\([^)]*\)|\*))?)\s+begin)\s*(\r?\n(?:\s*//[^\n]*\n)*\s*(?:reg|wire|integer|localparam|parameter)\b)",
            r"\1 : tb_blk\2",
            patched,
        )
        if blk_cnt > 0 and patched_blk != patched:
            patched = patched_blk
            changes.append("Named unnamed procedural block ('begin : tb_blk') so local declarations compile in Verilog-2005.")

    # 2a-bis. Remove illegal 'assign' keyword inside procedural always / initial blocks
    p_lines = patched.splitlines(keepends=True)
    in_proc_blk = False
    proc_b_depth = 0
    proc_assign_fixed = False
    for pi, raw_p in enumerate(p_lines):
        pc = re.sub(r"//.*$", "", raw_p).strip()
        if not pc:
            continue
        if re.search(r"^\s*(?:always(?:_comb|_ff|_latch)?|initial)\b", pc):
            in_proc_blk = True
            proc_b_depth = len(re.findall(r"\bbegin\b", pc)) - len(re.findall(r"\bend\b", pc))
            m_inline_assign = re.match(r"^(\s*(?:always(?:_comb|_ff|_latch)?(?:\s*@\s*\([^)]*\)|\s*@\s*\*)?|initial)\s+)assign\s+(.+)$", raw_p)
            if m_inline_assign:
                p_lines[pi] = f"{m_inline_assign.group(1)}{m_inline_assign.group(2)}"
                if not p_lines[pi].endswith("\n") and raw_p.endswith("\n"):
                    p_lines[pi] += "\n"
                proc_assign_fixed = True
                in_proc_blk = False
            continue
        if in_proc_blk:
            # Insert missing 'end' when another top-level initial/always begins while `begin` is unclosed
            cur_code = raw_p.split("//", 1)[0].strip()
            if proc_b_depth > 0 and re.match(r"^(?:always(?:_comb|_ff|_latch)?|initial)\b", cur_code):
                p_lines[pi] = f"    end\n{raw_p}"
                proc_b_depth -= 1
                proc_assign_fixed = True
                changes.append("Inserted missing 'end' before next procedural always/initial block.")
                continue
            proc_b_depth += len(re.findall(r"\bbegin\b", pc)) - len(re.findall(r"\bend\b", pc))
            m_ass = re.match(r"^(\s*)assign\s+([a-zA-Z_]\w*(?:\[[^\]]+\])?\s*=.*)$", raw_p)
            if m_ass:
                p_lines[pi] = f"{m_ass.group(1)}{m_ass.group(2)}"
                if not p_lines[pi].endswith("\n") and raw_p.endswith("\n"):
                    p_lines[pi] += "\n"
                proc_assign_fixed = True
            if re.search(r"\bend\b", pc) and proc_b_depth <= 0:
                in_proc_blk = False
    if proc_assign_fixed:
        patched = "".join(p_lines)
        changes.append("Removed illegal procedural 'assign' keyword inside always/initial block.")

    # 2b. Fix invalid or mismatched $dumpvars(level, target) scope and clean up dummy reg
    mod_name_m = re.search(r"\bmodule\s+([a-zA-Z_]\w*)\b", patched)
    actual_mod_name = mod_name_m.group(1) if mod_name_m else None
    dumpvars_fixed_syms: set[str] = set()
    if actual_mod_name:
        def _fix_dumpvars_target(match: re.Match) -> str:
            level = match.group(1)
            target = match.group(2)
            if target == actual_mod_name:
                return match.group(0)
            is_scalar = bool(re.search(rf"\b(?:reg|wire|logic)\b[^;]*\b{re.escape(target)}\b", patched))
            is_inst = bool(re.search(rf"\b[a-zA-Z_]\w*\s+(?:#\s*\([^)]*\)\s*)?{re.escape(target)}\s*\(", patched))
            if is_scalar or not is_inst:
                dumpvars_fixed_syms.add(target)
                return f"$dumpvars({level}, {actual_mod_name})"
            return match.group(0)

        new_code = re.sub(r"\$dumpvars\s*\(\s*(\d+)\s*,\s*([a-zA-Z_]\w*)\s*\)", _fix_dumpvars_target, patched)
        if new_code != patched:
            patched = new_code
            for sym in sorted(dumpvars_fixed_syms):
                changes.append(f"Fixed $dumpvars target from '{sym}' to testbench module '{actual_mod_name}'.")
                # Remove bogus dummy declaration if the symbol only lived for $dumpvars
                refs = len(re.findall(rf"\b{re.escape(sym)}\b", patched))
                if refs == 1:
                    cleaned, rem_cnt = re.subn(
                        rf"^[ \t]*(?:reg|wire|logic)\s+{re.escape(sym)}\s*;\s*\r?\n",
                        "",
                        patched,
                        flags=re.MULTILINE,
                    )
                    if rem_cnt > 0:
                        patched = cleaned
                        changes.append(f"Removed leftover dummy declaration 'reg {sym};'.")

    # 2c. Context-aware DUT module-type and port-name typo repair using project context_files
    project_mods: Dict[str, dict] = {}
    for pf in [{"path": file_path, "content": patched}] + ctx_files:
        pf_txt = pf.get("content") or ""
        if pf.get("path") != file_path and pf_txt:
            pf_txt = _repair_ocr_and_structure(str(pf.get("path") or ""), pf_txt, [], [])
        sig_info = _extract_module_signature(pf_txt)
        if sig_info and sig_info.get("name"):
            project_mods[sig_info["name"]] = sig_info

    # Static + compiler-driven mismatched DUT module-type repair in testbenches
    bad_mod_cands: List[str] = [
        um.group(1)
        for um in re.finditer(r"error:\s*Unknown module (?:type|name):?\s*[`'\"]*([a-zA-Z_]\w*)[`'\"]*", compile_stderr, re.IGNORECASE)
    ]
    if is_tb:
        for inst_hdr_m in re.finditer(
            r"^\s*([a-zA-Z_]\w*)\s+(?:#\s*\([^;]*\)\s*)?([a-zA-Z_]\w*)\s*\(",
            patched,
            re.MULTILINE,
        ):
            mod_ref = inst_hdr_m.group(1)
            if mod_ref.lower() not in _VERILOG_KEYWORDS and mod_ref not in project_mods and mod_ref not in bad_mod_cands:
                bad_mod_cands.append(mod_ref)

    for bad_mod in bad_mod_cands:
        cand_names = [mn for mn in project_mods.keys() if mn != bad_mod]
        if cand_names:
            norm_map = {re.sub(r"_", "", c).lower(): c for c in cand_names}
            good_mod = norm_map.get(re.sub(r"_", "", bad_mod).lower())
            if not good_mod:
                close = difflib.get_close_matches(bad_mod, cand_names, n=1, cutoff=0.55)
                good_mod = close[0] if close else None
            if not good_mod and is_tb:
                dut_cands = [mn for mn in cand_names if not mn.lower().startswith("tb_") and not mn.lower().endswith("_tb")]
                if len(dut_cands) == 1:
                    good_mod = dut_cands[0]
            if good_mod:
                new_mod_code, mc_cnt = re.subn(
                    rf"\b{re.escape(bad_mod)}\b(?=\s+(?:#\s*\([^)]*\)\s*)?[a-zA-Z_]\w*\s*\()",
                    good_mod,
                    patched,
                )
                if mc_cnt > 0 and new_mod_code != patched:
                    patched = new_mod_code
                    changes.append(f"Corrected misspelled module instantiation '{bad_mod}' to '{good_mod}'.")

    for pm_err in re.finditer(
        r"error:\s*(?:port\s+[`'\"]+([a-zA-Z_]\w*)[`'\"]+\s+(?:is not a port|of module\s+[`'\"]*([a-zA-Z_]\w*)[`'\"]*\s+does not exist)|module\s+[`'\"]*([a-zA-Z_]\w*)[`'\"]*\s+does not have a port named\s+[`'\"]*([a-zA-Z_]\w*)[`'\"]*)",
        compile_stderr,
        re.IGNORECASE,
    ):
        bad_p = pm_err.group(1) or pm_err.group(4)
        mod_hint = pm_err.group(2) or pm_err.group(3)
        if not bad_p:
            continue
        search_sigs = [project_mods[mod_hint]] if (mod_hint and mod_hint in project_mods) else list(project_mods.values())
        all_port_names: List[str] = []
        for ss in search_sigs:
            for sp in ss.get("ports", []):
                if sp.get("name") and sp["name"] not in all_port_names:
                    all_port_names.append(sp["name"])
        if all_port_names:
            norm_p = {p.lower(): p for p in all_port_names}
            good_p = norm_p.get(bad_p.lower())
            if not good_p:
                close_p = difflib.get_close_matches(bad_p, all_port_names, n=1, cutoff=0.55)
                good_p = close_p[0] if close_p else None
            if good_p and good_p != bad_p:
                new_p_code, pc_cnt = re.subn(rf"\.\s*{re.escape(bad_p)}\s*\(", f".{good_p}(", patched)
                if pc_cnt > 0 and new_p_code != patched:
                    patched = new_p_code
                    changes.append(f"Fixed misspelled port connection '.{bad_p}(...)' to '.{good_p}(...)'.")

    # Static instantiation audit against known project_mods (catches misspelled ports & reg-on-output even on pass 1)
    for mod_nm, mod_meta in project_mods.items():
        port_map = {sp["name"]: sp for sp in mod_meta.get("ports", []) if sp.get("name")}
        if not port_map:
            continue
        valid_ports = list(port_map.keys())
        for inst_m in re.finditer(
            rf"\b{re.escape(mod_nm)}\b\s+(?:#\s*\([^;]*\)\s*)?[a-zA-Z_]\w*\s*\(([\s\S]*?)\)\s*;",
            patched,
        ):
            conns_blk = inst_m.group(1)
            for conn_m in re.finditer(r"\.\s*([a-zA-Z_]\w*)\s*\(\s*([a-zA-Z_]\w*)\s*\)", conns_blk):
                p_used, sig_bound = conn_m.group(1), conn_m.group(2)
                resolved_p = p_used
                if p_used not in port_map:
                    norm_vp = {p.lower(): p for p in valid_ports}
                    cand_p = norm_vp.get(p_used.lower())
                    if not cand_p:
                        cp = difflib.get_close_matches(p_used, valid_ports, n=1, cutoff=0.55)
                        cand_p = cp[0] if cp else None
                    if cand_p and cand_p != p_used:
                        new_p_code, pc_cnt = re.subn(rf"\.\s*{re.escape(p_used)}\s*\(", f".{cand_p}(", patched)
                        if pc_cnt > 0 and new_p_code != patched:
                            patched = new_p_code
                            resolved_p = cand_p
                            changes.append(f"Fixed misspelled port connection '.{p_used}(...)' to '.{cand_p}(...)'.")
                if resolved_p in port_map and port_map[resolved_p].get("dir") != "input":
                    new_w, did_w = _retype_signal_decl(patched, sig_bound, ("reg",), "wire")
                    if did_w and new_w != patched:
                        patched = new_w
                        changes.append(f"Changed DUT output wire '{sig_bound}' from reg to wire.")

    # 3. Declare undeclared signal inside module (skip $dumpvars roots and diagnostic prose words like 'list')
    undecl_sigs: List[str] = []
    _non_sig_words = _VERILOG_KEYWORDS | {"list", "name", "declaration", "statement", "expression", "type", "syntax", "port", "variable", "signal", "identifier"}
    for m in re.finditer(
        r"(?:Unable to bind wire/reg/memory\s+[`'\"]+([a-zA-Z_]\w*)|error:\s*(?:Variable|Signal|Identifier)\s+[`'\"]+([a-zA-Z_]\w*)[`'\"]+|Undeclared\s+(?:signal|wire|reg|identifier)\s+[`'\"]*([a-zA-Z_]\w*))",
        compile_stderr,
        re.IGNORECASE,
    ):
        s_nm = m.group(1) or m.group(2) or m.group(3)
        if s_nm and s_nm.lower() not in _non_sig_words and s_nm not in undecl_sigs:
            undecl_sigs.append(s_nm)
    for sig in undecl_sigs:
        if sig in dumpvars_fixed_syms or re.search(rf"\$dumpvars\s*\([^;]*\b{re.escape(sig)}\b", patched):
            continue
        if not re.search(rf"\b(?:wire|reg|logic|integer)\b[^;]*\b{re.escape(sig)}\b", patched):
            inferred_width = ""
            inferred_kind = "wire" if re.search(rf"\bassign\s+{re.escape(sig)}\b", patched) else "reg"
            for bm in re.finditer(rf"\.\s*([a-zA-Z_]\w*)\s*\(\s*{re.escape(sig)}\s*\)", patched):
                p_name = bm.group(1)
                for mod_info in project_mods.values():
                    for p_meta in mod_info.get("ports", []):
                        if p_meta.get("name") == p_name:
                            if p_meta.get("width"):
                                inferred_width = p_meta["width"] + " "
                            if p_meta.get("dir") != "input":
                                inferred_kind = "wire"
                            elif is_tb:
                                inferred_kind = "reg"
                            break
            mod_hdr_end = re.search(r"\bmodule\s+\w+[\s\S]*?\);\s*\n|\bmodule\s+\w+\s*;\s*\n", patched)
            if mod_hdr_end:
                idx = mod_hdr_end.end()
                patched = patched[:idx] + f"    {inferred_kind} {inferred_width}{sig};\n" + patched[idx:]
                changes.append(f"Declared missing signal '{inferred_kind} {inferred_width}{sig};'.")

    # 4. Fix blocking '=' in sequential always/always_ff @(posedge/negedge)
    if not is_tb:
        lines = patched.splitlines(keepends=True)
        in_seq = False
        depth = 0
        awaiting_single = False
        seq_changed = False
        for i, raw in enumerate(lines):
            code_part = raw.split("//", 1)[0]
            if re.search(r"\b(?:always|always_ff)\s*@\s*\(\s*(pos|neg)edge\b", code_part):
                in_seq = True
                depth = len(re.findall(r"\bbegin\b", code_part)) - len(re.findall(r"\bend\b", code_part))
                after_hdr = re.sub(r"^\s*(?:always|always_ff)\s*@\s*\([^)]*\)\s*", "", code_part).strip()
                if after_hdr:
                    awaiting_single = False
                    if not re.search(r"\bbegin\b", after_hdr):
                        replaced = re.sub(
                            r"(\b(?:always|always_ff)\s*@\s*\([^)]*\)\s*(?:(?:if|else\s+if)\s*\([^)]*\)\s*|[a-zA-Z_][a-zA-Z0-9_\[\]:]*\s*))(?<![!<>=])=(?![=])",
                            lambda m: m.group(1) + "<=" if not m.group(0).strip().endswith(("(", ")")) else m.group(0),
                            raw,
                        )
                        # Simpler exact statement replacement on inline header:
                        hdr_m = re.match(r"^(\s*(?:always|always_ff)\s*@\s*\([^)]*\)\s*(?:(?:if|else(?:\s+if)?)\s*(?:\([^)]*\))?\s*)?)([a-zA-Z_][a-zA-Z0-9_\[\]:]*\s*)(?<![!<>=])=(?![=])(.*)$", raw)
                        if hdr_m:
                            lines[i] = f"{hdr_m.group(1)}{hdr_m.group(2)}<={hdr_m.group(3)}\n" if raw.endswith("\n") else f"{hdr_m.group(1)}{hdr_m.group(2)}<={hdr_m.group(3)}"
                            seq_changed = True
                        in_seq = False
                else:
                    awaiting_single = True
                continue
            if in_seq:
                if awaiting_single:
                    if re.search(r"\bbegin\b", code_part):
                        awaiting_single = False
                        depth += len(re.findall(r"\bbegin\b", code_part)) - len(re.findall(r"\bend\b", code_part))
                        continue
                    replaced = re.sub(
                        r"^(\s*(?:(?:else\s+)?(?:if\s*\([^)]*\)\s*)?)?[a-zA-Z_][a-zA-Z0-9_\[\]:]*\s*)(?<![!<>=])=(?![=])(\s*)",
                        r"\1<=\2",
                        raw,
                    )
                    if replaced != raw and not re.search(r"\b(for|integer|localparam|parameter)\b", code_part):
                        lines[i] = replaced
                        seq_changed = True
                    if ";" in code_part and not code_part.strip().startswith(("if", "else")):
                        in_seq = False
                        awaiting_single = False
                    continue

                depth += len(re.findall(r"\bbegin\b", code_part))
                depth -= len(re.findall(r"\bend\b", code_part))
                if not re.search(r"\b(for|integer|localparam|parameter)\b", code_part):
                    replaced = re.sub(
                        r"^(\s*(?:(?:else\s+)?(?:if\s*\([^)]*\)\s*)?)?[a-zA-Z_][a-zA-Z0-9_\[\]:]*\s*)(?<![!<>=])=(?![=])(\s*)",
                        r"\1<=\2",
                        raw,
                    )
                    if replaced != raw:
                        lines[i] = replaced
                        seq_changed = True
                if depth <= 0 and re.search(r"\bend\b", code_part):
                    in_seq = False
        if seq_changed:
            patched = "".join(lines)
            changes.append("Converted blocking '=' assignments inside edge-triggered always block to non-blocking '<='.")

    # 5. Add missing timescale if #delays exist or requested
    if (re.search(r"#\d+", patched) or "timescale" in q_lower) and "`timescale" not in patched:
        patched = "`timescale 1ns/1ps\n" + patched
        changes.append("Added `timescale 1ns/1ps directive.")

    # 6. Add missing $dumpfile/$dumpvars in testbench if missing and requested or running Auto-Fix / Ask AI repair
    tb_repair_intent = (
        not q_lower.strip()
        or any(k in q_lower for k in ("dump", "waveform", "vcd", "fix", "diagnose", "correct", "repair", "error", "solve", "debug", "testbench"))
    )
    if is_tb and tb_repair_intent and "$dumpfile" not in patched:
        mod_m = re.search(r"\bmodule\s+([a-zA-Z_]\w*)\b", patched)
        tb_name = mod_m.group(1) if mod_m else "tb_top"
        init_m = re.search(r"\binitial\s+begin\b[^\n]*\n", patched)
        if init_m:
            pos = init_m.end()
            patched = patched[:pos] + f'        $dumpfile("dump.vcd");\n        $dumpvars(0, {tb_name});\n' + patched[pos:]
            changes.append(f'Added $dumpfile("dump.vcd") and $dumpvars(0, {tb_name}).')

    # 7. Add missing $finish cleanly at the matching end of the testbench initial begin block
    if is_tb and "$finish" not in patched and "$stop" not in patched and (tb_repair_intent or "finish" in q_lower or "timeout" in sim_stderr.lower() or "always #" in patched):
        init_m = re.search(r"\binitial\s+begin\b", patched)
        if init_m:
            depth = 1
            pos = init_m.end()
            insert_at = -1
            for tok in re.finditer(r"\b(begin|end)\b", patched[pos:]):
                if tok.group(1) == "begin":
                    depth += 1
                else:
                    depth -= 1
                    if depth == 0:
                        insert_at = pos + tok.start()
                        break
            if insert_at != -1:
                patched = patched[:insert_at] + "        $finish;\n    " + patched[insert_at:]
                changes.append("Inserted $finish; before end of testbench initial block.")

    # 7b. Initialize uninitialized clock toggles in testbenches (`always #5 clk = ~clk;` without `clk = 0;`)
    if is_tb:
        for cm_clk in re.finditer(r"\balways\s*#\s*\d+(?:\.\d+)?\s+([a-zA-Z_]\w*)\s*(?:<=|=)\s*[~!]\s*\1\s*;", patched):
            clk_sig = cm_clk.group(1)
            has_init_clk = bool(re.search(rf"\b{re.escape(clk_sig)}\s*(?:<=|=)\s*[01']", re.sub(r"\balways\s*#[^\n;]+;", "", patched)))
            if not has_init_clk:
                init_m_clk = re.search(r"\binitial\s+begin\b[^\n]*\n", patched)
                if init_m_clk:
                    ins_pos = init_m_clk.end()
                    patched = patched[:ins_pos] + f"        {clk_sig} = 1'b0;\n" + patched[ins_pos:]
                    changes.append(f"Initialized clock signal '{clk_sig} = 1'b0;' inside initial block so 'always #... {clk_sig} = ~{clk_sig}' does not stay X.")
                else:
                    patched = patched[:cm_clk.start()] + f"initial {clk_sig} = 1'b0;\n    " + patched[cm_clk.start():]
                    changes.append(f"Added 'initial {clk_sig} = 1'b0;' so clock oscillator toggles cleanly instead of remaining X.")

    # 8. Balance begin/end blocks: missing 'begin' before indented multi-statement blocks, before 'else', OR missing/stray 'end'
    err_lines_all = [int(em.group(1)) for em in re.finditer(r":(\d+):\s*syntax error", compile_stderr, re.IGNORECASE)]
    if err_lines_all:
        eb_lines = patched.splitlines(keepends=True)
        eb_changed = False
        for eln in sorted(set(err_lines_all), reverse=True):
            ei = eln - 1
            if not (1 <= ei < len(eb_lines)):
                continue
            eline_code = re.sub(r"//.*$", "", eb_lines[ei]).strip()
            if not re.match(r"^else\b", eline_code):
                continue
            stmts_between = []
            if_idx = -1
            b_bal = 0
            for scan_j in range(ei - 1, max(-1, ei - 25), -1):
                sc_c = re.sub(r"//.*$", "", eb_lines[scan_j]).strip()
                if not sc_c:
                    continue
                b_bal += len(re.findall(r"\bend\b", sc_c)) - len(re.findall(r"\bbegin\b", sc_c))
                if b_bal < 0 or re.match(r"^(?:else\b|always(?:_ff|_comb|_latch)?\b|initial\b|case[xz]?\b|endcase\b|module\b)", sc_c):
                    break
                if b_bal == 0 and re.match(r"^(?:else\s+)?if\s*\([^)]+\)\s*$", sc_c):
                    if_idx = scan_j
                    break
                if b_bal == 0 and sc_c.endswith(";"):
                    stmts_between.append(scan_j)
            if if_idx != -1 and len(stmts_between) >= 2:
                m_ic = re.match(r"^(.*?)(\s*//[^\r\n]*)?(\r?\n)?$", eb_lines[if_idx])
                if m_ic:
                    eb_lines[if_idx] = m_ic.group(1).rstrip() + " begin" + (m_ic.group(2) or "") + (m_ic.group(3) or "\n")
                if not re.match(r"^\s*end\s+else\b", eline_code):
                    eb_lines[ei] = re.sub(r"^(\s*)else\b", r"\1end else", eb_lines[ei], count=1)
                eb_changed = True
                changes.append(f"Wrapped multi-statement 'if' branch before 'else' (line {eln}) in 'begin ... end'.")
        if eb_changed:
            patched = "".join(eb_lines)

    no_str_cmt = re.sub(r'("(?:\\.|[^"\\])*"|//[^\n]*|/\*[\s\S]*?\*/)', " ", patched)
    begin_cnt = len(re.findall(r"\bbegin\b", no_str_cmt))
    end_cnt = len(re.findall(r"\bend\b", no_str_cmt))

    if end_cnt > begin_cnt:
        # Step 8a: Insert missing 'begin' on block headers (for/while/if/else/initial/always) that indent >=2 lines into an unmatched 'end'
        b_lines = patched.splitlines(keepends=True)
        inserted_begins = 0
        needed_begins = end_cnt - begin_cnt
        for hi in range(len(b_lines)):
            if inserted_begins >= needed_begins:
                break
            raw_h = b_lines[hi]
            m_hc = re.match(r"^(.*?)(\s*//[^\r\n]*)?(\r?\n)?$", raw_h)
            h_seg = (m_hc.group(1) if m_hc else raw_h).rstrip()
            h_cmt = (m_hc.group(2) or "") if m_hc else ""
            h_eol = (m_hc.group(3) or "") if m_hc else ""
            h_trim = h_seg.strip()
            if not h_trim or re.search(r"\bbegin\b|;$", h_trim):
                continue
            is_ctrl_hdr = bool(
                re.match(
                    r"^(?:(?:for|while|repeat|if|else\s+if)\s*\(.*\)|else|forever|initial|(?:always|always_ff|always_comb|always_latch)(?:\s*@\s*(?:\(.*\)|\*))?)\s*$",
                    h_trim,
                )
            )
            if not is_ctrl_hdr:
                continue
            h_indent = len(raw_h) - len(raw_h.lstrip(" \t"))
            body_stmts = 0
            found_matching_end = False
            nested_b = 0
            for bj in range(hi + 1, min(len(b_lines), hi + 60)):
                raw_b = b_lines[bj]
                b_code = re.sub(r"//.*$", "", raw_b).strip()
                if not b_code:
                    continue
                b_indent = len(raw_b) - len(raw_b.lstrip(" \t"))
                if b_code == "end" and nested_b == 0 and b_indent <= h_indent:
                    found_matching_end = True
                    break
                if re.match(r"^\s*endmodule\b", b_code):
                    break
                nested_b += len(re.findall(r"\bbegin\b", b_code)) - len(re.findall(r"\bend\b", b_code))
                if b_indent > h_indent:
                    body_stmts += 1
            if found_matching_end and body_stmts >= 2:
                b_lines[hi] = h_seg + " begin" + h_cmt + h_eol
                inserted_begins += 1
                changes.append(f"Inserted missing 'begin' on control block line {hi + 1}.")

        if inserted_begins > 0:
            patched = "".join(b_lines)
        else:
            # Step 8b fallback: remove a standalone extra 'end' right at/above a reported syntax error
            err_lines_e = [int(em.group(1)) for em in re.finditer(r":(\d+):\s*syntax error", compile_stderr, re.IGNORECASE)]
            for target_e in sorted(err_lines_e, reverse=True):
                ei = target_e - 1
                if 0 <= ei < len(b_lines) and re.sub(r"//.*$", "", b_lines[ei]).strip() == "end":
                    del b_lines[ei]
                    patched = "".join(b_lines)
                    changes.append(f"Removed extra unmatched 'end' on line {target_e}.")
                    break

    no_str_cmt = re.sub(r'("(?:\\.|[^"\\])*"|//[^\n]*|/\*[\s\S]*?\*/)', " ", patched)
    begin_cnt = len(re.findall(r"\bbegin\b", no_str_cmt))
    end_cnt = len(re.findall(r"\bend\b", no_str_cmt))
    if begin_cnt > end_cnt and ("syntax error" in compile_stderr.lower() or re.search(r"\bendmodule\b", patched)):
        diff_end = min(begin_cnt - end_cnt, 3)
        if re.search(r"\bendmodule\b", patched):
            patched = re.sub(
                r"(\bendmodule\b)",
                ("    " + "end\n" * diff_end) + r"\1",
                patched,
                count=1,
            )
            changes.append(f"Inserted {diff_end} missing 'end' keyword(s) to balance 'begin'/'end' blocks.")

    # 8c. Missing endcase for case/casex/casez
    no_str_cmt = re.sub(r'("(?:\\.|[^"\\])*"|//[^\n]*|/\*[\s\S]*?\*/)', " ", patched)
    case_cnt = len(re.findall(r"\bcase[xz]?\b", no_str_cmt))
    endcase_cnt = len(re.findall(r"\bendcase\b", no_str_cmt))
    if case_cnt > endcase_cnt and ("syntax error" in compile_stderr.lower() or re.search(r"\bendmodule\b", patched)):
        ec_lines = patched.splitlines(keepends=True)
        diff_ec = case_cnt - endcase_cnt
        for _ in range(diff_ec):
            inserted_ec = False
            for idx_ec in range(len(ec_lines)):
                if re.match(r"^\s*(?:endmodule|end\s*$)\b", ec_lines[idx_ec]) and idx_ec > 0:
                    pass
            # Insert right before the end closing the always block around the unclosed case, or before endmodule
            case_positions = [i for i, ln in enumerate(ec_lines) if re.search(r"\bcase[xz]?\b", re.sub(r"//.*$", "", ln))]
            if case_positions:
                start_c = case_positions[-1]
                b_d = 0
                for j_c in range(start_c + 1, len(ec_lines)):
                    line_c = re.sub(r"//.*$", "", ec_lines[j_c]).strip()
                    if line_c == "endmodule":
                        ec_lines.insert(j_c, "        endcase\n")
                        inserted_ec = True
                        break
                    b_d += len(re.findall(r"\bbegin\b", line_c)) - len(re.findall(r"\bend\b", line_c))
                    if b_d < 0 or (j_c + 1 < len(ec_lines) and re.match(r"^\s*endmodule\b", ec_lines[j_c + 1])):
                        ec_lines.insert(j_c, "        endcase\n")
                        inserted_ec = True
                        break
            if inserted_ec:
                patched = "".join(ec_lines)
                changes.append("Inserted missing 'endcase' before end of block.")
    # 8d. Remove duplicate back-to-back 'endmodule' lines left after typo recovery (`endmodul;` + `endmodule`)
    dedup_em, dedup_cnt = re.subn(r"(\bendmodule\b[ \t]*\r?\n)\s*\bendmodule\b", r"\1", patched)
    if dedup_cnt > 0 and dedup_em != patched:
        patched = dedup_em
        changes.append("Removed duplicate 'endmodule'.")
    # 8b. Missing endmodule
    if re.search(r"\bmodule\s+\w+", patched) and not re.search(r"\bendmodule\b", patched):
        patched = patched.rstrip() + "\nendmodule\n"
        changes.append("Added missing 'endmodule'.")

    # 9. Static dataflow wire <-> reg consistency in DUT modules even before running compiler
    if not is_tb and re.search(r"\bmodule\s+\w+", patched):
        clean_body = re.sub(r'("(?:\\.|[^"\\])*"|//[^\n]*|/\*[\s\S]*?\*/)', " ", patched)
        # Collect LHS signals driven continuously via assign
        assign_lhs = set(re.findall(r"\bassign\s+(?:\{[^}]+\}\s*=|([a-zA-Z_]\w*)(?:\[[^\]]+\])?\s*=)", clean_body)) - {""}
        # Collect LHS signals driven inside always / always_comb / always_ff (excluding <=/>=/==)
        always_lhs: set[str] = set()
        for blk_m in re.finditer(r"\balways(?:_comb|_ff|_latch)?\b[\s\S]*?(?=\balways\b|\bendmodule\b|$)", clean_body):
            blk = blk_m.group(0)
            for lhs_m in re.finditer(r"(?:^|[;\n]|begin|else)\s*(?:if\s*\([^)]*\)\s*)?([a-zA-Z_]\w*)\s*(?:\[[^\]]+\]\s*)?(?:<=|(?<![!<>=])=(?![=]))", blk):
                ident = lhs_m.group(1)
                if ident not in ("for", "integer", "localparam", "parameter", "reg", "wire", "logic"):
                    always_lhs.add(ident)

        # Convert output wire / untyped output assigned in always -> output reg
        for sig in sorted(always_lhs - assign_lhs):
            # If declared as output wire [w] sig
            n_code, c1 = re.subn(
                rf"\b(output\s+)wire(\s*(?:\[[^\]]+\]\s*)?\b{re.escape(sig)}\b)",
                r"\1reg\2",
                patched,
            )
            c2 = 0
            if c1 == 0:
                # Output without reg/wire/logic e.g. `output [3:0] count` or `output y`
                n_code, c2 = re.subn(
                    rf"\b(output\s+)(?!reg\b|wire\b|logic\b)(\[[^\]]+\]\s*)?({re.escape(sig)}\b)",
                    r"\1reg \2\3",
                    patched,
                )
            c3 = 0
            if c1 == 0 and c2 == 0:
                n_code, c3 = re.subn(
                    rf"(^[ \t]*)wire(\s*(?:\[[^\]]+\]\s*)?\b{re.escape(sig)}\b)",
                    r"\1reg\2",
                    patched,
                    flags=re.MULTILINE,
                )
            if (c1 or c2 or c3) and n_code != patched:
                patched = n_code
                changes.append(f"Static dataflow check: changed '{sig}' to 'reg' because it is driven inside an always block.")

        # Convert output reg / reg driven by continuous assign -> wire
        for sig in sorted(assign_lhs - always_lhs):
            n_code, c1 = re.subn(
                rf"\b(output\s+)reg(\s*(?:\[[^\]]+\]\s*)?\b{re.escape(sig)}\b)",
                r"\1wire\2",
                patched,
            )
            if c1 > 0 and n_code != patched:
                patched = n_code
                changes.append(f"Static dataflow check: changed '{sig}' from 'reg' to 'wire' because it is driven by continuous 'assign'.")

    # 10. Combinational always blocks using incomplete sensitivity lists or '<=' or missing case default
    if not is_tb:
        sens_fixed, sens_cnt = re.subn(
            r"\balways\s*@\s*\(\s*(?!\*)(?!\s*(?:pos|neg)edge\b)[^)]+\)",
            "always @(*)",
            patched,
        )
        if sens_cnt > 0 and sens_fixed != patched:
            patched = sens_fixed
            changes.append("Upgraded incomplete combinational sensitivity list to 'always @(*)' to prevent simulation mismatches.")

        # Convert '<=' mistakenly used inside combinational always @(*)/always_comb to blocking '='
        c_lines = patched.splitlines(keepends=True)
        in_comb = False
        comb_depth = 0
        comb_awaiting = False
        comb_changed = False
        for ci, raw_c in enumerate(c_lines):
            cp = raw_c.split("//", 1)[0]
            if re.search(r"(?:\balways\s*@\s*\(\s*\*\s*\)|\balways_comb\b)", cp):
                in_comb = True
                comb_depth = len(re.findall(r"\bbegin\b", cp)) - len(re.findall(r"\bend\b", cp))
                after = re.sub(r"^\s*(?:always\s*@\s*\(\s*\*\s*\)|always_comb)\s*", "", cp).strip()
                if after:
                    comb_awaiting = False
                    if not re.search(r"\bbegin\b", after) and "<=" in raw_c:
                        rep = re.sub(r"^(\s*(?:(?:else\s+)?(?:if\s*\([^)]*\)\s*)?)?[a-zA-Z_][a-zA-Z0-9_\[\]:]*\s*)<=(\s*)", r"\1=\2", raw_c)
                        if rep != raw_c:
                            c_lines[ci] = rep
                            comb_changed = True
                        in_comb = False
                else:
                    comb_awaiting = True
                continue
            if in_comb:
                if comb_awaiting and not re.search(r"\bbegin\b", cp):
                    if "<=" in raw_c:
                        rep = re.sub(r"^(\s*(?:(?:else\s+)?(?:if\s*\([^)]*\)\s*)?)?[a-zA-Z_][a-zA-Z0-9_\[\]:]*\s*)<=(\s*)", r"\1=\2", raw_c)
                        if rep != raw_c:
                            c_lines[ci] = rep
                            comb_changed = True
                    if ";" in cp and not cp.strip().startswith(("if", "else")):
                        in_comb = False
                        comb_awaiting = False
                    continue
                comb_awaiting = False
                comb_depth += len(re.findall(r"\bbegin\b", cp)) - len(re.findall(r"\bend\b", cp))
                if "<=" in raw_c:
                    rep = re.sub(r"^(\s*(?:(?:else\s+)?(?:if\s*\([^)]*\)\s*)?)?[a-zA-Z_][a-zA-Z0-9_\[\]:]*\s*)<=(\s*)", r"\1=\2", raw_c)
                    if rep != raw_c:
                        c_lines[ci] = rep
                        comb_changed = True
                if comb_depth <= 0 and re.search(r"\bend\b", cp):
                    in_comb = False
        if comb_changed:
            patched = "".join(c_lines)
            changes.append("Converted non-blocking '<=' in combinational always block to blocking '='.")

    # 11. Format / re-indent request
    if "format" in q_lower and ("code" in q_lower or "indent" in q_lower):
        fmt = _format_verilog_code(patched)
        if fmt != patched:
            patched = fmt
            changes.append("Formatted Verilog indentation and block structure.")

    return patched, changes


def _format_verilog_code(code: str) -> str:
    """Cleanly indent Verilog modules, begin/end, and case blocks."""
    out_lines: List[str] = []
    indent = 0
    for raw in code.splitlines():
        s = raw.strip()
        if not s:
            out_lines.append("")
            continue
        code_only = re.sub(r"//.*$", "", s).strip()
        if re.match(r"^(endmodule|endcase|end)\b", code_only):
            indent = max(0, indent - 1)
        elif re.match(r"^\)\s*;", code_only):
            indent = max(0, indent - 1)
        out_lines.append(("    " * indent) + s)
        begins = len(re.findall(r"\b(begin|case|casex|casez)\b", code_only))
        ends = len(re.findall(r"\b(end|endcase)\b", code_only))
        if re.match(r"^module\b", code_only) and not code_only.endswith("endmodule"):
            indent += 1
        elif begins > ends and not re.match(r"^end\b", code_only):
            indent += begins - ends
    return "\n".join(out_lines).rstrip() + "\n"


def compute_rtl_metrics(code: str, duration_ms: int = 0) -> dict:
    """Measure real structural Verilog complexity & register/combinational counts deterministically."""
    clean = re.sub(r'("(?:\\.|[^"\\])*"|//[^\n]*|/\*[\s\S]*?\*/)', " ", code or "")
    lines = [ln for ln in (code or "").splitlines() if ln.strip() and not ln.strip().startswith("//")]
    sig = _extract_module_signature(code or "")
    mod_count = len(re.findall(r"\bmodule\s+[a-zA-Z_]\w*", clean))
    assign_cnt = len(re.findall(r"\bassign\b", clean))
    always_cnt = len(re.findall(r"\balways(?:_comb|_ff|_latch)?\b", clean))
    case_cnt = len(re.findall(r"\b(?:case|casex|casez)\b", clean))

    ff_targets: set[str] = set()
    comb_blocks = 0
    for blk_m in re.finditer(r"\balways(?:_comb|_ff|_latch)?[\s\S]*?(?=\balways|\bendmodule\b|$)", clean):
        blk = blk_m.group(0)
        hdr = blk.splitlines()[0] if blk.splitlines() else blk[:80]
        if re.search(r"\b(?:posedge|negedge|always_ff)\b", hdr):
            for m in re.finditer(r"([a-zA-Z_]\w*)\s*(?:\[[^\]]+\]\s*)?<=", blk):
                ident = m.group(1)
                if ident not in ("for", "integer"):
                    ff_targets.add(ident)
        else:
            comb_blocks += 1

    comb_total = assign_cnt + comb_blocks
    in_ports = len([p for p in (sig["ports"] if sig else []) if p["dir"] == "input"])
    out_ports = len([p for p in (sig["ports"] if sig else []) if p["dir"] != "input"])
    if ff_targets:
        label = f"Sequential ({len(ff_targets)} reg signal(s), {comb_total} comb)"
    elif comb_total:
        label = f"Combinational ({comb_total} assign/comb block(s))"
    else:
        label = "Structural / Minimal RTL"
    return {
        "codeLines": len(lines),
        "moduleCount": mod_count,
        "inputPorts": in_ports,
        "outputPorts": out_ports,
        "flipFlopSignals": len(ff_targets),
        "combBlocks": comb_total,
        "alwaysBlocks": always_cnt,
        "caseBlocks": case_cnt,
        "latencyMs": duration_ms,
        "summary": label,
    }


def _extract_module_signature(code: str) -> Optional[dict]:
    """Parse the first RTL module name, parameters, and port list cleanly (comment-safe)."""
    clean_code = re.sub(r'("(?:\\.|[^"\\])*"|//[^\n]*|/\*[\s\S]*?\*/)', lambda m: m.group(0) if m.group(0).startswith('"') else " ", code)
    mod_m = re.search(r"\bmodule\s+([a-zA-Z_]\w*)\s*(?:#\s*\((?P<params>[\s\S]*?)\)\s*)?\((?P<ports>[\s\S]*?)\)\s*;", clean_code)
    if not mod_m:
        simple_m = re.search(r"\bmodule\s+([a-zA-Z_]\w*)\s*;", clean_code)
        if not simple_m:
            return None
        return {"name": simple_m.group(1), "params": [], "ports": []}

    mod_name = mod_m.group(1)
    ports_raw = mod_m.group("ports") or ""
    ports = []
    for raw_item in ports_raw.split(","):
        cleaned = raw_item.strip()
        if not cleaned:
            continue
        pm = re.search(
            r"\b(input|output|inout)\b\s*(?:(wire|reg|logic)\s+)?(?:signed\s+)?(\[[^\]]+\]\s*)?([a-zA-Z_]\w*)",
            cleaned,
        )
        if pm:
            ports.append(
                {
                    "dir": pm.group(1),
                    "type": pm.group(2) or "wire",
                    "width": (pm.group(3) or "").strip(),
                    "name": pm.group(4),
                }
            )
        else:
            # Handle Verilog-2001 shared-direction `input wire a, b` or Verilog-1995 positional ports
            tail = re.search(r"([a-zA-Z_]\w*)$", cleaned)
            if tail:
                pname = tail.group(1)
                if ports and re.search(r"\b(input|output|inout)\b", ports_raw):
                    prev = ports[-1]
                    ports.append({"dir": prev["dir"], "type": prev["type"], "width": prev["width"], "name": pname})
                else:
                    # Look up Verilog-1995 port declaration in module body
                    bm = re.search(
                        rf"\b(input|output|inout)\b\s*(?:(wire|reg|logic)\s+)?(?:signed\s+)?(\[[^\]]+\]\s*)?[^;]*\b{re.escape(pname)}\b",
                        clean_code[mod_m.end():],
                    )
                    if bm:
                        ports.append(
                            {
                                "dir": bm.group(1),
                                "type": bm.group(2) or "wire",
                                "width": (bm.group(3) or "").strip(),
                                "name": pname,
                            }
                        )
    return {"name": mod_name, "params": (mod_m.group("params") or "").strip(), "ports": ports}


def _explain_verilog_line_by_line(file_path: str, content: str) -> str:
    """Produce a structured line-by-line and architectural explanation of a Verilog/SystemVerilog file."""
    lines = content.splitlines()
    sig = _extract_module_signature(content)
    notes: List[str] = []
    if sig:
        in_ports = [f"{p['width'] + ' ' if p['width'] else ''}{p['name']}" for p in sig["ports"] if p["dir"] == "input"]
        out_ports = [f"{p['width'] + ' ' if p['width'] else ''}{p['name']}" for p in sig["ports"] if p["dir"] == "output"]
        notes.append(
            f"**Module Summary (`{sig['name']}` in `{file_path}`, {len(lines)} lines)**\n"
            + (f"• Inputs ({len(in_ports)}): {', '.join(in_ports)}\n" if in_ports else "• Inputs: none\n")
            + (f"• Outputs ({len(out_ports)}): {', '.join(out_ports)}" if out_ports else "• Outputs: none")
        )
    else:
        notes.append(f"**File Inspection (`{file_path}`, {len(lines)} lines)**")

    walkthrough: List[str] = []
    for idx, raw in enumerate(lines, start=1):
        s = re.sub(r"//.*$", "", raw).strip()
        if not s:
            continue
        if s.startswith("`timescale"):
            walkthrough.append(f"L{idx}: Sets simulation time unit & precision (`{s}`).")
        elif s.startswith("localparam") or s.startswith("parameter"):
            walkthrough.append(f"L{idx}: Constant/parameter definition (`{s[:70]}`).")
        elif s.startswith("assign "):
            walkthrough.append(f"L{idx}: Continuous combinational wire equation (`{s}`).")
        elif re.search(r"\balways\s*@\s*\(\s*(pos|neg)edge\b", s):
            walkthrough.append(f"L{idx}: Edge-triggered sequential flip-flop block (`{s}`) — samples RHS on clock edge cleanly with `<=`.")
        elif re.search(r"\balways\s*@\s*\(\s*\*\s*\)|\balways_comb\b", s):
            walkthrough.append(f"L{idx}: Combinational procedural block (`{s}`) — infers gates/muxes; keep all paths assigned via `=`.")
        elif s.startswith("initial"):
            walkthrough.append(f"L{idx}: Simulation-only startup/stimulus block (`initial`).")
        elif "$dumpfile" in s or "$dumpvars" in s:
            walkthrough.append(f"L{idx}: VCD waveform recording call (`{s}`).")
        elif len(walkthrough) < 12 and ("<=" in s or re.match(r"^(if|else|case)\b", s)):
            walkthrough.append(f"L{idx}: Control/register update (`{s[:70]}`).")

    if walkthrough:
        notes.append("**Line-by-Line Walkthrough**:\n" + "\n".join(f"• {w}" for w in walkthrough[:14]))
    else:
        notes.append("Open or write Verilog `assign`, `always @(*)`, or `always @(posedge clk)` blocks to inspect hardware behavior line by line.")
    return "\n\n".join(notes)


def _synthesize_self_checking_testbench(
    target_path: str,
    target_content: str,
    context_files: List[Dict[str, str]],
) -> tuple[str, str]:
    """Generate a ready-to-run Verilog testbench matching the DUT ports in target or context files."""
    candidates = [{"path": target_path, "content": target_content}] + [
        f for f in context_files if f.get("path") != target_path
    ]
    dut_sig = None
    dut_file = target_path
    for f in candidates:
        c = f.get("content") or ""
        p = f.get("path") or ""
        if "tb_" in p.lower() or "$dumpfile" in c:
            continue
        parsed = _extract_module_signature(c)
        if parsed and parsed["ports"]:
            dut_sig = parsed
            dut_file = p
            break
    if not dut_sig:
        parsed = _extract_module_signature(target_content)
        dut_sig = parsed or {"name": "dut", "params": "", "ports": []}

    mod_name = dut_sig["name"]
    tb_name = f"tb_{mod_name}"
    decls: List[str] = []
    conns: List[str] = []
    clk_name = None
    rst_sig = None
    rst_active_low = False
    stim_inputs: List[dict] = []

    for p in dut_sig["ports"]:
        w = f"{p['width']} " if p["width"] else ""
        if p["dir"] == "input":
            decls.append(f"    reg  {w}{p['name']} = 0;")
            lower_n = p["name"].lower()
            if lower_n in ("clk", "clock"):
                clk_name = p["name"]
            elif lower_n in ("rst_n", "reset_n", "aresetn"):
                rst_sig = p["name"]
                rst_active_low = True
            elif lower_n in ("rst", "reset"):
                rst_sig = p["name"]
                rst_active_low = False
            else:
                stim_inputs.append(p)
        else:
            decls.append(f"    wire {w}{p['name']};")
        conns.append(f".{p['name']}({p['name']})")

    tb_lines = [
        "`timescale 1ns/1ps",
        "",
        f"module {tb_name};",
        *decls,
        "",
        f"    {mod_name} dut ({', '.join(conns)});",
    ]
    if clk_name:
        tb_lines.extend(["", f"    always #5 {clk_name} = ~{clk_name};"])

    tb_lines.extend(
        [
            "",
            "    initial begin",
            '        $dumpfile("dump.vcd");',
            f"        $dumpvars(0, {tb_name});",
        ]
    )
    if rst_sig:
        init_rst = "0" if rst_active_low else "1"
        rel_rst = "1" if rst_active_low else "0"
        tb_lines.append(f"        {rst_sig} = {init_rst}; #12; {rst_sig} = {rel_rst};")

    if stim_inputs:
        for i in range(min(4, max(2, len(stim_inputs) + 1))):
            assigns = " ".join(f"{inp['name']} = {(i + idx) % 2};" for idx, inp in enumerate(stim_inputs))
            step = f"@(posedge {clk_name}); #1;" if clk_name else "#10;"
            out_fmt = " ".join(f"{p['name']}=%b" for p in dut_sig["ports"] if p["dir"] != "input")
            out_args = ", ".join(p["name"] for p in dut_sig["ports"] if p["dir"] != "input")
            disp = f' $display("t=%0t {out_fmt}", $time, {out_args});' if out_args else ""
            tb_lines.append(f"        {assigns} {step}{disp}")
    elif clk_name:
        tb_lines.append(f"        repeat (6) @(posedge {clk_name}); #5;")
    else:
        tb_lines.append("        #20;")

    tb_lines.extend(["        $finish;", "    end", "endmodule", ""])
    tb_code = "\n".join(tb_lines)
    msg = (
        f"Generated a compilable self-checking testbench `{tb_name}` for DUT `{mod_name}` (from `{dut_file}`):\n"
        f"• Drives {len(dut_sig['ports'])} ports"
        + (f", 10ns clock `{clk_name}`" if clk_name else "")
        + (f", reset sequence `{rst_sig}`" if rst_sig else "")
        + ', and includes `$dumpfile("dump.vcd")` + `$finish;`.'
    )
    return tb_code, msg


def _analyze_waveform_behavior(waveform_summary: Optional[dict]) -> str:
    """Analyze simulated WaveformData summary to surface transitions, clocks, and X/Z anomalies."""
    if not waveform_summary or not waveform_summary.get("signals"):
        return (
            "No waveform trace was provided to inspect. Click **Run Simulation** (or **Run Sample** in Challenges) first, "
            "and make sure your testbench includes `$dumpfile` / `$dumpvars(0, <tb_module>);`."
        )
    signals = waveform_summary["signals"]
    timescale = waveform_summary.get("timescale", "1ns")
    end_time = waveform_summary.get("endTime", 0)
    clocks = []
    stuck_x = []
    static_sigs = []
    active_sigs = []

    for s in signals:
        name = s.get("fullName") or s.get("name") or "sig"
        tr = s.get("transitions") or []
        t_cnt = s.get("transitionCount", len(tr))
        vals = [str(x.get("value", "")).lower() for x in tr] if tr else []
        last_val = str(s.get("lastValue") or (vals[-1] if vals else "")).lower()
        if "x" in last_val or any("x" in v for v in vals[-1:]):
            stuck_x.append(name)
        if t_cnt >= 6 and s.get("width", 1) == 1 and "clk" in name.lower():
            clocks.append(f"{name} ({t_cnt} edges)")
        elif t_cnt > 1:
            active_sigs.append(f"{name} ({t_cnt} changes)")
        else:
            static_sigs.append(f"{name}={last_val or '?'}")

    parts = [f"**Waveform Trace Analysis** (Scale: `{timescale}`, Duration: `0 .. {end_time}`, {len(signals)} signals):"]
    if clocks:
        parts.append("• **Clocks Detected**: " + ", ".join(clocks[:4]))
    if active_sigs:
        parts.append("• **Active Signals**: " + ", ".join(active_sigs[:8]))
    if stuck_x:
        parts.append(
            f"• **Unknown 'X' Warning**: {', '.join(stuck_x[:6])} remained/ended at `'X'`. "
            "Check active-high vs active-low reset initialization or undriven module outputs."
        )
    if static_sigs and not active_sigs:
        parts.append(
            f"• **Static Waveform Notice**: Only static values observed ({', '.join(static_sigs[:5])}). "
            "Ensure `$dumpvars(0, <tb_module>)` targets your testbench root module and stimulus toggles inputs over `#delays`."
        )
    return "\n".join(parts)


def _generate_socratic_coach(
    target_path: str,
    content: str,
    diagnostics: List[dict],
    challenge_context: Optional[dict],
    sim_stdout: str,
    compile_stderr: str,
) -> str:
    """Provide guiding engineering hints without spoiling full solution code."""
    lines = content.splitlines()
    title = (challenge_context or {}).get("title") or target_path
    failed_cases = (challenge_context or {}).get("failedCases") or []
    hints: List[str] = [f"**AI RTL Coach (`{title}` — {target_path})**"]

    if compile_stderr.strip() or any(d["severity"] == "error" for d in diagnostics):
        errs = [d for d in diagnostics if d["severity"] == "error"][:3]
        hints.append("Let's fix the syntax/type error before grading behavior:")
        for e in errs:
            hints.append(f"• Line {e.get('line') or '?'}: {e['explanation']} *Question to check*: {e['suggestion']}")
    else:
        has_todo = any("TODO" in ln for ln in lines)
        if has_todo:
            hints.append("• I still see `// TODO` in your module—check which outputs are `wire` (`assign`) vs `reg` (`always`).")
        if failed_cases:
            hints.append(f"• Failed grader checks: **{', '.join(str(c) for c in failed_cases[:5])}**.")
        if "always @" in content and "<=" not in content and "posedge" in content:
            hints.append("• Hint: Sequential `always @(posedge clk)` blocks should use non-blocking `<=`, never blocking `=`.")
        if "always @(*)" in content and "default:" not in content and "case" in content:
            hints.append("• Hint: Add a `default:` branch inside `case` so no unintended latches are synthesized.")
        if not failed_cases and not has_todo:
            hints.append("• Ask a specific doubt, or click **Run Sample** to inspect signal waveforms edge-by-edge!")
        if sim_stdout.strip():
            hints.append("• Observe your `$display` trace timestamps to see which input vector or clock edge diverges from expectation.")
    return "\n".join(hints)


def _scrub_secrets(text: str) -> str:
    return re.sub(r"([?&]key=)[^&\s]+", r"\1***", str(text))


def _validate_llm_base_url(base_url: str, provider: str) -> str:
    """Block SSRF against local files, cloud metadata endpoints, and arbitrary internal hosts."""
    raw = (base_url or "").strip()
    if not raw:
        return ""
    parsed = urllib.parse.urlparse(raw)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise ValueError("Custom AI Base URL must be a valid http:// or https:// URL.")
    host = parsed.hostname.lower()
    if host in ("169.254.169.254", "metadata.google.internal"):
        raise ValueError("Metadata URLs are forbidden for AI Base URL.")
    is_local_ollama = host in ("localhost", "127.0.0.1", "::1") and provider in ("ollama", "openai_compatible")
    if parsed.scheme == "http" and not is_local_ollama:
        raise ValueError("Custom AI Base URL must use https:// (except localhost Ollama).")
    if not is_local_ollama:
        try:
            infos = socket.getaddrinfo(host, None)
            for info in infos:
                ip = ipaddress.ip_address(info[4][0])
                if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast:
                    raise ValueError(f"Blocked internal/private address '{host}' in AI Base URL.")
        except ValueError:
            raise
        except Exception:
            pass
    return raw


_PROVIDER_PRESETS: Dict[str, dict] = {
    "auto": {"label": "Smart Auto AI", "defaultModel": "auto", "defaultBaseUrl": "", "requiresKey": False},
    "ollama": {"label": "Local Ollama", "defaultModel": "qwen2.5-coder:7b", "defaultBaseUrl": "http://localhost:11434/v1", "requiresKey": False},
    "gemini": {"label": "Google Gemini", "defaultModel": "gemini-2.0-flash", "defaultBaseUrl": "https://generativelanguage.googleapis.com/v1beta", "requiresKey": True},
    "groq": {"label": "Groq Cloud (Llama 3.3)", "defaultModel": "llama-3.3-70b-versatile", "defaultBaseUrl": "https://api.groq.com/openai/v1", "requiresKey": True},
    "openai": {"label": "OpenAI", "defaultModel": "gpt-4o-mini", "defaultBaseUrl": "https://api.openai.com/v1", "requiresKey": True},
    "openrouter": {"label": "OpenRouter", "defaultModel": "meta-llama/llama-3.3-70b-instruct:free", "defaultBaseUrl": "https://openrouter.ai/api/v1", "requiresKey": True},
    "deepseek": {"label": "DeepSeek", "defaultModel": "deepseek-chat", "defaultBaseUrl": "https://api.deepseek.com/v1", "requiresKey": True},
    "openai_compatible": {"label": "Custom OpenAI-Compatible", "defaultModel": "gpt-4o-mini", "defaultBaseUrl": "http://localhost:1234/v1", "requiresKey": False},
}


def _parse_llm_json(raw_text: str) -> dict:
    """Parse JSON strictly or gracefully recover markdown-wrapped JSON or prose + Verilog fences."""
    txt = (raw_text or "").strip()
    if not txt:
        raise ValueError("Empty response from AI provider.")

    # Strip ```json ... ``` wrapper if present
    fence_m = re.match(r"^```(?:json)?\s*\r?\n([\s\S]*?)\r?\n?```$", txt, re.IGNORECASE)
    if fence_m:
        txt = fence_m.group(1).strip()

    try:
        parsed = json.loads(txt)
        if isinstance(parsed, dict):
            return parsed
    except Exception:
        pass

    # Extract balanced JSON object substring if prose precedes JSON
    start = txt.find("{")
    end = txt.rfind("}")
    if start != -1 and end > start:
        try:
            parsed = json.loads(txt[start : end + 1])
            if isinstance(parsed, dict):
                return parsed
        except Exception:
            pass

    # Graceful fallback for models returning Markdown + fenced Verilog code
    code_m = re.search(r"```(?:verilog|systemverilog|sv|v)?\s*\r?\n([\s\S]*?)```", raw_text, re.IGNORECASE)
    code_blk = code_m.group(1).strip() if code_m else ""
    explanation = re.sub(r"```[\s\S]*?```", "", raw_text).strip() or raw_text.strip()
    return {
        "explanation": explanation,
        "answer": explanation,
        "summary": "AI response",
        "patchedContent": code_blk if ("module " in code_blk and "endmodule" in code_blk) else None,
        "generatedCodeBlock": code_blk,
        "codeSnippet": code_blk,
    }


def _resolve_env_api_key(settings: Any, prov: str) -> str:
    p = (prov or "").lower().strip()
    if p == "gemini":
        return settings.gemini_api_key or ""
    if p == "deepseek":
        return settings.deepseek_api_key or ""
    return settings.openai_api_key or ""


def _format_http_error(exc: Exception) -> str:
    if isinstance(exc, urllib.error.HTTPError):
        try:
            body_raw = exc.read().decode("utf-8", errors="ignore")
            try:
                err_obj = json.loads(body_raw)
                msg = (
                    (err_obj.get("error") or {}).get("message")
                    if isinstance(err_obj.get("error"), dict)
                    else err_obj.get("message") or body_raw
                )
            except Exception:
                msg = body_raw
            detail = _scrub_secrets((msg or str(exc)).strip()[:300])
            return f"HTTP {exc.code}: {detail}"
        except Exception:
            pass
    return _scrub_secrets(exc)


def _call_json_llm(
    provider: str,
    model: str,
    base_url: str,
    api_key: str,
    system_prompt: str,
    user_msg: str,
    timeout_s: float = 25.0,
) -> dict:
    """Invoke Gemini, DeepSeek, ChatGPT/OpenAI, Ollama, Groq, OpenRouter, or custom OpenAI-compatible API."""
    prov = provider.lower().strip()
    if prov == "chatgpt":
        prov = "openai"
    safe_base = _validate_llm_base_url(base_url, prov)
    preset = _PROVIDER_PRESETS.get(prov, _PROVIDER_PRESETS["openai"])

    if prov == "gemini":
        if not api_key:
            raise RuntimeError("GEMINI_API_KEY is not configured.")
        mdl = model or preset["defaultModel"]
        if safe_base:
            base_clean = safe_base.rstrip("/")
            url = base_clean if ":generateContent" in base_clean else f"{base_clean}/models/{mdl}:generateContent"
        else:
            url = f"https://generativelanguage.googleapis.com/v1beta/models/{mdl}:generateContent"
        body = {
            "contents": [{"parts": [{"text": system_prompt + "\n\n" + user_msg}]}],
            "generationConfig": {"responseMimeType": "application/json", "temperature": 0.15},
        }
        req = urllib.request.Request(
            url,
            data=json.dumps(body).encode("utf-8"),
            headers={"Content-Type": "application/json", "x-goog-api-key": api_key},
        )
        try:
            with urllib.request.urlopen(req, timeout=timeout_s) as resp:
                data = json.loads(resp.read().decode("utf-8"))
        except Exception as exc:
            raise RuntimeError(_format_http_error(exc)) from exc
        raw_parts = (data.get("candidates") or [{}])[0].get("content", {}).get("parts") or []
        raw_text = "".join(p.get("text", "") for p in raw_parts if isinstance(p, dict)).strip()
        if not raw_text:
            raise ValueError("Empty response from Gemini API.")
        return _parse_llm_json(raw_text)

    if prov in ("ollama", "openai_compatible"):
        base = safe_base or preset["defaultBaseUrl"]
        endpoint = base.rstrip("/") + "/chat/completions"
        mdl = model or preset["defaultModel"]
    else:
        if not api_key and not safe_base:
            raise RuntimeError(f"API key is not configured for provider '{prov}'.")
        base = safe_base or preset["defaultBaseUrl"]
        endpoint = base.rstrip("/") + "/chat/completions"
        mdl = model or preset["defaultModel"]

    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    if prov == "openrouter":
        headers["HTTP-Referer"] = "https://vidora.local"
        headers["X-Title"] = "VIDORA"

    mdl_lower = mdl.lower()
    is_reasoning_model = (
        any(tag in mdl_lower for tag in ("reasoner", "o1-", "o3-", "-r1"))
        or mdl_lower in ("o1", "o3")
    )
    body: Dict[str, Any] = {
        "model": mdl,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_msg},
        ],
    }
    if not is_reasoning_model:
        body["temperature"] = 0.15
        if prov in ("openai", "groq", "deepseek"):
            body["response_format"] = {"type": "json_object"}

    req = urllib.request.Request(endpoint, data=json.dumps(body).encode("utf-8"), headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=timeout_s) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except Exception as exc:
        raise RuntimeError(_format_http_error(exc)) from exc
    msg_obj = data["choices"][0]["message"]
    raw_text = (msg_obj.get("content") or msg_obj.get("reasoning_content") or "").strip()
    return _parse_llm_json(raw_text)


def _list_local_ollama_models(timeout_s: float = 0.4) -> List[str]:
    if os.environ.get("VERILOGTUTOR_DISABLE_AUTO_OLLAMA") == "1":
        return []
    try:
        req = urllib.request.Request("http://127.0.0.1:11434/api/tags")
        with urllib.request.urlopen(req, timeout=timeout_s) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        return [m.get("name") for m in data.get("models", []) if m.get("name")]
    except Exception:
        return []


def get_ai_provider_status() -> dict:
    settings = get_settings()
    ollama_models = _list_local_ollama_models()
    configured = (settings.ai_debug_provider or "none").lower().strip()
    has_key = bool(settings.openai_api_key or settings.gemini_api_key or settings.deepseek_api_key)
    return {
        "configuredDefaultProvider": configured,
        "configuredModel": settings.ai_model or "",
        "backendHasApiKey": has_key,
        "localOllamaAvailable": len(ollama_models) > 0,
        "ollamaModels": ollama_models,
        "recommendedOllamaModel": _auto_detect_local_ollama() or "",
        "builtinCapabilities": [
            "Live Icarus Verilog compiler analysis",
            "Static wire/reg dataflow repair & sensitivity/latch fixing",
            "Multi-turn Tutor + RTL code synthesis + Engineering calculator & Truth Table generator",
            "Wikipedia general-knowledge fallback",
        ],
        "presets": _PROVIDER_PRESETS,
    }


def test_ai_connection(provider: str, model: str = "", base_url: str = "", api_key: str = "") -> dict:
    prov = (provider or "none").lower().strip()
    if prov == "chatgpt":
        prov = "openai"
    if prov in ("none", "builtin", "offline", "auto", ""):
        if prov == "auto":
            om = _list_local_ollama_models(timeout_s=0.8)
            if om:
                return {"ok": True, "provider": f"auto:ollama ({om[0]})", "message": f"Connected to local Ollama ({len(om)} model(s) ready) + built-in RTL engine."}
        return {"ok": True, "provider": "builtin-rtl-engine", "message": "Built-in offline AI engine, compiler diagnostics, and engineering calculator are ready."}
    if prov == "ollama":
        _validate_llm_base_url(base_url, prov)
        om = _list_local_ollama_models(timeout_s=1.0)
        if not base_url and not om:
            raise RuntimeError("Local Ollama is not responding at http://localhost:11434 or has no pulled models. Run: ollama pull qwen2.5-coder:7b")
    eff_key = api_key or _resolve_env_api_key(get_settings(), prov)
    res = _call_json_llm(
        provider=prov,
        model=model,
        base_url=base_url,
        api_key=eff_key,
        system_prompt='Reply strictly in JSON: {"ok": true, "message": "pong"}',
        user_msg="Respond with ok=true to verify VIDORA API connectivity.",
        timeout_s=12.0,
    )
    return {
        "ok": True,
        "provider": prov,
        "model": model or _PROVIDER_PRESETS.get(prov, {}).get("defaultModel", ""),
        "message": str(res.get("message") or "AI provider verified successfully!"),
    }


def _call_external_llm(
    provider: str,
    model: str,
    base_url: str,
    api_key: str,
    target_file_path: str,
    target_file_content: str,
    context_files: List[Dict[str, str]],
    compile_stderr: str,
    sim_stderr: str,
    sim_stdout: str,
    user_question: str,
    assist_mode: str = "debug",
    waveform_summary: Optional[dict] = None,
    challenge_context: Optional[dict] = None,
    history: Optional[List[Dict[str, str]]] = None,
    custom_knowledge: Optional[List[Dict[str, str]]] = None,
) -> dict:
    """Call external or local LLM strictly scoped to target_file_path."""
    ctx_summary = "\n\n".join(
        f"// READ-ONLY CONTEXT FILE: {f['path']}\n{f['content'][:6000]}"
        for f in context_files
        if f.get("path") != target_file_path
    )
    wf_snippet = json.dumps(waveform_summary, indent=1)[:2500] if waveform_summary else "(none)"
    ch_snippet = json.dumps(challenge_context)[:2000] if challenge_context else "(none)"
    hist_snippet = "\n".join(f"{m['role'].upper()}: {m['content'][:500]}" for m in (history or [])[-6:])
    trained_block = _format_custom_training_prompt(custom_knowledge)
    system_prompt = (
        "You are VIDORA AI, a senior VLSI RTL architect and verification engineer.\n"
        f"You have READ access to all provided project files and EDIT access ONLY to the single active file: '{target_file_path}'.\n"
        "NEVER propose editing any other file or running shell commands. Answer accurately for IEEE Verilog-2005 / SystemVerilog-2012.\n"
        "If assist_mode is 'socratic', give sharp diagnostic clues without revealing full challenge solutions.\n"
        "If assist_mode is 'optimize', report hardware resource/timing bottlenecks and optionally refactor target_file_path.\n"
        "If assist_mode is 'testbench' and the active file is a DUT, put the runnable testbench in 'generatedCodeBlock' and keep 'patchedContent' null.\n"
        "Respond strictly as JSON with keys:\n"
        '{"explanation": "clear deep engineering explanation", "summary": "brief change summary", '
        '"patchedContent": "complete updated content for target_file_path or null", "generatedCodeBlock": "optional helper snippet or empty string"}'
    )
    user_msg = (
        f"ASSIST MODE: {assist_mode}\n"
        f"TARGET EDITABLE FILE: {target_file_path}\n"
        f"```verilog\n{target_file_content}\n```\n\n"
        f"{ctx_summary}\n\n"
        f"COMPILER STDERR:\n{compile_stderr or '(none)'}\n\n"
        f"SIMULATION STDOUT:\n{sim_stdout or '(none)'}\n\n"
        f"SIMULATION STDERR:\n{sim_stderr or '(none)'}\n\n"
        f"WAVEFORM SUMMARY:\n{wf_snippet}\n\n"
        f"CHALLENGE CONTEXT:\n{ch_snippet}\n\n"
        + (f"{trained_block}\n\n" if trained_block else "")
        + (f"RECENT CHAT:\n{hist_snippet}\n\n" if hist_snippet else "")
        + f"USER REQUEST: {user_question or 'Diagnose issues in this file and propose an exact fix.'}"
    )
    return _call_json_llm(provider, model, base_url, api_key, system_prompt, user_msg)


_RTL_TEMPLATES_SNIPPETS: Dict[str, tuple[str, str]] = {
    "counter": (
        "4-Bit Synchronous Up-Counter with Active-Low Reset & Enable",
        "`timescale 1ns/1ps\nmodule counter_4bit (\n    input  wire       clk,\n    input  wire       rst_n,\n    input  wire       en,\n    output reg  [3:0] count\n);\n    always @(posedge clk) begin\n        if (!rst_n)      count <= 4'd0;\n        else if (en)     count <= count + 4'd1;\n    end\nendmodule\n",
    ),
    "shift register": (
        "4-Bit Serial-In Parallel-Out (SIPO) Shift Register",
        "`timescale 1ns/1ps\nmodule shift_reg_4bit (\n    input  wire       clk,\n    input  wire       rst_n,\n    input  wire       si,\n    output reg  [3:0] q\n);\n    always @(posedge clk) begin\n        if (!rst_n) q <= 4'b0000;\n        else        q <= {q[2:0], si};\n    end\nendmodule\n",
    ),
    "mux": (
        "4:1 Parameterized Combinational Multiplexer",
        "`timescale 1ns/1ps\nmodule mux_4to1 #(parameter W = 1) (\n    input  wire [W-1:0] i0, i1, i2, i3,\n    input  wire [1:0]   sel,\n    output reg  [W-1:0] y\n);\n    always @(*) begin\n        case (sel)\n            2'b00:   y = i0;\n            2'b01:   y = i1;\n            2'b10:   y = i2;\n            2'b11:   y = i3;\n            default: y = {W{1'b0}};\n        endcase\n    end\nendmodule\n",
    ),
    "decoder": (
        "2-to-4 Active-High Decoder with Enable",
        "`timescale 1ns/1ps\nmodule decoder_2to4 (\n    input  wire       en,\n    input  wire [1:0] a,\n    output reg  [3:0] y\n);\n    always @(*) begin\n        y = 4'b0000;\n        if (en) y[a] = 1'b1;\n    end\nendmodule\n",
    ),
    "fsm": (
        "2-Process Moore Finite State Machine Skeleton",
        "`timescale 1ns/1ps\nmodule fsm_moore (\n    input  wire clk,\n    input  wire rst_n,\n    input  wire start,\n    output reg  done\n);\n    localparam [1:0] IDLE = 2'd0, RUN = 2'd1, FINISH = 2'd2;\n    reg [1:0] state, next_state;\n\n    always @(posedge clk) begin\n        if (!rst_n) state <= IDLE;\n        else        state <= next_state;\n    end\n\n    always @(*) begin\n        next_state = state;\n        done = 1'b0;\n        case (state)\n            IDLE:   if (start) next_state = RUN;\n            RUN:    next_state = FINISH;\n            FINISH: begin done = 1'b1; next_state = IDLE; end\n            default: next_state = IDLE;\n        endcase\n    end\nendmodule\n",
    ),
    "fifo": (
        "Synchronous Circular FIFO Queue",
        "`timescale 1ns/1ps\nmodule sync_fifo #(parameter DW = 8, DEPTH = 4) (\n    input  wire          clk, rst_n, wr_en, rd_en,\n    input  wire [DW-1:0] din,\n    output reg  [DW-1:0] dout,\n    output wire          full, empty\n);\n    localparam AW = $clog2(DEPTH), CW = $clog2(DEPTH + 1);\n    reg [DW-1:0] mem [0:DEPTH-1];\n    reg [AW-1:0] wp, rp;\n    reg [CW-1:0] cnt;\n    assign empty = (cnt == 0);\n    assign full  = (cnt == DEPTH);\n    wire do_w = wr_en && !full, do_r = rd_en && !empty;\n    always @(posedge clk) begin\n        if (!rst_n) begin wp <= 0; rp <= 0; cnt <= 0; dout <= 0; end\n        else begin\n            if (do_w) begin mem[wp] <= din; wp <= wp + 1'b1; end\n            if (do_r) begin dout <= mem[rp]; rp <= rp + 1'b1; end\n            case ({do_w, do_r})\n                2'b10: cnt <= cnt + 1'b1;\n                2'b01: cnt <= cnt - 1'b1;\n                default: cnt <= cnt;\n            endcase\n        end\n    end\nendmodule\n",
    ),
    "pwm": (
        "8-Bit PWM Pulse-Width Modulator",
        "`timescale 1ns/1ps\nmodule pwm_gen (\n    input  wire       clk, rst_n,\n    input  wire [7:0] duty,\n    output wire       pwm_out\n);\n    reg [7:0] cnt;\n    always @(posedge clk) cnt <= !rst_n ? 8'd0 : (cnt + 8'd1);\n    assign pwm_out = (cnt < duty);\nendmodule\n",
    ),
    "full adder": (
        "1-Bit Full Adder Module",
        "`timescale 1ns/1ps\nmodule full_adder (\n    input  wire a, b, cin,\n    output wire sum, cout\n);\n    assign sum  = a ^ b ^ cin;\n    assign cout = (a & b) | (cin & (a ^ b));\nendmodule\n",
    ),
    "half adder": (
        "1-Bit Half Adder Module",
        "`timescale 1ns/1ps\nmodule half_adder (\n    input  wire a, b,\n    output wire sum, carry\n);\n    assign sum   = a ^ b;\n    assign carry = a & b;\nendmodule\n",
    ),
}


def _synthesize_rtl_snippet(question: str) -> Optional[tuple[str, str]]:
    ql = (question or "").lower()
    if not any(w in ql for w in ("write", "generate", "create", "implement", "show me", "example", "build", "make")):
        return None
    for key, (title, code) in _RTL_TEMPLATES_SNIPPETS.items():
        if key in ql:
            return title, code
    return None


def _run_live_compile_check(all_files: List[Dict[str, str]]) -> str:
    """Run quick Icarus Verilog compile-only check so AI sees live errors even before manual Run."""
    try:
        from app.sandbox.runner import run_hdl_simulation

        joined = "\n".join(f.get("content", "") for f in all_files)
        std = "2012" if (any(f.get("path", "").endswith(".sv") for f in all_files) or re.search(r"\b(?:always_ff|always_comb|typedef\s+enum|logic)\b", joined)) else "2005"
        res = run_hdl_simulation(files=all_files, standard=std, compile_only=True)
        if res.backend_mode in ("none", "unavailable"):
            return ""
        return (res.compile_stderr or "").strip()
    except Exception:
        return ""


_TYPO_CORRECTIONS: Dict[str, str] = {
    "vertilog": "verilog",
    "verlog": "verilog",
    "verliog": "verilog",
    "systemvertilog": "systemverilog",
    "bloking": "blocking",
    "nonbloking": "nonblocking",
    "non-bloking": "nonblocking",
    "seqential": "sequential",
    "combintional": "combinational",
    "combinatinal": "combinational",
    "fliflop": "flipflop",
    "flip-flop": "flipflop",
    "latche": "latch",
    "multplexer": "multiplexer",
    "testbanch": "testbench",
    "wavefrom": "waveform",
    "metastabilty": "metastability",
    "synthesys": "synthesis",
    "sensitivty": "sensitivity",
    "sequance": "sequence",
}

_HDL_VOCAB: Tuple[str, ...] = (
    "verilog",
    "systemverilog",
    "blocking",
    "nonblocking",
    "sequential",
    "combinational",
    "flipflop",
    "register",
    "latch",
    "multiplexer",
    "decoder",
    "encoder",
    "counter",
    "testbench",
    "waveform",
    "sensitivity",
    "parameter",
    "localparam",
    "generate",
    "synthesis",
    "simulation",
    "metastability",
    "karnaugh",
    "module",
    "always",
    "assign",
    "posedge",
    "negedge",
    "reset",
    "timescale",
    "dumpvars",
    "fifo",
    "moore",
    "mealy",
    "sequence",
    "detector",
)

_GREETING_EXACT = {
    "hi",
    "hello",
    "hey",
    "hiya",
    "yo",
    "good morning",
    "good afternoon",
    "good evening",
    "help",
    "who are you",
    "what are you",
    "what can you do",
    "thanks",
    "thank you",
    "thx",
}

_CHALLENGE_HINTS: Tuple[Tuple[Tuple[str, ...], str, str], ...] = (
    (
        ("and gate", "or gate", "not gate"),
        "Basic Combinational Gates Challenge Guide",
        "Keep outputs as continuous `wire` signals using `assign y = a & b;` (or `|`, `~`). Avoid clocking simple logic gates!",
    ),
    (
        ("half adder", "full adder", "carry", "sum"),
        "Half / Full Adder Challenge Guide",
        "Half Adder: `sum = a ^ b`, `carry = a & b`. Full Adder: `sum = a ^ b ^ cin`, `cout = (a & b) | (cin & (a ^ b))`.",
    ),
    (
        ("4:1", "4-to-1", "multiplexer", "2-to-4", "decoder"),
        "Mux & Decoder Challenge Guide",
        "Inside `always @(*)`, initialize output to `0` first (`default:` in `case(sel)` or `y = 4'b0;`) so no latch is inferred when signals toggle.",
    ),
    (
        ("4-bit counter", "up counter", "counter"),
        "4-Bit Counter Challenge Guide",
        "Trigger on `always @(posedge clk)` (or async reset per challenge port list). Clear `count <= 4'd0` on reset, and increment with non-blocking `count <= count + 4'd1` when enabled.",
    ),
    (
        ("sequence detector", "101", "1011", "fsm design"),
        "Sequence Detector & FSM Challenge Guide",
        "Use the 2-always Moore/Mealy template: sequential `always @(posedge clk)` updates `state <= next_state`, while combinational `always @(*)` sets `next_state` + default `detected = 1'b0;` for every state.",
    ),
    (
        ("synchronous fifo", "fifo challenge", "fifo"),
        "Synchronous FIFO Challenge Guide",
        "Track `count` up to `DEPTH` (`empty = (count == 0)`, `full = (count == DEPTH)`). Gate writes (`wr_en && !full`) and reads (`rd_en && !empty`) cleanly, handling simultaneous read+write without double-counting.",
    ),
)


def _normalize_hdl_typos(text: str) -> str:
    """Normalize common HDL misspellings via direct aliases + fuzzy vocabulary matching."""
    words = re.findall(r"[a-zA-Z0-9_'-]+|\s+|[^\w\s]", text.lower())
    out: List[str] = []
    for tok in words:
        if not re.match(r"^[a-z]{4,}$", tok):
            out.append(tok)
            continue
        if tok in _TYPO_CORRECTIONS:
            out.append(_TYPO_CORRECTIONS[tok])
            continue
        if tok in _HDL_VOCAB:
            out.append(tok)
            continue
        close = difflib.get_close_matches(tok, _HDL_VOCAB, n=1, cutoff=0.84)
        out.append(close[0] if close else tok)
    return "".join(out)


def _handle_greeting_or_meta(question: str, context_label: str = "") -> Optional[str]:
    clean = re.sub(r"[!?.,]+$", "", (question or "").lower().strip())
    if clean in _GREETING_EXACT or clean.startswith(("hi ", "hello ", "hey ", "thank you", "thanks ")):
        if "thank" in clean or clean == "thx":
            return "You're welcome! Ask anytime when debugging RTL, testbenches, waveforms, or teaching me new rules via **Train AI**."
        ctx = f" while studying **{context_label}**" if context_label else ""
        return (
            f"Hello! I'm **VIDORA AI**{ctx}. Here's how I can help right away:\n"
            "• **Concept & HDL Doubts**: Ask about `wire` vs `reg`, `<=` vs `=`, latches, FSMs, FIFOs, timing, or `$clog2`.\n"
            "• **Live RTL Debugging**: Click **Debug My Lab Code** to compile with Icarus Verilog and get an exact single-file patch.\n"
            "• **Truth Tables & Engineering Math**: Try `truth table for a & (b ^ c)` or `0xFF in binary`.\n"
            "• **Train AI**: Use the **Train AI** panel above to teach me your own custom Q&A rules and RTL templates!"
        )
    return None


def _match_challenge_hint(q_norm: str) -> Optional[Tuple[str, str]]:
    if not any(k in q_norm for k in ("challenge", "hint", "solve", "approach", "implement", "how to", "detector")):
        return None
    for kws, title, tip in _CHALLENGE_HINTS:
        if any(_kw_match(k, q_norm) for k in kws):
            return title, tip
    return None


def _format_custom_training_prompt(entries: Optional[List[Dict[str, str]]]) -> str:
    if not entries:
        return ""
    lines = ["USER-TRAINED CUSTOM KNOWLEDGE (prioritize when relevant):"]
    for item in entries[:15]:
        topic = item.get("topic", "").strip()
        ans = item.get("answer", "").strip()[:350]
        code = item.get("codeSnippet", "").strip()[:300]
        line = f"- Topic: {topic} | Answer: {ans}"
        if code:
            line += f" | Code: `{code.splitlines()[0]}`"
        lines.append(line)
    return "\n".join(lines)


def _match_custom_training(question: str, entries: Optional[List[Dict[str, str]]]) -> Optional[Dict[str, str]]:
    """Find best user-trained Q&A entry matching exact phrase, token overlap, or fuzzy sequence similarity."""
    if not entries or not question.strip():
        return None
    q_norm = _normalize_hdl_typos(question)
    stop = {"what", "when", "where", "which", "who", "how", "why", "is", "are", "the", "a", "an", "in", "for", "of", "to", "explain", "tell", "me", "about"}
    q_tokens = {w for w in re.findall(r"[a-z0-9_]{2,}", q_norm) if w not in stop}

    best_entry: Optional[Dict[str, str]] = None
    best_score = 0.0
    for item in entries:
        topic_raw = (item.get("topic") or "").strip()
        if not topic_raw:
            continue
        t_norm = _normalize_hdl_typos(topic_raw)
        if t_norm == q_norm or (len(t_norm) >= 3 and t_norm in q_norm):
            return item
        t_tokens = {w for w in re.findall(r"[a-z0-9_]{2,}", t_norm) if w not in stop}
        score = 0.0
        if q_tokens and t_tokens:
            overlap = len(q_tokens & t_tokens)
            union = len(q_tokens | t_tokens)
            score = overlap / len(t_tokens) if len(t_tokens) <= 4 else (overlap / max(union, 1))
        seq_ratio = difflib.SequenceMatcher(None, t_norm, q_norm).ratio()
        combined = max(score, seq_ratio * 0.9)
        if combined > best_score:
            best_score = combined
            best_entry = item
    return best_entry if best_score >= 0.52 else None


def _answer_code_or_general_question(
    question: str,
    safe_target: str,
    target_content: str,
    diagnostics: List[dict],
    challenge_context: Optional[dict],
    custom_knowledge: Optional[List[Dict[str, str]]] = None,
) -> tuple[str, str, str]:
    """Answer line-specific, custom-trained, architectural, RTL-synthesis, math, or general questions."""
    ql = _normalize_hdl_typos(question or "").strip()
    greet = _handle_greeting_or_meta(question)
    if greet:
        return greet, "", "builtin-rtl-engine"

    trained = _match_custom_training(question, custom_knowledge)
    if trained:
        return (
            f"**Trained Rule — {trained['topic']}**\n{trained['answer']}",
            trained.get("codeSnippet", ""),
            "builtin-trained-ai",
        )

    # 1. Explicit line reference ("what does line 5 do?", "fix line 12")
    lm = re.search(r"\bline\s+(\d+)\b", ql)
    lines = target_content.splitlines()
    if lm:
        lno = int(lm.group(1))
        if 1 <= lno <= len(lines):
            raw_ln = lines[lno - 1]
            rel_diags = [d for d in diagnostics if d.get("line") == lno]
            msg = f"**Inspection of `{safe_target}` Line {lno}**:\n`{raw_ln.strip() or '(blank line)'}`"
            if rel_diags:
                msg += "\n" + "\n".join(f"• [{d['severity'].upper()}] {d['explanation']} Suggestion: {d['suggestion']}" for d in rel_diags)
            elif "assign " in raw_ln:
                msg += "\n• Continuous combinational assignment driving the LHS `wire` dynamically whenever RHS signals change."
            elif "<=" in raw_ln:
                msg += "\n• Non-blocking assignment (`<=`): samples RHS on clock edge and updates LHS flip-flop after active region."
            elif re.search(r"\balways\b", raw_ln):
                msg += "\n• Procedural hardware block entry defining either edge-triggered registers or combinational logic."
            return msg, "", "builtin-rtl-engine"

    # 2. Direct RTL synthesis snippet request ("write a 4-bit counter", "generate an fsm")
    synth = _synthesize_rtl_snippet(question)
    if synth:
        title, snippet = synth
        return f"Generated synthesizable **{title}** RTL ready to simulate:", snippet, "builtin-rtl-engine"

    # 3. Digital engineering math / base conversion / boolean truth table
    math_ans = _try_math_or_base_conversion(ql)
    if math_ans:
        return math_ans, "", "builtin-rtl-engine"

    # 4. Concept match across expanded HDL knowledge base
    for keywords, title, body, ex_snip in _TUTOR_TOPICS:
        if any(_kw_match(kw, ql) for kw in keywords):
            return f"**{title}**\n{body}", ex_snip, "builtin-rtl-engine"

    # 5. Challenge failed case / logic guidance
    ch_hint = _match_challenge_hint(ql)
    if ch_hint and not (challenge_context and challenge_context.get("failedCases")):
        ctitle, ctip = ch_hint
        return f"**{ctitle}**\n{ctip}", "", "builtin-rtl-engine"

    if challenge_context and challenge_context.get("failedCases"):
        f_cases = challenge_context["failedCases"]
        metrics = compute_rtl_metrics(target_content)
        hints = [
            f"**AI Challenge Analysis (`{challenge_context.get('title', safe_target)}`)**:",
            f"• Failing test cases: **{', '.join(str(c) for c in f_cases)}**.",
            f"• Detected RTL structure: {metrics['summary']} ({metrics['codeLines']} active lines).",
        ]
        if any("reset" in str(c).lower() for c in f_cases):
            hints.append("• Check active-low `!rst_n` vs active-high `rst` polarity and verify reset clears outputs/state to 0.")
        if any("overflow" in str(c).lower() or "wrap" in str(c).lower() or "roll" in str(c).lower() for c in f_cases):
            hints.append("• Check modular bit-width wrap-around and full/empty comparison conditions at boundary counts.")
        if metrics["flipFlopSignals"] == 0 and any(k in str(challenge_context.get("title", "")).lower() for k in ("counter", "shift", "fsm", "fifo", "detector")):
            hints.append("• No edge-triggered flip-flops (`<=` inside `always @(posedge clk)`) detected yet — sequential designs require clocked state updates.")
        return "\n".join(hints), "", "builtin-rtl-engine"

    # 6. Wikipedia factual lookup ONLY for genuine non-debug general-knowledge queries (never hijack "fix error"/"debug"!)
    debug_or_code_terms = (
        "fix", "fixer", "error", "correct", "repair", "debug", "solve", "patch", "bug", "issue", "syntax",
        "compile", "simulation", "testbench", "waveform", "vcd", "verilog", "systemverilog", "rtl", "hdl",
        "module", "always", "initial", "assign", "wire", "reg", "logic", "posedge", "negedge", "semicolon",
        "timescale", "dump", "finish", "signed", "unsigned", "this code", "my code", "file",
    )
    is_debug_or_code_ask = any(t in ql for t in debug_or_code_terms)
    if not diagnostics and not is_debug_or_code_ask and len(re.findall(r"[a-zA-Z]{3,}", ql)) >= 1:
        wiki = _lookup_wikipedia_summary(question)
        if wiki:
            wt, we, wu = wiki
            return f"**{wt}**\n{we}" + (f"\n\nSource: {wu}" if wu else ""), "", "builtin-tutor + wikipedia"

    if diagnostics:
        diag_summary = "\n".join(
            f"• [{d.get('severity', 'error').upper()}] Line {d.get('line') or '?'}: {d.get('title')} — {d.get('suggestion')}"
            for d in diagnostics[:5]
        )
        return (
            f"Checked `{safe_target}` ({len(lines)} lines). No automatic one-click rewrite could safely guess the intended logic here — inspect these compiler/lint diagnostics:\n{diag_summary}",
            "",
            "builtin-rtl-engine",
        )

    return "", "", "builtin-rtl-engine"


def generate_scoped_ai_assist(
    target_file_path: str,
    target_file_content: str,
    context_files: List[Dict[str, str]],
    compile_stderr: str = "",
    sim_stderr: str = "",
    sim_stdout: str = "",
    user_question: str = "",
    assist_mode: str = "debug",
    waveform_summary: Optional[dict] = None,
    challenge_context: Optional[dict] = None,
    history: Optional[List[Dict[str, str]]] = None,
    provider_override: Optional[str] = None,
    model_override: Optional[str] = None,
    base_url_override: Optional[str] = None,
    api_key_override: Optional[str] = None,
    custom_knowledge: Optional[List[Dict[str, str]]] = None,
) -> dict:
    """Analyze the project, run live compilation if needed, and optionally propose a single-file patch."""
    safe_target = validate_target_code_file(target_file_path)
    all_files = [{"path": safe_target, "content": target_file_content}] + [
        f for f in context_files if f.get("path") != safe_target
    ]

    settings = get_settings()
    provider = (provider_override or settings.ai_debug_provider or "none").lower().strip()
    if provider == "chatgpt":
        provider = "openai"
    model = model_override or settings.ai_model
    base_url = base_url_override or settings.ai_base_url
    api_key = api_key_override or _resolve_env_api_key(settings, provider)
    mode = (assist_mode or "debug").lower().strip()

    # Live Icarus compile feedback on CURRENT editor contents when compiler is available (falls back to caller stderr if unavailable/clean)
    effective_compile_stderr = compile_stderr
    if safe_target.lower().endswith((".v", ".sv")) and target_file_content.strip():
        live_err = _run_live_compile_check(all_files)
        if live_err:
            effective_compile_stderr = live_err

    diagnostics = analyze_compile_and_rtl(all_files, effective_compile_stderr, sim_stderr)

    # Auto-upgrade to running local Ollama when user selects Auto/default with no key
    if provider in ("", "none", "builtin", "auto") and not api_key and provider_override != "builtin":
        om = _auto_detect_local_ollama()
        if om:
            provider = "ollama"
            model = model or om

    explanation = ""
    summary = ""
    patched_content: Optional[str] = None
    generated_code_block = ""
    provider_used = "builtin-rtl-engine"
    fallback_note = ""

    if provider not in ("", "none", "builtin", "auto"):
        try:
            llm_out = _call_external_llm(
                provider=provider,
                model=model,
                base_url=base_url,
                api_key=api_key,
                target_file_path=safe_target,
                target_file_content=target_file_content,
                context_files=context_files,
                compile_stderr=effective_compile_stderr,
                sim_stderr=sim_stderr,
                sim_stdout=sim_stdout,
                user_question=user_question,
                assist_mode=mode,
                waveform_summary=waveform_summary,
                challenge_context=challenge_context,
                history=history,
                custom_knowledge=custom_knowledge,
            )
            explanation = str(llm_out.get("explanation") or llm_out.get("answer") or "")
            summary = str(llm_out.get("summary") or "AI-proposed patch")
            generated_code_block = str(llm_out.get("generatedCodeBlock") or llm_out.get("codeSnippet") or "")
            cand = llm_out.get("patchedContent")
            if isinstance(cand, str) and cand.strip() and cand != target_file_content:
                patched_content = cand
            provider_used = f"{provider}:{model or _PROVIDER_PRESETS.get(provider, {}).get('defaultModel', 'default')}"
        except ValueError:
            raise
        except Exception as exc:
            fallback_note = f"External AI provider '{provider}' unavailable ({_scrub_secrets(exc)}); used built-in offline RTL engine."

    if mode == "debug" and provider_used != "builtin-rtl-engine":
        if patched_content is None:
            # Safety backfill: even if external LLM only explained or failed to emit a code patch, apply deterministic fixes
            det_fb, fb_changes = _apply_deterministic_rtl_fixes(
                safe_target, target_file_content, effective_compile_stderr, sim_stderr, user_question, context_files=context_files
            )
            if det_fb != target_file_content:
                patched_content = det_fb
                summary = summary or " ".join(fb_changes)
                if fallback_note or explanation:
                    explanation = (explanation + "\n\nApplied deterministic compiler/RTL fixes:\n" + "\n".join(f"• {c}" for c in fb_changes)).strip()
        elif safe_target.lower().endswith((".v", ".sv")):
            llm_check_files = [{"path": safe_target, "content": patched_content}] + [
                f for f in context_files if f.get("path") != safe_target
            ]
            llm_err = _run_live_compile_check(llm_check_files)
            if llm_err.strip():
                repaired_llm, llm_rep_changes = _apply_deterministic_rtl_fixes(
                    safe_target, patched_content, llm_err, sim_stderr, user_question, context_files=context_files
                )
                if repaired_llm != patched_content and llm_rep_changes:
                    patched_content = repaired_llm
                    explanation = (explanation + "\n\nVerified & refined patch:\n" + "\n".join(f"• {c}" for c in llm_rep_changes)).strip()

    if patched_content is None and provider_used == "builtin-rtl-engine":
        q_lower = (user_question or "").lower()
        effective_mode = mode
        if effective_mode == "debug":
            if any(k in q_lower for k in ("explain", "line by line", "walkthrough")):
                effective_mode = "explain"
            elif any(k in q_lower for k in ("generate testbench", "write testbench", "create tb")):
                effective_mode = "testbench"
            elif "waveform" in q_lower and waveform_summary:
                effective_mode = "waveform"
            elif any(k in q_lower for k in ("optimize", "area", "timing", "complexity", "metrics")):
                effective_mode = "optimize"

        if effective_mode == "explain":
            explanation = _explain_verilog_line_by_line(safe_target, target_file_content)
            summary = "Line-by-line walkthrough"
        elif effective_mode == "testbench":
            tb_code, tb_msg = _synthesize_self_checking_testbench(safe_target, target_file_content, context_files)
            is_tb_file = "tb" in safe_target.lower() or "initial" in target_file_content
            if is_tb_file and (not target_file_content.strip() or len(target_file_content.splitlines()) <= 10):
                patched_content = tb_code
                explanation = tb_msg + f" Prepared patch for active testbench file `{safe_target}`."
                summary = f"Generated testbench in {safe_target}"
            else:
                generated_code_block = tb_code
                explanation = tb_msg + " Create or open a `tb_*.v` file and paste this testbench (edit scope stays locked to your active file)."
                summary = "Generated self-checking testbench snippet"
        elif effective_mode == "waveform":
            explanation = _analyze_waveform_behavior(waveform_summary)
            summary = "Waveform trace analysis"
        elif effective_mode == "socratic":
            explanation = _generate_socratic_coach(safe_target, target_file_content, diagnostics, challenge_context, sim_stdout, effective_compile_stderr)
            summary = "Socratic challenge hints"
        elif effective_mode == "optimize":
            metrics = compute_rtl_metrics(target_file_content)
            det_patched, changes = _apply_deterministic_rtl_fixes(
                safe_target, target_file_content, effective_compile_stderr, sim_stderr, user_question, context_files=context_files
            )
            if det_patched != target_file_content:
                patched_content = det_patched
            tips = [
                f"**RTL Architecture & Optimization Report (`{safe_target}`)**:",
                f"• **Classification**: {metrics['summary']}",
                f"• **Footprint**: {metrics['codeLines']} active lines | {metrics['inputPorts']} inputs, {metrics['outputPorts']} outputs | {metrics['caseBlocks']} case blocks.",
            ]
            if metrics["flipFlopSignals"] > 0:
                tips.append("• **Sequential Tip**: Keep combinational fan-in shallow before `posedge clk` registers and reset only essential control state to reduce LUT routing delay.")
            if metrics["caseBlocks"] > 0 and "default:" not in target_file_content:
                tips.append("• **Latch Risk**: A `case` block lacks `default:` — add a safe `default:` branch inside combinational logic to guarantee zero inferred latches.")
            if changes:
                tips.append("• **Auto-Cleanups Ready**: " + "; ".join(changes))
            explanation = "\n".join(tips)
            summary = "Architecture & optimization report"
        else:
            det_patched, changes = _apply_deterministic_rtl_fixes(
                safe_target,
                target_file_content,
                effective_compile_stderr,
                sim_stderr,
                user_question,
                context_files=context_files,
            )
            # Multi-pass compiler verification so cascading syntax/wire/reg/declaration errors fix together
            if safe_target.lower().endswith((".v", ".sv")):
                for _ in range(3):
                    recheck_files = [{"path": safe_target, "content": det_patched}] + [
                        f for f in context_files if f.get("path") != safe_target
                    ]
                    next_err = _run_live_compile_check(recheck_files)
                    if not next_err.strip():
                        break
                    pass2, pass2_changes = _apply_deterministic_rtl_fixes(
                        safe_target, det_patched, next_err, sim_stderr, user_question, context_files=context_files
                    )
                    if pass2 == det_patched:
                        break
                    det_patched = pass2
                    for c in pass2_changes:
                        if c not in changes:
                            changes.append(c)

            if det_patched != target_file_content:
                patched_content = det_patched
                summary = " ".join(changes)
                if safe_target.lower().endswith((".v", ".sv")):
                    post_files = [{"path": safe_target, "content": det_patched}] + [
                        f for f in context_files if f.get("path") != safe_target
                    ]
                    post_compile_err = _run_live_compile_check(post_files)
                    post_diags = analyze_compile_and_rtl(post_files, post_compile_err, sim_stderr)
                    target_base = os.path.basename(safe_target.replace("\\", "/"))
                    seen_keys = {(d.get("title"), d.get("file"), d.get("line")) for d in diagnostics}
                    for pd in post_diags:
                        pd_base = os.path.basename(str(pd.get("file") or "").replace("\\", "/"))
                        if pd.get("severity") == "error" and pd_base and pd_base != target_base:
                            key = (pd.get("title"), pd.get("file"), pd.get("line"))
                            if key not in seen_keys:
                                diagnostics.append(pd)
                                seen_keys.add(key)

            diag_lines = [f"- [{d['severity'].upper()}] {d['title']}: {d['explanation']} Fix: {d['suggestion']}" for d in diagnostics[:5]]
            q_ans, q_code, q_prov = ("", "", "builtin-rtl-engine")
            if user_question.strip() and not changes:
                q_ans, q_code, q_prov = _answer_code_or_general_question(
                    user_question, safe_target, target_file_content, diagnostics, challenge_context, custom_knowledge
                )
            if q_prov != "builtin-rtl-engine":
                provider_used = q_prov

            if changes:
                explanation = (
                    f"Prepared a scoped patch strictly for '{safe_target}':\n"
                    + "\n".join(f"• {c}" for c in changes)
                    + ("\n\nDiagnostics found:\n" + "\n".join(diag_lines) if diag_lines else "")
                )
            elif q_ans:
                explanation = q_ans + ("\n\nDiagnostics found:\n" + "\n".join(diag_lines) if diag_lines else "")
                if q_code:
                    generated_code_block = q_code
                    if not target_file_content.strip() and not patched_content:
                        patched_content = q_code
                        summary = f"Synthesized RTL into {safe_target}"
                summary = summary or "Answered RTL / engineering question"
            elif diagnostics:
                target_base = os.path.basename(safe_target.replace("\\", "/"))
                target_diags = [d for d in diagnostics if os.path.basename(str(d.get("file") or "").replace("\\", "/")) in ("", target_base)]
                other_err = next(
                    (
                        d
                        for d in diagnostics
                        if d.get("severity") == "error"
                        and d.get("file")
                        and os.path.basename(str(d["file"]).replace("\\", "/")) != target_base
                    ),
                    None,
                )
                if not target_diags and other_err:
                    other_name = os.path.basename(str(other_err["file"]).replace("\\", "/"))
                    explanation = (
                        f"No issues found in '{safe_target}' itself — the active compiler error is in "
                        f"'{other_name}' (line {other_err.get('line') or '?'}).\n"
                        f"Click **Switch & Auto-Fix {other_name}** above to open that file and repair it directly.\n\n"
                        "Diagnostics found:\n" + "\n".join(diag_lines)
                    )
                    summary = f"Error resides in {other_name}"
                else:
                    explanation = (
                        f"Inspected '{safe_target}' ({len(target_file_content.splitlines())} lines). "
                        "Here are the relevant diagnostics and recommendations:\n"
                        + "\n".join(diag_lines)
                    )
            else:
                metrics = compute_rtl_metrics(target_file_content)
                explanation = (
                    f"Inspected '{safe_target}' ({metrics['summary']}, {metrics['codeLines']} active lines). "
                    "Live Icarus Verilog check & RTL lint passed cleanly with zero errors! "
                    "Try **Explain Line-by-Line**, **Optimize & Metrics**, **Generate Testbench**, **Analyze Waveform**, or ask any Verilog/synthesis question."
                )
                summary = "No automated edits needed."

        if fallback_note:
            explanation = f"{fallback_note}\n\n{explanation}"

    diff_text = ""
    if patched_content is not None and patched_content != target_file_content:
        diff_lines = list(
            difflib.unified_diff(
                target_file_content.splitlines(keepends=True),
                patched_content.splitlines(keepends=True),
                fromfile=f"a/{safe_target}",
                tofile=f"b/{safe_target}",
            )
        )
        diff_text = "".join(diff_lines)

    return {
        "targetFile": safe_target,
        "editScope": "single-active-code-file-only",
        "providerUsed": provider_used,
        "explanation": explanation,
        "summary": summary,
        "hasPatch": bool(diff_text),
        "patchedContent": patched_content if diff_text else None,
        "unifiedDiff": diff_text,
        "generatedCodeBlock": generated_code_block,
        "diagnostics": diagnostics,
    }


_TUTOR_TOPICS = [
    (
        ("wire", "reg", "logic", "l-value", "assign"),
        "wire vs reg vs logic",
        (
            "In Verilog-2005:\n"
            "• `wire` represents a physical net driven continuously (`assign y = a & b;`) or wired to a submodule output.\n"
            "• `reg` represents any variable assigned inside a procedural block (`always` or `initial`). It does NOT necessarily synthesize into a flip-flop—`always @(*)` builds pure combinational gates even though LHS targets must be `reg`.\n"
            "• SystemVerilog (`-g2012`) introduces `logic`, which works cleanly for BOTH single-driver continuous assigns and procedural blocks."
        ),
        "wire w;\nassign w = a & b;        // continuous\n\nreg comb_out, seq_q;\nalways @(*) comb_out = a ^ b;          // combinational reg\nalways @(posedge clk) seq_q <= comb_out; // sequential FF",
    ),
    (
        ("blocking", "non-blocking", "nonblocking", "race condition"),
        "Blocking (=) vs Non-Blocking (<=)",
        (
            "• Blocking (`=`) evaluates and updates immediately in program order. Use `=` ONLY in combinational blocks (`always @(*)` / `always_comb`) and testbench stimulus.\n"
            "• Non-blocking (`<=`) evaluates all right-hand sides on the rising clock edge first, then schedules left-hand updates simultaneously at the end of the delta cycle. Use `<=` strictly in clocked blocks (`always @(posedge clk)` / `always_ff`) so pipelines and shift registers never race."
        ),
        "// Correct 2-stage shift register:\nalways @(posedge clk) begin\n    s1 <= din;\n    s2 <= s1; // reads s1 from BEFORE this clock edge\nend",
    ),
    (
        ("latch", "inferred", "sensitivity", "default branch"),
        "Preventing Unintended Latches",
        (
            "An unintended level-sensitive latch is inferred inside `always @(*)` whenever a combinational variable is assigned on one branch of `if`/`case` and left unassigned on another branch—hardware must 'remember' the previous value.\n"
            "Fix cleanly by setting safe defaults at the very top of `always @(*)`, writing full `if/else`, and adding `default:` to every `case` statement."
        ),
        "always @(*) begin\n    y = 4'b0000; // default prevents latch\n    if (en) y[sel] = 1'b1;\nend",
    ),
    (
        ("4-state", "tri-state", "high-impedance", "high impedance", "unknown", "case equality"),
        "4-State Logic (0, 1, X, Z) & === vs ==",
        (
            "• `0` / `1`: driven LOW and HIGH levels.\n"
            "• `X`: unknown (uninitialized register before reset or bus driver contention).\n"
            "• `Z`: high-impedance (tri-stated / disconnected bus).\n"
            "In testbenches, use case-equality `===` (`1'b0 === dut_y`) so an unexpected `X` fails instead of silently skipping `if` branches."
        ),
        "if (count !== 4'd0) $display(\"FAIL: expected reset zero, got %b\", count);",
    ),
    (
        ("moore", "mealy", "fsm", "state machine", "encoding", "one-hot", "state"),
        "Moore vs Mealy FSM Architecture",
        (
            "• **Moore FSM**: Outputs depend strictly on `state` (`output = f(state)`), changing cleanly right after `posedge clk` without combinational input glitches.\n"
            "• **Mealy FSM**: Outputs depend on BOTH `state` and live inputs (`output = f(state, in)`), reacting 1 cycle faster (e.g. needing 3 states vs 4 for a `101` detector) at the cost of a combinational path from inputs to outputs."
        ),
        "// Safe 3-always Moore skeleton:\nalways @(posedge clk) if (!rst_n) st <= IDLE; else st <= next_st;\nalways @(*) begin next_st = st; case (st) ... endcase end\nalways @(*) out = (st == DONE);",
    ),
    (
        ("fifo", "pointer", "wrap", "full", "empty", "bram", "memory", "ram"),
        "FIFO Full/Empty Distinction & Synchronous Memory",
        (
            "In an N-deep ring buffer, `wr_ptr == rd_ptr` happens BOTH when empty and when full!\n"
            "Two clean solutions:\n"
            "1) **Occupancy counter** (`count`): increment when `wr_en && !full && !(rd_en && !empty)`, decrement on read-only, hold on simultaneous read+write.\n"
            "2) **Extra MSB wrap bit**: make pointers `(ADDR_W+1)` bits wide. Empty: `wr_ptr == rd_ptr`. Full: `wr_ptr[MSB] != rd_ptr[MSB]` and lower address bits match!"
        ),
        "wire do_wr = wr_en && !full;\nwire do_rd = rd_en && !empty;\nassign full  = (count == DEPTH);\nassign empty = (count == 0);",
    ),
    (
        ("reset", "synchronous", "asynchronous", "clock", "enable", "timing", "setup", "hold", "fmax", "metastability", "cdc", "synchronizer"),
        "Clocking, Sync vs Async Reset, CDC & Timing",
        (
            "• **Synchronous reset** (`always @(posedge clk) if (!rst_n)`) samples reset only at clock edges and helps keep timing uniform.\n"
            "• **Asynchronous reset** (`always @(posedge clk or negedge rst_n)`) clears registers even without a clock, though de-assertion must meet reset-recovery timing.\n"
            "• **Clock Period Constraint**: `T_clk >= T_clk_to_q + T_comb_max + T_setup`.\n"
            "• **Metastability & CDC**: Single-bit asynchronous signals crossing clock domains must pass through a 2-flip-flop synchronizer chain (`q1 <= async_in; q2 <= q1;`)."
        ),
        "always @(posedge clk) begin\n    if (!rst_n)  q <= 8'd0;\n    else if (en) q <= d; // clean clock enable (never AND clk directly!)\nend",
    ),
    (
        ("dumpfile", "dumpvars", "vcd", "timescale", "finish", "waveform", "testbench", "scoreboard"),
        "Testbenches, Race-Free Sampling & VCD Waveforms",
        (
            "1) Drive inputs away from active clock edges (e.g. `@(negedge clk)` or `#1` after `posedge`) so DUT flip-flops sample cleanly.\n"
            "2) Call `$dumpfile(\"dump.vcd\");` and `$dumpvars(0, <your_tb_module_name>);` inside `initial begin` so every module signal dumps.\n"
            "3) Always end free-running clocks (`always #5 clk = ~clk;`) with `$finish;`."
        ),
        "initial begin\n    $dumpfile(\"dump.vcd\");\n    $dumpvars(0, tb_top); // must match your module name!\n    #100 $finish;\nend",
    ),
    (
        ("invented verilog", "history of verilog", "who created verilog", "gateway design", "ieee 1364"),
        "Origin & Standards of Verilog",
        (
            "Verilog was created in **1984** at **Gateway Design Automation** by **Phil Moorby** and **Prabhu Goel** (originally as a proprietary simulation language paired with the Verilog-XL simulator). "
            "Cadence acquired Gateway in 1990 and released Verilog to the public domain via OVI, leading to **IEEE 1364-1995**, **IEEE 1364-2001/2005** (supported cleanly by `-g2005`), and later unification into **SystemVerilog (IEEE 1800, `-g2012`)**."
        ),
        "",
    ),
    (
        ("always_comb", "always_ff", "enum", "systemverilog", "2012"),
        "SystemVerilog (-g2012) Enhancements",
        (
            "SystemVerilog strengthens intent checking:\n"
            "• `logic` removes the `wire` vs `reg` boilerplate for single drivers.\n"
            "• `always_comb` infers full sensitivity lists automatically AND executes at t=0.\n"
            "• `always_ff @(posedge clk)` marks sequential flip-flops clearly.\n"
            "• `typedef enum logic [1:0] {IDLE, ACTIVE, DONE} state_t;` enables clean type-safe FSM states."
        ),
        "typedef enum logic [1:0] {IDLE=2'd0, RUN=2'd1} state_t;\nstate_t st;\nalways_ff @(posedge clk) if (!rst_n) st <= IDLE; else st <= RUN;",
    ),
    (
        ("bitwise", "logical operator", "reduction", "concatenation", "replication", "ternary"),
        "Verilog Operators: Bitwise vs Logical vs Reduction & Concatenation",
        (
            "• **Bitwise** (`&`, `|`, `^`, `~`): operates bit-by-bit preserving vector width (`4'b1010 & 4'b1100 == 4'b1000`).\n"
            "• **Logical** (`&&`, `||`, `!`): reduces operands to truthiness and returns a single **1-bit** `0`/`1` (`4'b1010 && 4'b0101 == 1'b1`).\n"
            "• **Reduction** (`&a`, `|a`, `^a`): unary folding across all bits of one vector (e.g. `^byte` computes even parity!).\n"
            "• **Concatenation / Replication**: `{a, b}` joins buses MSB-to-LSB; `{4{1'b1}}` creates `4'b1111` (sign-extension: `{{4{din[3]}}, din}`)."
        ),
        "wire parity   = ^data_in;           // unary reduction XOR\nwire all_high = &mask[7:0];         // unary reduction AND\nwire [7:0] sign_ext = {{4{x[3]}}, x}; // replicate MSB 4 times",
    ),
    (
        ("axi", "valid ready", "handshake", "backpressure", "skid buffer"),
        "Valid-Ready Handshake & Backpressure (AXI4-Stream Style)",
        (
            "A **Valid-Ready handshake** transfers data cleanly on `posedge clk` ONLY when `valid && ready`:\n"
            "1) Source drives `data` cleanly before asserting `valid`.\n"
            "2) Once asserted, a producer MUST hold `valid` and `data` constant until the consumer raises `ready`.\n"
            "3) Avoid combinational loops between `valid` and `ready` across master/slave interfaces—insert a 1-entry **skid buffer** when registering `ready` paths."
        ),
        "wire transfer = valid && ready;\nalways @(posedge clk) begin\n    if (!rst_n) data_reg <= 8'd0;\n    else if (transfer) data_reg <= in_data;\nend",
    ),
    (
        ("fpga", "lut", "bram", "dsp", "asic", "synthesis"),
        "FPGA Architecture (LUTs, FFs, BRAM, DSP) vs ASIC Gates",
        (
            "• **LUT (Look-Up Table)**: A small SRAM truth table (typically 4-to-6 inputs on modern FPGAs) implementing arbitrary combinational Boolean logic.\n"
            "• **Flip-Flop (FF)**: Edge-triggered 1-bit register paired after each LUT inside a CLB/ALM slice.\n"
            "• **BRAM / Block RAM**: Dedicated dual-port synchronous SRAM blocks (e.g. 18Kb/36Kb). Synchronous reads inside `always @(posedge clk)` infer BRAM; async reads force LUTRAM/registers.\n"
            "• **DSP Slice**: Hardwired multiply-accumulate (MAC) silicon blocks saving hundreds of LUTs for multipliers/FIR filters."
        ),
        "// Infers FPGA Block RAM (registered read output):\nreg [7:0] mem [0:255];\nalways @(posedge clk) rdata <= mem[raddr];",
    ),
    (
        ("pipeline", "hazard", "forwarding", "throughput", "latency", "critical path"),
        "Pipelining, Throughput vs Latency & Critical Path",
        (
            "• **Pipelining** inserts flip-flops between combinational logic stages, cutting the critical path delay so `Fmax` increases dramatically.\n"
            "• **Throughput** rises toward 1 result/clock cycle, while **latency** increases by pipeline depth `N` cycles.\n"
            "• **Hazards (CPU / datapath)**:\n"
            "  - *Data (RAW)*: Read-after-Write; solved via bypass/forwarding paths or stall bubbles.\n"
            "  - *Control*: Branch prediction / flush on mispredict."
        ),
        "// 2-stage pipelined multiply-add breaks critical path:\nalways @(posedge clk) begin\n    prod_s1 <= a * b;\n    acc_s2  <= prod_s1 + c_d1;\nend",
    ),
    (
        ("adder", "half adder", "full adder", "carry lookahead", "ripple carry", "signed"),
        "Digital Arithmetic: Ripple-Carry vs Carry-Lookahead & Signed Math",
        (
            "• **Half Adder**: `sum = a ^ b`, `carry = a & b` (no carry-in).\n"
            "• **Full Adder**: `sum = a ^ b ^ cin`, `cout = (a & b) | (cin & (a ^ b))`.\n"
            "• **Carry-Lookahead (CLA)**: Computes generate (`G = A & B`) and propagate (`P = A ^ B`) groups in O(log N) tree delay instead of O(N) ripple delay.\n"
            "• **Verilog Arithmetic Tip**: Unsigned math is default! Declare `input signed [7:0]` or use `$signed(...)` when comparing negative two's-complement values."
        ),
        "wire signed [8:0] sum = $signed(a) + $signed(b);",
    ),
    (
        ("mux", "multiplexer", "decoder", "encoder", "priority encoder"),
        "Multiplexers, Decoders & Priority Encoders",
        (
            "• **Multiplexer (`MUX`)**: Routes 1 of N inputs to 1 output via `sel` (`2^k` data inputs per `k` select bits).\n"
            "• **Decoder**: One-hot active output matching an `N`-bit binary input (`y = en ? (4'b0001 << a) : 4'b0000`).\n"
            "• **Priority Encoder**: Outputs index of the highest-priority asserted input bit plus `valid` (often written using `casex` or `if/else if` chains ordered MSB-first)."
        ),
        "always @(*) begin\n    valid = |req; a = 2'd0;\n    if      (req[3]) a = 2'd3;\n    else if (req[2]) a = 2'd2;\n    else if (req[1]) a = 2'd1;\nend",
    ),
    (
        ("shift register", "lfsr", "piso", "sipo", "siso"),
        "Shift Registers (SISO, SIPO, PISO) & LFSRs",
        (
            "Shift registers shift bits across chained flip-flops per `posedge clk` using concatenation `{q[N-2:0], din}`:\n"
            "• **SIPO**: Serial input, parallel multi-bit output (e.g. SPI/UART receivers).\n"
            "• **PISO**: Parallel load (`load ? d_in : {sr[N-2:0], 1'b0}`) shifting out MSB/LSB bit-by-bit.\n"
            "• **LFSR**: Shift register with XOR feedback taps generating maximal `2^N - 1` pseudo-random sequences."
        ),
        "always @(posedge clk) begin\n    if (!rst_n) q <= 4'b0001;\n    else        q <= {q[2:0], q[3] ^ q[2]}; // 4-bit LFSR\nend",
    ),
    (
        ("uart", "spi", "i2c", "serial protocol", "baud"),
        "Hardware Serial Protocols (UART, SPI, I2C)",
        (
            "• **UART** (Async 2-wire TX/RX): Start bit (`0`), 8 data bits LSB-first, stop bit (`1`), timed by a baud-rate tick counter + 16x oversampling.\n"
            "• **SPI** (Sync 4-wire SCLK/MOSI/MISO/CS_N): Full-duplex shift register clocked by master `SCLK`, configured by `CPOL`/`CPHA`.\n"
            "• **I2C** (Open-drain SDA/SCL): Multi-device addressed bus using pull-up resistors (`1'bz` released, `1'b0` driven low)."
        ),
        "// I2C open-drain driver:\nassign sda = sda_drive_low ? 1'b0 : 1'bz;",
    ),
    (
        ("generate", "genvar", "parameter", "localparam", "clog2"),
        "Parameters, `localparam`, `generate` & `$clog2`",
        (
            "• `parameter` can be overridden at instantiation (`dut #(.WIDTH(16)) u0(...)`), while `localparam` locks internal constants derived from parameters (like `localparam AW = $clog2(DEPTH);`).\n"
            "• `generate` + `genvar` stamps out N parallel instances or combinational lanes cleanly at elaboration time—never at runtime!"
        ),
        "genvar i;\ngenerate\n    for (i = 0; i < N; i = i + 1) begin : g_lane\n        assign out[i] = ~in[i];\n    end\nendgenerate",
    ),
    (
        ("karnaugh", "k-map", "kmap", "minimization", "boolean algebra", "sop", "pos"),
        "Boolean Simplification & Karnaugh Maps (K-Maps)",
        (
            "• K-Maps group adjacent Gray-coded minterms (`00, 01, 11, 10`) in powers of 2 (`1, 2, 4, 8`) to eliminate literal variables that flip across the group.\n"
            "• **Don't-Cares (`X`)** inside K-Maps/truth tables can be absorbed into either `0` or `1` groups to produce fewer, smaller logic gates."
        ),
        "// Example: (A & B) | (A & ~B) simplifies cleanly to: assign y = a;",
    ),
]


def _kw_match(kw: str, q_lower: str) -> bool:
    return bool(re.search(rf"(?<![a-zA-Z0-9_]){re.escape(kw)}(?![a-zA-Z0-9_])", q_lower))


def _auto_detect_local_ollama() -> Optional[str]:
    """Quickly detect if a local Ollama server has a loaded chat/coder model."""
    if os.environ.get("VERILOGTUTOR_DISABLE_AUTO_OLLAMA") == "1":
        return None
    try:
        req = urllib.request.Request("http://127.0.0.1:11434/api/tags")
        with urllib.request.urlopen(req, timeout=0.35) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        models = [m.get("name") for m in data.get("models", []) if m.get("name")]
        if not models:
            return None
        for pref in ("qwen2.5-coder", "deepseek-coder", "codellama", "llama3", "qwen", "mistral"):
            for m in models:
                if pref in m.lower():
                    return m
        return models[0]
    except Exception:
        return None


def _eval_bool_expr(expr: str, env: Dict[str, int]) -> int:
    """Safe recursive-descent Boolean expression evaluator supporting ~, !, &, &&, |, ||, ^, ()."""
    tokens = re.findall(r"&&|\|\||[~!&|^()01]|[a-zA-Z]", expr.replace(" ", ""))
    pos = [0]

    def peek() -> Optional[str]:
        return tokens[pos[0]] if pos[0] < len(tokens) else None

    def consume() -> str:
        tok = tokens[pos[0]]
        pos[0] += 1
        return tok

    def parse_or() -> int:
        v = parse_xor()
        while peek() in ("|", "||"):
            consume()
            r = parse_xor()
            v = 1 if (v or r) else 0
        return v

    def parse_xor() -> int:
        v = parse_and()
        while peek() == "^":
            consume()
            r = parse_and()
            v = v ^ r
        return v

    def parse_and() -> int:
        v = parse_unary()
        while peek() in ("&", "&&"):
            consume()
            r = parse_unary()
            v = 1 if (v and r) else 0
        return v

    def parse_unary() -> int:
        if peek() in ("~", "!"):
            consume()
            return 1 - parse_unary()
        if peek() == "(":
            consume()
            v = parse_or()
            if peek() != ")":
                raise ValueError("Mismatched parentheses")
            consume()
            return v
        tok = consume()
        if tok in ("0", "1"):
            return int(tok)
        if tok in env:
            return env[tok]
        raise ValueError(f"Unknown token: {tok}")

    val = parse_or()
    if pos[0] != len(tokens):
        raise ValueError("Unexpected trailing tokens")
    return val


def _try_math_or_base_conversion(q_lower: str) -> Optional[str]:
    """Answer binary/hex/decimal/two's-complement conversions, Fmax timing, log2 widths, & truth tables."""
    # 1. Hex to Decimal & Binary
    hex_m = re.search(r"\b0x([0-9a-f]+)\b", q_lower)
    if hex_m and any(k in q_lower for k in ("binary", "dec", "decimal", "convert", "what is", "to bin", "hex")):
        val = int(hex_m.group(1), 16)
        bits = max(4, len(hex_m.group(1)) * 4)
        return f"`0x{hex_m.group(1).upper()}` equals decimal **{val}** (`{bits}'d{val}`) and binary **`{bits}'b{format(val, f'0{bits}b')}`**."

    # 2. Binary to Decimal & Hex
    bin_m = re.search(r"(?:\d+'b|\b)([01]{2,16})\b", q_lower)
    if bin_m and any(k in q_lower for k in ("hex", "dec", "decimal", "convert", "value", "what is")):
        bstr = bin_m.group(1)
        val = int(bstr, 2)
        return f"Binary `{bstr}` equals decimal **{val}** and hexadecimal **`0x{format(val, 'X')}`**."

    # 3. Decimal -> Binary & Hex (e.g. "convert 42 to binary", "decimal 255 to hex")
    dec_conv = re.search(r"(?:convert|decimal)?\s*\b(-?\d{1,6})\b\s*(?:to|in)\s*(?:(hex|hexadecimal|binary|bin|twos|two's))", q_lower)
    if dec_conv:
        n = int(dec_conv.group(1))
        if n < 0 or "two" in dec_conv.group(2):
            w_m = re.search(r"\b(\d+)\s*-?\s*bit", q_lower)
            w = max(4, min(16, int(w_m.group(1)) if w_m else 8))
            masked = n & ((1 << w) - 1)
            return f"`{n}` in **{w}-bit two's complement** is `{w}'b{format(masked, f'0{w}b')}` (`0x{format(masked, 'X')}`)."
        bits = max(4, n.bit_length())
        return f"Decimal **{n}** equals binary **`{bits}'b{format(n, f'0{bits}b')}`** and hexadecimal **`0x{format(n, 'X')}`**."

    # 4. Bit-width / clog2 sizing ("how many bits for 256 states", "log2 128")
    bw_m = re.search(r"(?:bits?\s+(?:for|needed for|to address|to represent)|clog2\s*\(?)\s*(\d+)", q_lower)
    if bw_m:
        cnt = max(1, int(bw_m.group(1)))
        bits = 1 if cnt <= 1 else math.ceil(math.log2(cnt))
        return f"To encode **{cnt}** distinct values/states (`0 .. {cnt - 1}`), you need **`$clog2({cnt}) = {bits}` bit(s)** (`[{bits - 1}:0]`)."

    # 5. Clock Period / Fmax calculator ("tcq=1 tcomb=4 tsetup=0.5" or "100 mhz period")
    mhz_m = re.search(r"\b(\d+(?:\.\d+)?)\s*mhz\b", q_lower)
    if mhz_m and any(k in q_lower for k in ("period", "ns", "clock", "ps")):
        mhz = float(mhz_m.group(1))
        if mhz > 0:
            period_ns = 1000.0 / mhz
            return f"A **{mhz:g} MHz** clock has a period of **`{period_ns:.3f} ns`** (`{period_ns * 1000:.1f} ps`). With `always #({period_ns/2:.3f}) clk = ~clk;` half-period is `{period_ns/2:.3f} ns`."

    tcq_m = re.search(r"tcq\s*=?\s*(\d+(?:\.\d+)?)", q_lower)
    tcomb_m = re.search(r"t(?:comb|logic|pd)\s*=?\s*(\d+(?:\.\d+)?)", q_lower)
    tsu_m = re.search(r"t(?:su|setup)\s*=?\s*(\d+(?:\.\d+)?)", q_lower)
    if tcq_m and tcomb_m:
        tcq = float(tcq_m.group(1))
        tcomb = float(tcomb_m.group(1))
        tsu = float(tsu_m.group(1)) if tsu_m else 0.0
        tmin = tcq + tcomb + tsu
        if tmin > 0:
            fmax = 1000.0 / tmin
            return (
                f"**Static Timing Calculation**: `T_min = T_cq ({tcq}) + T_comb ({tcomb}) + T_setup ({tsu}) = {tmin:.3f} ns`\n"
                f"Maximum Clock Frequency: **`F_max = {fmax:.2f} MHz`**."
            )

    # 6. Truth table generator ("truth table for a & ~b | c")
    tt_m = re.search(r"truth\s+table\s+(?:for|of)\s+([a-z01~!&|^()\s]+)$", q_lower)
    if tt_m:
        expr = tt_m.group(1).strip()
        vars_found = sorted(set(re.findall(r"[a-z]", expr)))
        if 1 <= len(vars_found) <= 3:
            try:
                rows = []
                header = " | ".join(v.upper() for v in vars_found) + " | Y"
                rows.append(header)
                rows.append("-" * len(header))
                for i in range(1 << len(vars_found)):
                    env = {v: (i >> (len(vars_found) - 1 - idx)) & 1 for idx, v in enumerate(vars_found)}
                    y = _eval_bool_expr(expr, env)
                    rows.append(" | ".join(str(env[v]) for v in vars_found) + f" | {y}")
                return f"**Truth Table for `{expr}`**:\n```text\n" + "\n".join(rows) + "\n```"
            except Exception:
                pass

    return None


def _lookup_wikipedia_summary(question: str) -> Optional[tuple[str, str, str]]:
    """Query Wikipedia public opensearch + REST summary for non-HDL factual questions."""
    stopwords = {
        "who", "what", "when", "where", "why", "how", "whom", "whose", "which",
        "is", "are", "was", "were", "do", "does", "did", "can", "could",
        "the", "a", "an", "of", "in", "on", "to", "for", "tell", "me", "about",
        "explain", "define", "please", "sir", "my", "i", "we", "you", "your",
    }
    raw_tokens = re.findall(r"[a-zA-Z0-9']+", question.lower())
    filtered = [t for t in raw_tokens if t not in stopwords]
    term = " ".join(filtered).strip() or question.strip()
    if not term:
        return None

    headers = {"User-Agent": "VIDORA/1.0 (https://localhost)"}
    try:
        # 1. OpenSearch handles names cleanly ("modi" -> "Narendra Modi")
        os_url = (
            "https://en.wikipedia.org/w/api.php?action=opensearch&limit=3&namespace=0&format=json&search="
            + urllib.parse.quote(term)
        )
        req = urllib.request.Request(os_url, headers=headers)
        with urllib.request.urlopen(req, timeout=4.0) as resp:
            titles = json.loads(resp.read().decode("utf-8"))[1]

        # 2. Fallback to full-text mediawiki search if prefix search returned empty
        if not titles:
            sr_url = (
                "https://en.wikipedia.org/w/api.php?action=query&list=search&srlimit=2&format=json&srsearch="
                + urllib.parse.quote(term)
            )
            req2 = urllib.request.Request(sr_url, headers=headers)
            with urllib.request.urlopen(req2, timeout=4.0) as resp2:
                hits = json.loads(resp2.read().decode("utf-8")).get("query", {}).get("search", [])
            titles = [h["title"] for h in hits if h.get("title")]

        for title in titles[:2]:
            sum_url = "https://en.wikipedia.org/api/rest_v1/page/summary/" + urllib.parse.quote(title.replace(" ", "_"))
            sreq = urllib.request.Request(sum_url, headers=headers)
            with urllib.request.urlopen(sreq, timeout=4.0) as sresp:
                data = json.loads(sresp.read().decode("utf-8"))
            if data.get("type") == "disambiguation":
                continue
            extract = (data.get("extract") or "").strip()
            if extract:
                page_url = data.get("content_urls", {}).get("desktop", {}).get("page", "")
                return data.get("title", title), extract, page_url
    except Exception:
        return None
    return None


def answer_lesson_doubt(
    lesson_title: str,
    lesson_slug: str,
    lesson_summary: str,
    lesson_content: dict,
    question: str,
    history: Optional[List[Dict[str, str]]] = None,
    all_lessons: Optional[List[dict]] = None,
    lab_code: str = "",
    lab_challenge_title: str = "",
    lab_compile_error: str = "",
    lab_sim_output: str = "",
    lab_failed_cases: Optional[List[str]] = None,
    provider_override: Optional[str] = None,
    model_override: Optional[str] = None,
    base_url_override: Optional[str] = None,
    api_key_override: Optional[str] = None,
    custom_knowledge: Optional[List[Dict[str, str]]] = None,
) -> dict:
    """Answer conceptual doubts, review lab code, or resolve factual queries intelligently.
    Learning Hub restricts AI engines to Offline AI, Gemini, DeepSeek, and ChatGPT (OpenAI).
    """
    settings = get_settings()
    raw_prov = (provider_override or settings.ai_debug_provider or "builtin").lower().strip()
    if raw_prov == "chatgpt":
        raw_prov = "openai"
    # Learning Hub allows ONLY Gemini, DeepSeek, ChatGPT (OpenAI), and Offline AI
    provider = raw_prov if raw_prov in ("gemini", "deepseek", "openai") else "builtin"
    model = model_override or settings.ai_model
    base_url = base_url_override or settings.ai_base_url
    api_key = api_key_override or _resolve_env_api_key(settings, provider)

    # Multi-turn continuity for short follow-ups in offline mode (uses previous turn topic cleanly)
    effective_question = question
    q_clean = question.strip().lower()
    is_followup_ref = len(q_clean.split()) <= 6 and any(
        _kw_match(p, q_clean)
        for p in ("why", "more", "example", "code", "simpler", "clarify", "what about", "explain that", "elaborate", "systemverilog", "how")
    )
    prior_ctx = ""
    if is_followup_ref and history:
        prev_assistant = next((m["content"] for m in reversed(history) if m.get("role") == "assistant" and m.get("content")), "")
        if prev_assistant:
            prior_ctx = prev_assistant[:260]

    # Live Icarus compile feedback on active LeetCode Lab code when compile_error wasn't sent yet
    effective_lab_compile_err = lab_compile_error
    if lab_code.strip() and not effective_lab_compile_err.strip() and (provider in ("", "none", "builtin", "auto") or not api_key_override):
        live_lab_err = _run_live_compile_check([{"path": "submission.v", "content": lab_code}])
        if live_lab_err:
            effective_lab_compile_err = live_lab_err

    explanation_parts = lesson_content.get("explanation") or []
    syntax_notes = lesson_content.get("syntax_notes") or []
    deep_dives = lesson_content.get("deep_dive_sections") or []
    pitfalls = lesson_content.get("common_pitfalls") or []
    code_example = lesson_content.get("code_example") or ""
    expected_behavior = lesson_content.get("expected_behavior") or ""
    exercise = lesson_content.get("exercise") or {}
    suggested = lesson_content.get("suggested_questions") or []

    provider_used = "builtin-rtl-tutor"
    fallback_note = ""

    if provider not in ("", "none", "builtin", "auto"):
        try:
            system_prompt = (
                "You are VIDORA AI Tutor, a senior VLSI RTL architect & mentor.\n"
                "Answer ANY student question clearly, concisely, and accurately—whether about this lesson, debugging their LeetCode RTL lab code, digital design interviews, algorithms, or general factual knowledge.\n"
                "For RTL questions, stay strictly accurate to IEEE Verilog-2005 / SystemVerilog (-g2012).\n"
                'Respond strictly as JSON: {"answer": "clear direct helpful answer", '
                '"codeSnippet": "optional helpful Verilog snippet or empty string", '
                '"proposedLabCode": "optional updated complete code for active LeetCode lab if debugging a bug, else empty string", '
                '"followUpQuestions": ["short follow-up question 1", "short follow-up question 2"]}'
            )
            hist_text = "\n".join(f"{m['role'].upper()}: {m['content']}" for m in (history or [])[-6:])
            lab_block = (
                f"\nACTIVE LEETCODE LAB ({lab_challenge_title}):\n```verilog\n{lab_code}\n```\n"
                f"LAB COMPILE/SIM ERROR: {effective_lab_compile_err or '(none)'}\n"
                f"LAB FAILED CASES: {', '.join(lab_failed_cases or []) or '(none)'}\n"
                if lab_code.strip()
                else ""
            )
            trained_block = _format_custom_training_prompt(custom_knowledge)
            user_msg = (
                f"LESSON: {lesson_title} ({lesson_slug})\nSUMMARY: {lesson_summary}\n"
                f"CORE CONCEPTS:\n" + "\n".join(explanation_parts) + "\n\n"
                f"CODE EXAMPLE:\n```verilog\n{code_example}\n```\n"
                f"EXPECTED BEHAVIOR: {expected_behavior}\n"
                f"{lab_block}\n"
                + (f"{trained_block}\n\n" if trained_block else "")
                + (f"RECENT CHAT:\n{hist_text}\n\n" if hist_text else "")
                + f"STUDENT QUESTION: {question}"
            )
            llm_out = _call_json_llm(provider, model, base_url, api_key, system_prompt, user_msg)
            ans = str(llm_out.get("answer") or llm_out.get("explanation") or "").strip()
            if ans:
                provider_used = f"{provider}:{model or _PROVIDER_PRESETS.get(provider, {}).get('defaultModel', 'default')}"
                follow_ups = llm_out.get("followUpQuestions") or suggested[:3]
                prop_lab = str(llm_out.get("proposedLabCode") or llm_out.get("patchedContent") or "")
                return {
                    "lessonSlug": lesson_slug,
                    "lessonTitle": lesson_title,
                    "providerUsed": provider_used,
                    "answer": ans,
                    "codeSnippet": str(llm_out.get("codeSnippet") or llm_out.get("generatedCodeBlock") or ""),
                    "proposedLabCode": prop_lab if (prop_lab.strip() and prop_lab != lab_code) else None,
                    "followUpQuestions": [str(q) for q in follow_ups[:3]],
                }
        except Exception as exc:
            if provider_override and provider_override not in ("", "none", "builtin", "auto"):
                fallback_note = f"(External AI provider '{provider}' unavailable: {_scrub_secrets(exc)}. Answering with built-in AI engine.)\n\n"

    q_lower = _normalize_hdl_typos(effective_question).strip()
    answer_chunks: List[str] = []
    snippet = ""
    proposed_lab_code: Optional[str] = None

    # 0. Greeting / meta help (never send greetings to Wikipedia)
    greet_msg = _handle_greeting_or_meta(effective_question, lesson_title)
    if greet_msg:
        return {
            "lessonSlug": lesson_slug,
            "lessonTitle": lesson_title,
            "providerUsed": "builtin-rtl-tutor",
            "answer": fallback_note + greet_msg,
            "codeSnippet": "",
            "proposedLabCode": None,
            "followUpQuestions": suggested[:3],
        }

    # 0b. User-Trained Custom Knowledge Base match
    trained_match = _match_custom_training(effective_question, custom_knowledge)
    if trained_match:
        return {
            "lessonSlug": lesson_slug,
            "lessonTitle": lesson_title,
            "providerUsed": "builtin-trained-ai",
            "answer": fallback_note + f"**Trained Rule — {trained_match['topic']}**\n{trained_match['answer']}",
            "codeSnippet": trained_match.get("codeSnippet", ""),
            "proposedLabCode": None,
            "followUpQuestions": suggested[:3],
        }

    # 1. Active LeetCode Lab code inspection / debugging (now uses live compiler diagnostics too!)
    lab_intent = any(_kw_match(k, q_lower) for k in ("my code", "lab", "submission", "debug", "fix", "error", "wrong", "why did"))
    if lab_intent and not lab_code.strip():
        answer_chunks.append(
            "Switch to the **LeetCode RTL Lab** tab in this lesson (or load starter code in the Lab Editor), write or run your module, and click **Debug My Lab Code** so I can inspect and patch your exact RTL."
        )
    elif lab_code.strip() and (lab_intent or effective_lab_compile_err.strip() or (lab_failed_cases and _kw_match("hint", q_lower))):
        diags = analyze_compile_and_rtl([{"path": "submission.v", "content": lab_code}], effective_lab_compile_err, "")
        patched_lab, changes = _apply_deterministic_rtl_fixes(
            "submission.v", lab_code, effective_lab_compile_err, "", question
        )
        if changes and patched_lab != lab_code:
            proposed_lab_code = patched_lab
            answer_chunks.append(
                f"**Lab Debug Fix (`{lab_challenge_title or 'Active Lab'}`)**:\n"
                + "\n".join(f"• {c}" for c in changes)
            )
            snippet = patched_lab.strip()
        elif diags or lab_failed_cases:
            answer_chunks.append(
                _generate_socratic_coach(
                    "submission.v",
                    lab_code,
                    diags,
                    {"title": lab_challenge_title, "failedCases": lab_failed_cases or []},
                    lab_sim_output,
                    effective_lab_compile_err,
                )
            )
        elif "explain" in q_lower or "review" in q_lower:
            answer_chunks.append(_explain_verilog_line_by_line("submission.v", lab_code))

    # 1b. Direct RTL generation / synthesis ask inside Learning Hub ("write a 4-bit counter")
    synth_ans = _synthesize_rtl_snippet(q_lower)
    if synth_ans and not lab_intent:
        stitle, scode = synth_ans
        answer_chunks.append(f"Here is a clean, synthesizable **{stitle}** in Verilog-2005:")
        if not snippet:
            snippet = scode

    # 1c. Challenge problem solver hint ("how to solve sequence detector")
    ch_hint = _match_challenge_hint(q_lower)
    if ch_hint and not answer_chunks:
        ctitle, ctip = ch_hint
        answer_chunks.append(f"**{ctitle}**\n{ctip}")

    # 2. Check dynamic number base / timing / bit-width / truth table calculations
    math_ans = _try_math_or_base_conversion(q_lower)
    if math_ans:
        answer_chunks.append(math_ans)

    # 3. Check 4-state X vs Z explicitly with word boundaries (avoid substring bugs like "example")
    if (
        re.search(r"(?<![a-zA-Z0-9_])(?:x|z|0|1)(?![a-zA-Z0-9_])", q_lower)
        and any(k in q_lower for k in ("difference", "between", "state", "mean", "logic", "compare", "vs"))
    ) or _kw_match("x and z", q_lower) or _kw_match("high impedance", q_lower):
        answer_chunks.append(
            "**4-State Digital Logic (`0`, `1`, `X`, `Z`)**:\n"
            "• `0` / `1`: Driven LOW and HIGH logic levels.\n"
            "• `X` (Unknown): Uninitialized flip-flop before reset OR conflicting multi-driver bus contention.\n"
            "• `Z` (High-Impedance): Disconnected / tri-stated driver floating electrically.\n"
            "In testbenches, use case-equality `===` / `!==` so unexpected `X` values fail checks cleanly."
        )

    # 4. Quiz hint request
    if any(_kw_match(k, q_lower) for k in ("quiz", "exercise", "practice check")) or (_kw_match("hint", q_lower) and not lab_code.strip()):
        prompt = exercise.get("prompt", "")
        opts = exercise.get("options") or []
        ans_idx = exercise.get("correct_index", 0)
        answer_chunks.append(
            f"For this module's Practice Check (\"{prompt}\"), focus on: {lesson_summary}\n"
            + (f"Hint: Think carefully about option involving `{opts[ans_idx][:55]}...`" if opts and 0 <= ans_idx < len(opts) else "")
        )

    # 5. Code walkthrough of lesson example
    if any(k in q_lower for k in ("walk me through", "code example", "line by line", "explain this module", "explain the example")):
        answer_chunks.append(_explain_verilog_line_by_line(f"{lesson_slug}.v", code_example))
        if not snippet:
            snippet = code_example.strip()

    # 6. Pitfalls & interview focus
    if any(_kw_match(k, q_lower) for k in ("pitfall", "pitfalls", "mistake", "mistakes", "interview", "gotcha", "gotchas")):
        if pitfalls:
            pf_text = "\n".join(
                f"• **Mistake**: {p['mistake']}\n  Impact: {p['consequence']}\n  Fix: `{p['fix']}`"
                for p in pitfalls
            )
            answer_chunks.append(f"**Common RTL Pitfalls for {lesson_title}**:\n{pf_text}")
        iv_notes = lesson_content.get("interview_notes") or []
        if iv_notes:
            answer_chunks.append("**VLSI Interview Notes**:\n" + "\n".join(f"• {n}" for n in iv_notes))

    # 7. Exact word-boundary match in expanded _TUTOR_TOPICS
    matched_topics = []
    search_target = f"{q_lower} {prior_ctx.lower()}" if (prior_ctx and is_followup_ref) else q_lower
    for keywords, title, body, ex_snip in _TUTOR_TOPICS:
        if any(_kw_match(kw, q_lower) for kw in keywords):
            matched_topics.append((title, body, ex_snip))
    if not matched_topics and prior_ctx and is_followup_ref:
        # Follow-up question without explicit noun: look up topic from prior assistant message
        for keywords, title, body, ex_snip in _TUTOR_TOPICS:
            if any(_kw_match(kw, prior_ctx.lower()) for kw in keywords):
                matched_topics.append((title, body, ex_snip))
                break
        if matched_topics and any(w in q_lower for w in ("code", "example", "show", "systemverilog")):
            title, body, ex_snip = matched_topics[0]
            answer_chunks.append(f"**Concrete Code Example — {title}**:")
            if ex_snip and not snippet:
                snippet = ex_snip
        elif matched_topics:
            title, body, ex_snip = matched_topics[0]
            answer_chunks.append(f"**Deepening on {title}**\n{body}\n\n*Applied to `{lesson_title}`*: {expected_behavior or lesson_summary}")
    elif matched_topics:
        for title, body, ex_snip in matched_topics[:2]:
            answer_chunks.append(f"**{title}**\n{body}")
            if not snippet and ex_snip:
                snippet = ex_snip

    # 7b. If user asks "simpler" or "summarize" or "tldr" on this lesson
    if not answer_chunks and any(k in q_lower for k in ("simple", "simpler", "eli5", "summary", "summarize", "tldr", "overview")):
        bullets = "\n".join(f"• {p}" for p in explanation_parts[:3])
        notes_b = "\n".join(f"  - {n}" for n in syntax_notes[:3])
        answer_chunks.append(
            f"**Simple Summary of `{lesson_title}`**:\n{lesson_summary}\n\n{bullets}"
            + (f"\n\n**Key Syntax Rules**:\n{notes_b}" if notes_b else "")
        )
        if not snippet and code_example:
            snippet = code_example.strip()

    # 8. Semantic keyword overlap across ALL 16 curriculum lessons (filtering common English stopwords cleanly)
    stop_q = {
        "the", "and", "for", "with", "from", "into", "onto", "that", "this", "these", "those",
        "who", "whom", "whose", "what", "why", "how", "when", "where", "which",
        "are", "was", "were", "have", "has", "had", "been", "being", "does", "did",
        "can", "could", "will", "would", "should", "may", "might", "must",
        "explain", "tell", "about", "define", "describe", "give", "show", "please",
        "module", "verilog", "between", "difference", "compare", "versus", "work", "works",
        "mean", "meaning", "name", "make", "makes", "used", "know", "you", "your",
    }
    q_words = {w for w in re.findall(r"[a-zA-Z0-9_]{3,}", q_lower) if w not in stop_q}
    if not answer_chunks and q_words:
        # Score deep-dives in current lesson first
        best_sec = None
        best_score = 0
        for sec in deep_dives:
            words = set(re.findall(r"[a-zA-Z0-9_]{3,}", (sec.get("title", "") + " " + sec.get("body", "")).lower())) - stop_q
            score = len(q_words & words)
            if score > best_score:
                best_score = score
                best_sec = sec
        if best_sec and best_score >= 2:
            answer_chunks.append(
                f"**{best_sec['title']}**\n{best_sec['body']}\nKey Takeaway: {best_sec.get('key_takeaway', '')}"
            )
        elif all_lessons:
            best_lesson = None
            best_lscore = 0
            best_title_hit = False
            for l_item in all_lessons:
                title_words = set(re.findall(r"[a-zA-Z0-9_]{3,}", (l_item.get("title", "")).lower())) - stop_q
                body_words = set(re.findall(r"[a-zA-Z0-9_]{3,}", (l_item.get("summary", "")).lower())) - stop_q
                title_hits = len(q_words & title_words)
                sc = title_hits * 2 + len(q_words & body_words)
                if sc > best_lscore:
                    best_lscore = sc
                    best_lesson = l_item
                    best_title_hit = title_hits > 0
            if best_lesson and (best_lscore >= 3 or best_title_hit):
                answer_chunks.append(
                    f"Related Module — **{best_lesson['orderIndex']}. {best_lesson['title']}**:\n"
                    f"{best_lesson['summary']}\n"
                    + "\n".join(f"• {p}" for p in (best_lesson.get("explanation") or [])[:2])
                )
                if not snippet:
                    snippet = (best_lesson.get("code_example") or "").strip()

    # 9. General / Non-Verilog Factual Knowledge Lookup (e.g. "who is modi?", "what is moore's law?")
    if not answer_chunks:
        wiki = _lookup_wikipedia_summary(question)
        if wiki:
            wiki_title, wiki_extract, wiki_url = wiki
            provider_used = "builtin-tutor + wikipedia"
            answer_chunks.append(
                f"**{wiki_title}**\n{wiki_extract}"
                + (f"\n\nSource: {wiki_url}" if wiki_url else "")
                + f"\n\n*(Asked from Module {lesson_title} — ask any Verilog, testbench, waveform, or LeetCode Lab doubt next!)*"
            )

    # 10. Clean fallback if truly nothing matched AND offline
    if not answer_chunks:
        answer_chunks.append(
            f"I couldn't find an exact match for \"{question}\" in the offline RTL knowledge base or web lookup.\n"
            "• For **Verilog / Lab Help**: ask about `wire` vs `reg`, blocking vs non-blocking `<=`, FSMs, FIFOs, `$dumpvars`, or click **Debug My Lab Code**.\n"
            "• For **Teachable Offline Memory**: click **Train AI** above to teach me your own Q&A rule or RTL snippet.\n"
            "• For **Cloud AI Reasoning**: select **Gemini**, **DeepSeek**, or **ChatGPT** in the Learning Hub AI selector."
        )

    return {
        "lessonSlug": lesson_slug,
        "lessonTitle": lesson_title,
        "providerUsed": provider_used,
        "answer": fallback_note + "\n\n".join(answer_chunks),
        "codeSnippet": snippet,
        "proposedLabCode": proposed_lab_code,
        "followUpQuestions": suggested[:3],
    }

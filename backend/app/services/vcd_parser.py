"""IEEE 1364 Value Change Dump (VCD) parser producing unified waveform structures."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Tuple


@dataclass
class VcdSignal:
    id_code: str
    name: str
    scope: str
    full_name: str
    width: int
    var_type: str
    msb: Optional[int] = None
    lsb: Optional[int] = None
    transitions: List[dict] = field(default_factory=list)


def _normalize_vector(raw: str, width: int) -> str:
    val = raw.strip().lower()
    if width <= 1:
        if val in ("0", "1", "x", "z"):
            return val
        return val[-1] if val else "x"
    # VCD left-extends MSB according to IEEE 1364 rules:
    # if MSB is 'x', 'z', or '0', extend with that; if '1', extend with '0'.
    if len(val) < width:
        pad_char = val[0] if val and val[0] in ("x", "z") else "0"
        val = pad_char * (width - len(val)) + val
    elif len(val) > width:
        val = val[-width:]
    return val


def parse_vcd(vcd_text: str, max_transitions_per_signal: int = 50000) -> dict:
    """Parse VCD text into the common VerilogTutor WaveformData schema."""
    timescale = "1ns"
    date = ""
    version = ""
    scope_stack: List[str] = []
    signals_by_id: Dict[str, List[VcdSignal]] = {}
    ordered_signals: List[VcdSignal] = []

    current_time = 0
    end_time = 0
    in_header = True
    truncated = False

    # Header tokens can span lines until $end; split cleanly on line-safe VCD commands
    lines = vcd_text.splitlines()
    idx = 0
    n_lines = len(lines)
    end_word_re = re.compile(r"(?:^|\s)\$end(?:\s|$)")

    def read_command_block(start_idx: int) -> Tuple[str, int]:
        buf = []
        i = start_idx
        while i < n_lines:
            line = lines[i]
            buf.append(line)
            if end_word_re.search(line):
                return " ".join(buf), i + 1
            i += 1
        return " ".join(buf), i

    def _register_var(var_type: str, width: int, id_code: str, ref_part: str) -> None:
        msb = None
        lsb = None
        range_match = re.search(r"\[(\d+):(\d+)\]$", ref_part)
        if range_match:
            msb = int(range_match.group(1))
            lsb = int(range_match.group(2))
            name = ref_part[: range_match.start()].strip()
        else:
            bit_match = re.search(r"\[(\d+)\]$", ref_part)
            if bit_match:
                msb = int(bit_match.group(1))
                lsb = msb
                name = ref_part  # keep e.g. bus[2] distinct from bus[1]
            else:
                name = ref_part
        scope = ".".join(scope_stack)
        full_name = f"{scope}.{name}" if scope else name
        existing = signals_by_id.setdefault(id_code, [])
        if any(s.full_name == full_name for s in existing):
            return
        sig = VcdSignal(
            id_code=id_code,
            name=name,
            scope=scope,
            full_name=full_name,
            width=width,
            var_type=var_type,
            msb=msb,
            lsb=lsb,
        )
        existing.append(sig)
        ordered_signals.append(sig)

    while idx < n_lines and in_header:
        line = lines[idx].strip()
        if not line:
            idx += 1
            continue

        if line.startswith("$timescale"):
            block, idx = read_command_block(idx)
            m = re.search(r"\$timescale\s+(.*?)\s+\$end", block)
            if m:
                timescale = re.sub(r"\s+", "", m.group(1))
        elif line.startswith("$date"):
            block, idx = read_command_block(idx)
            m = re.search(r"\$date\s+(.*?)\s+\$end", block)
            if m:
                date = m.group(1).strip()
        elif line.startswith("$version"):
            block, idx = read_command_block(idx)
            m = re.search(r"\$version\s+(.*?)\s+\$end", block)
            if m:
                version = m.group(1).strip()
        elif line.startswith("$scope") or line.startswith("$upscope") or line.startswith("$var"):
            block, idx = read_command_block(idx)
            # Support one or more header directives packed on the same block
            for sub in re.finditer(r"(\$(?:scope|upscope|var|enddefinitions)\b[\s\S]*?\$end)", block):
                stmt = sub.group(1).strip()
                if stmt.startswith("$scope"):
                    m = re.search(r"\$scope\s+\S+\s+(\S+)\s+\$end", stmt)
                    if m:
                        scope_stack.append(m.group(1))
                elif stmt.startswith("$upscope"):
                    if scope_stack:
                        scope_stack.pop()
                elif stmt.startswith("$var"):
                    m = re.search(r"\$var\s+(\S+)\s+(\d+)\s+(\S+)\s+(.+?)\s+\$end", stmt)
                    if m:
                        _register_var(m.group(1), max(1, int(m.group(2))), m.group(3), m.group(4).strip())
                elif stmt.startswith("$enddefinitions"):
                    in_header = False
                    break
        elif line.startswith("$enddefinitions"):
            _, idx = read_command_block(idx)
            in_header = False
        elif line.startswith("$comment"):
            _, idx = read_command_block(idx)
        else:
            idx += 1

    def _record_transition(sig: VcdSignal, val: str) -> None:
        nonlocal truncated
        if len(sig.transitions) >= max_transitions_per_signal:
            truncated = True
            return
        if sig.transitions and sig.transitions[-1]["time"] == current_time:
            sig.transitions[-1]["value"] = val
        elif not sig.transitions or sig.transitions[-1]["value"] != val:
            sig.transitions.append({"time": current_time, "value": val})

    # Value changes section
    while idx < n_lines:
        raw_line = lines[idx].strip()
        idx += 1
        if not raw_line:
            continue

        if raw_line.startswith("#"):
            try:
                current_time = int(raw_line[1:].strip())
                if current_time > end_time:
                    end_time = current_time
            except ValueError:
                pass
            continue

        if raw_line.startswith("$"):
            if raw_line.startswith("$comment") and not end_word_re.search(raw_line):
                while idx < n_lines and not end_word_re.search(lines[idx]):
                    idx += 1
                idx += 1
            continue

        first = raw_line[0]
        if first in ("0", "1", "x", "X", "z", "Z"):
            val = first.lower()
            id_code = raw_line[1:].strip()
            for sig in signals_by_id.get(id_code, ()):
                _record_transition(sig, val)
        elif first in ("b", "B"):
            parts = raw_line[1:].split()
            if len(parts) >= 2:
                raw_val, id_code = parts[0], parts[1]
                for sig in signals_by_id.get(id_code, ()):
                    _record_transition(sig, _normalize_vector(raw_val, sig.width))
        elif first in ("r", "R"):
            parts = raw_line[1:].split()
            if len(parts) >= 2:
                raw_val, id_code = parts[0], parts[1]
                for sig in signals_by_id.get(id_code, ()):
                    _record_transition(sig, raw_val)

    return {
        "timescale": timescale,
        "date": date,
        "version": version,
        "startTime": 0,
        "endTime": end_time,
        "truncated": truncated,
        "signals": [
            {
                "id": f"{s.full_name}__{s.id_code}__{i}",
                "vcdId": s.id_code,
                "name": s.name,
                "scope": s.scope,
                "fullName": s.full_name,
                "width": s.width,
                "type": s.var_type,
                "msb": s.msb,
                "lsb": s.lsb,
                "transitions": s.transitions,
            }
            for i, s in enumerate(ordered_signals)
        ],
    }

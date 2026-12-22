"""Backend Visual Circuit validator, simulator, and Verilog RTL exporter."""

from __future__ import annotations

from collections import defaultdict, deque
from typing import Dict, List, Set, Tuple


def _eval_gate(kind: str, inputs: List[str]) -> str:
    vals = [v.lower() for v in inputs]
    if kind == "NOT":
        a = vals[0] if vals else "x"
        return "1" if a == "0" else ("0" if a == "1" else "x")
    if kind == "AND":
        if "0" in vals:
            return "0"
        if any(v in ("x", "z") for v in vals) or not vals:
            return "x"
        return "1"
    if kind == "NAND":
        res = _eval_gate("AND", vals)
        return "1" if res == "0" else ("0" if res == "1" else "x")
    if kind == "OR":
        if "1" in vals:
            return "1"
        if any(v in ("x", "z") for v in vals) or not vals:
            return "x"
        return "0"
    if kind == "NOR":
        res = _eval_gate("OR", vals)
        return "1" if res == "0" else ("0" if res == "1" else "x")
    if kind == "XOR":
        if not vals or any(v in ("x", "z") for v in vals):
            return "x"
        return "1" if sum(1 for v in vals if v == "1") % 2 == 1 else "0"
    if kind == "XNOR":
        res = _eval_gate("XOR", vals)
        return "1" if res == "0" else ("0" if res == "1" else "x")
    return "x"


_COMPONENT_PORTS = {
    "INPUT_SWITCH": ([], ["out"]),
    "CLOCK": ([], ["out"]),
    "CONST_ZERO": ([], ["out"]),
    "CONST_ONE": ([], ["out"]),
    "AND": (["a", "b"], ["out"]),
    "OR": (["a", "b"], ["out"]),
    "NOT": (["a"], ["out"]),
    "NAND": (["a", "b"], ["out"]),
    "NOR": (["a", "b"], ["out"]),
    "XOR": (["a", "b"], ["out"]),
    "XNOR": (["a", "b"], ["out"]),
    "LED": (["in"], []),
    "OUTPUT_DISPLAY": (["in0", "in1", "in2", "in3"], []),
    "DFF": (["d", "clk", "rst"], ["q", "qn"]),
    "REGISTER": (["d0", "d1", "d2", "d3", "clk", "en", "rst"], ["q0", "q1", "q2", "q3"]),
    "MUX2": (["i0", "i1", "s0"], ["out"]),
    "MUX": (["i0", "i1", "i2", "i3", "s0", "s1"], ["out"]),
    "DECODER": (["a0", "a1", "en"], ["y0", "y1", "y2", "y3"]),
    "ENCODER": (["i0", "i1", "i2", "i3"], ["a0", "a1", "valid"]),
}

_VERILOG_KEYWORDS = {
    "always", "and", "assign", "begin", "buf", "bufif0", "bufif1", "case", "casex", "casez",
    "cmos", "deassign", "default", "defparam", "disable", "edge", "else", "end", "endcase",
    "endfunction", "endmodule", "endprimitive", "endspecify", "endtable", "endtask", "event",
    "for", "force", "forever", "fork", "function", "generate", "genvar", "highz0", "highz1",
    "if", "initial", "inout", "input", "integer", "join", "large", "localparam", "logic",
    "macromodule", "medium", "module", "nand", "negedge", "nmos", "nor", "not", "notif0",
    "notif1", "or", "output", "parameter", "pmos", "posedge", "primitive", "pull0", "pull1",
    "pulldown", "pullup", "rcmos", "real", "realtime", "reg", "release", "repeat", "rnmos",
    "rpmos", "rtran", "rtranif0", "rtranif1", "scalared", "signed", "small", "specify",
    "specparam", "strong0", "strong1", "supply0", "supply1", "table", "task", "time", "tran",
    "tranif0", "tranif1", "tri", "tri0", "tri1", "triand", "trior", "trireg", "unsigned",
    "vectored", "wait", "wand", "weak0", "weak1", "while", "wire", "wor", "xnor", "xor",
}


def _default_target_handle(ntype: str) -> str:
    if ntype == "LED":
        return "in"
    if ntype == "OUTPUT_DISPLAY":
        return "in0"
    if ntype == "DFF":
        return "d"
    if ntype == "REGISTER":
        return "d0"
    if ntype in ("MUX2", "MUX", "ENCODER"):
        return "i0"
    if ntype == "DECODER":
        return "a0"
    return "a"


def validate_circuit(nodes: List[dict], edges: List[dict]) -> dict:
    """Validate visual circuit graph connectivity, directionality, multi-drivers, and combinational cycles."""
    errors: List[dict] = []
    warnings: List[dict] = []

    node_map: Dict[str, dict] = {}
    for n in nodes:
        nid = n.get("id")
        if not isinstance(nid, str) or not nid:
            errors.append({"code": "INVALID_NODE", "message": "Circuit node is missing a valid string 'id'."})
            continue
        node_map[nid] = n

    target_drivers: Dict[Tuple[str, str], List[dict]] = defaultdict(list)
    outgoing_sources: Set[Tuple[str, str]] = set()

    for e in edges:
        src = e.get("source")
        tgt = e.get("target")
        if not isinstance(src, str) or not isinstance(tgt, str) or src not in node_map or tgt not in node_map:
            errors.append({"code": "INVALID_ENDPOINT", "message": f"Wire {e.get('id', '')} references missing node."})
            continue
        src_type = (node_map[src].get("data", {}).get("componentType") or "").upper()
        tgt_type = (node_map[tgt].get("data", {}).get("componentType") or "").upper()
        src_h = e.get("sourceHandle") or "out"
        tgt_h = e.get("targetHandle") or _default_target_handle(tgt_type)
        if src_type in _COMPONENT_PORTS and src_h not in _COMPONENT_PORTS[src_type][1]:
            errors.append(
                {
                    "code": "INVALID_DIRECTION",
                    "nodeId": src,
                    "handle": src_h,
                    "message": f"Invalid output pin '{src_h}' on {node_map[src].get('data', {}).get('label', src)}.",
                }
            )
        if tgt_type in _COMPONENT_PORTS and tgt_h not in _COMPONENT_PORTS[tgt_type][0]:
            errors.append(
                {
                    "code": "INVALID_DIRECTION",
                    "nodeId": tgt,
                    "handle": tgt_h,
                    "message": f"Invalid input pin '{tgt_h}' on {node_map[tgt].get('data', {}).get('label', tgt)}.",
                }
            )
        target_drivers[(tgt, tgt_h)].append(e)
        outgoing_sources.add((src, src_h))

    for (tgt_id, tgt_h), drivers in target_drivers.items():
        if len(drivers) > 1:
            tgt_label = node_map[tgt_id].get("data", {}).get("label", tgt_id)
            errors.append(
                {
                    "code": "MULTIPLE_DRIVERS",
                    "nodeId": tgt_id,
                    "handle": tgt_h,
                    "message": f"Multiple incompatible drivers connected to {tgt_label}.{tgt_h}.",
                }
            )

    # Check required inputs on gates / outputs / sequential components
    required_pins = {
        "NOT": ["a"],
        "AND": ["a", "b"],
        "OR": ["a", "b"],
        "NAND": ["a", "b"],
        "NOR": ["a", "b"],
        "XOR": ["a", "b"],
        "XNOR": ["a", "b"],
        "LED": ["in"],
        "OUTPUT_DISPLAY": ["in0"],
        "DFF": ["d", "clk"],
        "REGISTER": ["d0", "clk"],
        "MUX2": ["i0", "i1", "s0"],
        "MUX": ["i0", "i1", "s0"],
        "DECODER": ["a0", "a1"],
        "ENCODER": ["i0", "i1"],
    }
    for nid, n in node_map.items():
        ntype = (n.get("data", {}).get("componentType") or n.get("type") or "").upper()
        label = n.get("data", {}).get("label", nid)
        for pin in required_pins.get(ntype, []):
            if (nid, pin) not in target_drivers:
                warnings.append(
                    {
                        "code": "MISSING_INPUT",
                        "nodeId": nid,
                        "handle": pin,
                        "message": f"Input pin '{pin}' on {label} ({ntype}) is unconnected (evaluates as X).",
                    }
                )
        out_pins = _COMPONENT_PORTS.get(ntype, ([], []))[1]
        if out_pins and not any((nid, op) in outgoing_sources for op in out_pins):
            warnings.append(
                {
                    "code": "UNCONNECTED_OUTPUT",
                    "nodeId": nid,
                    "message": f"{label} ({ntype}) output is unconnected.",
                }
            )

    # Combinational cycle detection (exclude sequential state-breaking nodes DFF/REGISTER)
    comb_adj: Dict[str, List[str]] = defaultdict(list)
    indeg: Dict[str, int] = {}
    comb_nodes = set()
    for n in nodes:
        ntype = (n.get("data", {}).get("componentType") or n.get("type") or "").upper()
        if ntype not in ("DFF", "REGISTER"):
            comb_nodes.add(n["id"])
            indeg[n["id"]] = 0

    for e in edges:
        u, v = e.get("source"), e.get("target")
        if u in comb_nodes and v in comb_nodes:
            comb_adj[u].append(v)
            indeg[v] += 1

    q = deque([nid for nid, deg in indeg.items() if deg == 0])
    visited = 0
    topo_order: List[str] = []
    while q:
        u = q.popleft()
        topo_order.append(u)
        visited += 1
        for v in comb_adj[u]:
            indeg[v] -= 1
            if indeg[v] == 0:
                q.append(v)

    if visited < len(comb_nodes):
        errors.append(
            {
                "code": "COMBINATIONAL_CYCLE",
                "message": "Combinational feedback loop detected. Insert a D Flip-Flop or Register to break the cycle.",
            }
        )

    return {
        "valid": len(errors) == 0,
        "errors": errors,
        "warnings": warnings,
        "topologicalOrder": topo_order,
    }


def simulate_visual_circuit(nodes: List[dict], edges: List[dict], ticks: int = 16) -> dict:
    """Evaluate a visual circuit over discrete half-cycle ticks and emit common WaveformData."""
    validation = validate_circuit(nodes, edges)
    if not validation["valid"]:
        return {"valid": False, "validation": validation, "finalStates": {}, "waveform": None}

    node_map = {n["id"]: n for n in nodes}
    in_edges: Dict[Tuple[str, str], str] = {}
    edge_src_handle: Dict[Tuple[str, str], str] = {}
    for e in edges:
        tgt_type = (node_map[e["target"]].get("data", {}).get("componentType") or "").upper()
        tgt = (e["target"], e.get("targetHandle") or _default_target_handle(tgt_type))
        in_edges[tgt] = e["source"]
        edge_src_handle[tgt] = e.get("sourceHandle") or "out"

    seq_state: Dict[str, dict] = {}
    prev_clk: Dict[str, str] = {}
    for n in nodes:
        ntype = (n.get("data", {}).get("componentType") or "").upper()
        if ntype == "DFF":
            seq_state[n["id"]] = {"q": "0", "qn": "1"}
            prev_clk[n["id"]] = "0"
        elif ntype == "REGISTER":
            seq_state[n["id"]] = {"q0": "0", "q1": "0", "q2": "0", "q3": "0"}
            prev_clk[n["id"]] = "0"

    signal_traces: Dict[str, List[dict]] = defaultdict(list)
    signal_meta: Dict[str, str] = {}

    def eval_combinational(node_outputs: Dict[Tuple[str, str], str], tick: int):
        for nid in validation["topologicalOrder"]:
            n = node_map[nid]
            data = n.get("data", {})
            ntype = (data.get("componentType") or "").upper()

            def read_pin(pin: str) -> str:
                src_id = in_edges.get((nid, pin))
                if not src_id:
                    return "x"
                src_h = edge_src_handle.get((nid, pin), "out")
                return node_outputs.get((src_id, src_h), "x")

            if ntype == "INPUT_SWITCH":
                node_outputs[(nid, "out")] = "1" if str(data.get("value", "0")) == "1" else "0"
            elif ntype == "CONST_ZERO":
                node_outputs[(nid, "out")] = "0"
            elif ntype == "CONST_ONE":
                node_outputs[(nid, "out")] = "1"
            elif ntype == "CLOCK":
                try:
                    period = max(2, int(data.get("period", 2) or 2))
                except (TypeError, ValueError):
                    period = 2
                val = "1" if (tick % period) >= (period // 2) else "0"
                node_outputs[(nid, "out")] = val
            elif ntype == "NOT":
                node_outputs[(nid, "out")] = _eval_gate("NOT", [read_pin("a")])
            elif ntype in ("AND", "OR", "NAND", "NOR", "XOR", "XNOR"):
                node_outputs[(nid, "out")] = _eval_gate(ntype, [read_pin("a"), read_pin("b")])
            elif ntype == "MUX2":
                s0 = read_pin("s0")
                if s0 in ("x", "z"):
                    node_outputs[(nid, "out")] = "x"
                else:
                    node_outputs[(nid, "out")] = read_pin("i1" if s0 == "1" else "i0")
            elif ntype == "MUX":
                s0 = read_pin("s0")
                s1 = read_pin("s1") if (nid, "s1") in in_edges else "0"
                if s0 in ("x", "z") or s1 in ("x", "z"):
                    node_outputs[(nid, "out")] = "x"
                else:
                    sel = (2 if s1 == "1" else 0) + (1 if s0 == "1" else 0)
                    sel_pin = f"i{sel}"
                    if sel >= 2 and (nid, sel_pin) not in in_edges:
                        node_outputs[(nid, "out")] = "0"
                    else:
                        node_outputs[(nid, "out")] = read_pin(sel_pin)
            elif ntype == "DECODER":
                en = read_pin("en") if (nid, "en") in in_edges else "1"
                a0, a1 = read_pin("a0"), read_pin("a1")
                if en == "0":
                    for i in range(4):
                        node_outputs[(nid, f"y{i}")] = "0"
                elif en in ("x", "z") or a0 in ("x", "z") or a1 in ("x", "z"):
                    for i in range(4):
                        node_outputs[(nid, f"y{i}")] = "x"
                else:
                    sel = (2 if a1 == "1" else 0) + (1 if a0 == "1" else 0)
                    for i in range(4):
                        node_outputs[(nid, f"y{i}")] = "1" if i == sel else "0"
            elif ntype == "ENCODER":
                ins = [
                    read_pin("i0"),
                    read_pin("i1"),
                    read_pin("i2") if (nid, "i2") in in_edges else "0",
                    read_pin("i3") if (nid, "i3") in in_edges else "0",
                ]
                if any(v in ("x", "z") for v in ins):
                    node_outputs[(nid, "a0")] = "x"
                    node_outputs[(nid, "a1")] = "x"
                    node_outputs[(nid, "valid")] = "x"
                elif "1" not in ins:
                    node_outputs[(nid, "a0")] = "0"
                    node_outputs[(nid, "a1")] = "0"
                    node_outputs[(nid, "valid")] = "0"
                else:
                    highest = max(i for i, v in enumerate(ins) if v == "1")
                    node_outputs[(nid, "a0")] = "1" if (highest & 1) else "0"
                    node_outputs[(nid, "a1")] = "1" if (highest & 2) else "0"
                    node_outputs[(nid, "valid")] = "1"
            elif ntype == "LED":
                node_outputs[(nid, "value")] = read_pin("in")
            elif ntype == "OUTPUT_DISPLAY":
                wired_indices = [i for i in range(4) if (nid, f"in{i}") in in_edges]
                max_idx = max(wired_indices) if wired_indices else 0
                bits = [read_pin(f"in{i}") for i in range(max_idx, -1, -1)]
                node_outputs[(nid, "value")] = "".join(bits)

    final_outputs: Dict[Tuple[str, str], str] = {}
    for t in range(ticks):
        outputs: Dict[Tuple[str, str], str] = {}
        for nid, st in seq_state.items():
            for pin, val in st.items():
                outputs[(nid, pin)] = val

        eval_combinational(outputs, t)

        # Snapshot pre-edge outputs so chained FFs evaluate synchronously in lockstep
        pre_edge_outputs = dict(outputs)
        for n in nodes:
            nid = n["id"]
            ntype = (n.get("data", {}).get("componentType") or "").upper()
            if ntype not in ("DFF", "REGISTER"):
                continue

            def read_seq_pin(pin: str) -> str:
                src_id = in_edges.get((nid, pin))
                if not src_id:
                    return "x"
                src_h = edge_src_handle.get((nid, pin), "out")
                return pre_edge_outputs.get((src_id, src_h), "x")

            clk = read_seq_pin("clk")
            rst = read_seq_pin("rst") if (nid, "rst") in in_edges else "0"
            rising = prev_clk[nid] == "0" and clk == "1"
            if rst == "1":
                if ntype == "DFF":
                    seq_state[nid]["q"] = "0"
                    seq_state[nid]["qn"] = "1"
                else:
                    for k in ("q0", "q1", "q2", "q3"):
                        seq_state[nid][k] = "0"
            elif rising:
                if ntype == "DFF":
                    d = read_seq_pin("d")
                    seq_state[nid]["q"] = d
                    seq_state[nid]["qn"] = "1" if d == "0" else ("0" if d == "1" else "x")
                else:
                    en = read_seq_pin("en") if (nid, "en") in in_edges else "1"
                    if en == "1":
                        for i in range(4):
                            if (nid, f"d{i}") in in_edges:
                                seq_state[nid][f"q{i}"] = read_seq_pin(f"d{i}")
            prev_clk[nid] = clk

        for n in nodes:
            nid = n["id"]
            if nid in seq_state:
                for pin, val in seq_state[nid].items():
                    outputs[(nid, pin)] = val

        # Re-evaluate combinational paths downstream of updated flip-flops
        eval_combinational(outputs, t)
        final_outputs = outputs

        time_ns = t * 5
        def _record(sig_id: str, sig_name: str, val: str):
            tr = signal_traces[sig_id]
            if not tr or tr[-1]["value"] != val:
                tr.append({"time": time_ns, "value": val})
            signal_meta[sig_id] = sig_name

        for n in nodes:
            nid = n["id"]
            label = n.get("data", {}).get("label", nid)
            ntype = (n.get("data", {}).get("componentType") or "").upper()
            if ntype in ("LED", "OUTPUT_DISPLAY"):
                val = outputs.get((nid, "value"))
                if val is not None:
                    _record(nid, label, val)
            elif ntype == "DFF":
                if (nid, "q") in outputs:
                    _record(nid, label, outputs[(nid, "q")])
                if (nid, "qn") in outputs:
                    _record(f"{nid}.qn", f"{label}.qn", outputs[(nid, "qn")])
            elif ntype == "REGISTER":
                bus_val = "".join(outputs.get((nid, f"q{i}"), "0") for i in range(3, -1, -1))
                _record(f"{nid}.q", f"{label}[3:0]", bus_val)
            elif ntype == "DECODER":
                bus_val = "".join(outputs.get((nid, f"y{i}"), "x") for i in range(3, -1, -1))
                _record(f"{nid}.y", f"{label}.y[3:0]", bus_val)
            elif ntype == "ENCODER":
                a_bus = f"{outputs.get((nid, 'a1'), 'x')}{outputs.get((nid, 'a0'), 'x')}"
                _record(f"{nid}.a", f"{label}.a[1:0]", a_bus)
                if (nid, "valid") in outputs:
                    _record(f"{nid}.valid", f"{label}.valid", outputs[(nid, "valid")])
            elif (nid, "out") in outputs:
                _record(nid, label, outputs[(nid, "out")])

    signals = []
    for sig_id, transitions in signal_traces.items():
        name = signal_meta[sig_id]
        width = len(transitions[0]["value"]) if transitions else 1
        signals.append(
            {
                "id": sig_id,
                "vcdId": sig_id,
                "name": name,
                "scope": "visual_circuit",
                "fullName": f"visual_circuit.{name}",
                "width": width,
                "type": "wire",
                "transitions": transitions,
            }
        )

    final_state_map = {f"{nid}.{pin}": val for (nid, pin), val in final_outputs.items()}
    return {
        "valid": True,
        "validation": validation,
        "finalStates": final_state_map,
        "waveform": {
            "timescale": "1ns",
            "startTime": 0,
            "endTime": max(0, (ticks - 1) * 5),
            "signals": signals,
            "truncated": False,
        },
    }


def export_circuit_to_verilog(nodes: List[dict], edges: List[dict], module_name: str = "visual_circuit") -> dict:
    """Export supported visual circuits into structural/behavioral Verilog-2005 code."""
    validation = validate_circuit(nodes, edges)
    if not validation["valid"]:
        return {"valid": False, "validation": validation, "verilog": ""}

    raw_mod = "".join(c if c.isalnum() or c == "_" else "_" for c in (module_name or "visual_circuit"))
    if not raw_mod or raw_mod[0].isdigit() or raw_mod.lower() in _VERILOG_KEYWORDS:
        raw_mod = f"m_{raw_mod or 'visual_circuit'}"
    safe_name = raw_mod
    node_map = {n["id"]: n for n in nodes}
    node_idx = {n["id"]: i for i, n in enumerate(nodes)}
    in_wires: Dict[Tuple[str, str], str] = {}
    wire_decls: List[str] = []
    inputs: List[str] = []
    output_decls: List[str] = []
    body: List[str] = []

    def net_name(nid: str, handle: str = "out") -> str:
        raw = node_map[nid].get("data", {}).get("label") or nid
        clean = "".join(c if c.isalnum() or c == "_" else "_" for c in raw).lower()
        return f"n_{node_idx.get(nid, 0)}_{clean}_{handle}"

    seen_ports: set[str] = set()

    def unique_port(raw_label: str, fallback: str) -> str:
        base = "".join(c if c.isalnum() or c == "_" else "_" for c in (raw_label or fallback)).lower()
        if not base or base[0].isdigit() or base in _VERILOG_KEYWORDS:
            base = f"p_{base}"
        cand = base
        idx = 2
        while cand in seen_ports:
            cand = f"{base}_{idx}"
            idx += 1
        seen_ports.add(cand)
        return cand

    for e in edges:
        tgt_type = (node_map[e["target"]].get("data", {}).get("componentType") or "").upper()
        src_net = net_name(e["source"], e.get("sourceHandle") or "out")
        in_wires[(e["target"], e.get("targetHandle") or _default_target_handle(tgt_type))] = src_net

    port_names: Dict[str, str] = {}
    display_widths: Dict[str, int] = {}
    for n in nodes:
        nid = n["id"]
        ntype = (n.get("data", {}).get("componentType") or "").upper()
        n_net = net_name(nid, "out")
        if ntype in ("INPUT_SWITCH", "CLOCK"):
            pname = unique_port(n.get("data", {}).get("label", ""), nid)
            port_names[nid] = pname
            inputs.append(pname)
            wire_decls.append(f"  wire {n_net} = {pname};")
        elif ntype == "CONST_ZERO":
            wire_decls.append(f"  wire {n_net} = 1'b0;")
        elif ntype == "CONST_ONE":
            wire_decls.append(f"  wire {n_net} = 1'b1;")
        elif ntype == "LED":
            pname = unique_port(n.get("data", {}).get("label", ""), nid)
            port_names[nid] = pname
            output_decls.append(f"  output wire {pname}")
        elif ntype == "OUTPUT_DISPLAY":
            pname = unique_port(n.get("data", {}).get("label", ""), nid)
            port_names[nid] = pname
            wired = [i for i in range(4) if (nid, f"in{i}") in in_wires]
            w_bits = (max(wired) + 1) if wired else 1
            display_widths[nid] = w_bits
            output_decls.append(f"  output wire [{w_bits - 1}:0] {pname}" if w_bits > 1 else f"  output wire {pname}")
        elif ntype == "DFF":
            wire_decls.append(f"  reg {net_name(nid, 'q')} = 1'b0;")
            wire_decls.append(f"  wire {net_name(nid, 'qn')} = ~{net_name(nid, 'q')};")
        elif ntype == "REGISTER":
            for i in range(4):
                wire_decls.append(f"  reg {net_name(nid, f'q{i}')} = 1'b0;")
        elif ntype == "DECODER":
            for i in range(4):
                wire_decls.append(f"  wire {net_name(nid, f'y{i}')};")
        elif ntype == "ENCODER":
            wire_decls.append(f"  wire {net_name(nid, 'a0')};")
            wire_decls.append(f"  wire {net_name(nid, 'a1')};")
            wire_decls.append(f"  wire {net_name(nid, 'valid')};")
        else:
            wire_decls.append(f"  wire {n_net};")

    def src_of(nid: str, pin: str) -> str:
        return in_wires.get((nid, pin), "1'b0")

    for n in nodes:
        nid = n["id"]
        ntype = (n.get("data", {}).get("componentType") or "").upper()
        out_net = net_name(nid, "out")
        if ntype == "NOT":
            body.append(f"  assign {out_net} = ~{src_of(nid, 'a')};")
        elif ntype == "AND":
            body.append(f"  assign {out_net} = {src_of(nid, 'a')} & {src_of(nid, 'b')};")
        elif ntype == "OR":
            body.append(f"  assign {out_net} = {src_of(nid, 'a')} | {src_of(nid, 'b')};")
        elif ntype == "NAND":
            body.append(f"  assign {out_net} = ~({src_of(nid, 'a')} & {src_of(nid, 'b')});")
        elif ntype == "NOR":
            body.append(f"  assign {out_net} = ~({src_of(nid, 'a')} | {src_of(nid, 'b')});")
        elif ntype == "XOR":
            body.append(f"  assign {out_net} = {src_of(nid, 'a')} ^ {src_of(nid, 'b')};")
        elif ntype == "XNOR":
            body.append(f"  assign {out_net} = ~({src_of(nid, 'a')} ^ {src_of(nid, 'b')});")
        elif ntype == "MUX2":
            body.append(f"  assign {out_net} = {src_of(nid, 's0')} ? {src_of(nid, 'i1')} : {src_of(nid, 'i0')};")
        elif ntype == "MUX":
            s0 = src_of(nid, "s0")
            if (nid, "s1") in in_wires or (nid, "i2") in in_wires or (nid, "i3") in in_wires:
                s1 = src_of(nid, "s1")
                i0, i1, i2, i3 = src_of(nid, "i0"), src_of(nid, "i1"), src_of(nid, "i2"), src_of(nid, "i3")
                body.append(f"  assign {out_net} = {s1} ? ({s0} ? {i3} : {i2}) : ({s0} ? {i1} : {i0});")
            else:
                body.append(f"  assign {out_net} = {s0} ? {src_of(nid, 'i1')} : {src_of(nid, 'i0')};")
        elif ntype == "DECODER":
            a0, a1 = src_of(nid, "a0"), src_of(nid, "a1")
            en_prefix = f"{src_of(nid, 'en')} & " if (nid, "en") in in_wires else ""
            for i in range(4):
                b0 = a0 if (i & 1) else f"~{a0}"
                b1 = a1 if (i & 2) else f"~{a1}"
                body.append(f"  assign {net_name(nid, f'y{i}')} = {en_prefix}({b1}) & ({b0});")
        elif ntype == "ENCODER":
            i0, i1, i2, i3 = src_of(nid, "i0"), src_of(nid, "i1"), src_of(nid, "i2"), src_of(nid, "i3")
            body.append(f"  assign {net_name(nid, 'valid')} = {i0} | {i1} | {i2} | {i3};")
            body.append(f"  assign {net_name(nid, 'a1')} = {i3} | {i2};")
            body.append(f"  assign {net_name(nid, 'a0')} = {i3} | (~{i2} & {i1});")
        elif ntype == "DFF":
            q_net = net_name(nid, "q")
            if (nid, "clk") not in in_wires:
                body.append(f"  // Warning: DFF {q_net} has no connected clock input; holds initial 1'b0.")
                continue
            d_sig = src_of(nid, "d")
            clk_sig = src_of(nid, "clk")
            if (nid, "rst") in in_wires:
                rst_sig = src_of(nid, "rst")
                body.append(
                    f"  always @(posedge {clk_sig} or posedge {rst_sig}) begin\n"
                    f"    if ({rst_sig}) {q_net} <= 1'b0;\n"
                    f"    else {q_net} <= {d_sig};\n"
                    f"  end"
                )
            else:
                body.append(
                    f"  always @(posedge {clk_sig}) begin\n"
                    f"    {q_net} <= {d_sig};\n"
                    f"  end"
                )
        elif ntype == "REGISTER":
            if (nid, "clk") not in in_wires:
                body.append(f"  // Warning: REGISTER {nid} has no connected clock input; holds initial 4'b0000.")
                continue
            clk_sig = src_of(nid, "clk")
            en_cond = f"if ({src_of(nid, 'en')}) " if (nid, "en") in in_wires else ""
            assigns = "\n".join(f"      {net_name(nid, f'q{i}')} <= {src_of(nid, f'd{i}')};" for i in range(4))
            resets = "\n".join(f"      {net_name(nid, f'q{i}')} <= 1'b0;" for i in range(4))
            if (nid, "rst") in in_wires:
                rst_sig = src_of(nid, "rst")
                body.append(
                    f"  always @(posedge {clk_sig} or posedge {rst_sig}) begin\n"
                    f"    if ({rst_sig}) begin\n{resets}\n    end else {en_cond}begin\n{assigns}\n    end\n  end"
                )
            else:
                body.append(
                    f"  always @(posedge {clk_sig}) begin\n    {en_cond}begin\n{assigns}\n    end\n  end"
                )
        elif ntype == "LED":
            body.append(f"  assign {port_names[nid]} = {src_of(nid, 'in')};")
        elif ntype == "OUTPUT_DISPLAY":
            w_bits = display_widths.get(nid, 1)
            if w_bits == 1:
                body.append(f"  assign {port_names[nid]} = {src_of(nid, 'in0')};")
            else:
                bit_exprs = ", ".join(src_of(nid, f"in{i}") for i in range(w_bits - 1, -1, -1))
                body.append(f"  assign {port_names[nid]} = {{{bit_exprs}}};")

    ports = [f"  input wire {p}" for p in inputs] + output_decls
    port_block = ",\n".join(ports) if ports else ""
    lines = [
        f"// Auto-exported from VIDORA Visual Circuit Designer",
        f"// Note: Visual simulator uses simplified gate-level events; verify timing in Icarus Verilog.",
        f"module {safe_name} (",
        port_block,
        ");",
        *wire_decls,
        "",
        *body,
        "endmodule",
    ]
    return {"valid": True, "validation": validation, "verilog": "\n".join(lines)}

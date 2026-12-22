import type { Edge, Node } from '@xyflow/react';
import type { LogicValue, WaveformData, WaveformTransition } from '@/types';

export type ComponentType =
  | 'INPUT_SWITCH'
  | 'CLOCK'
  | 'CONST_ZERO'
  | 'CONST_ONE'
  | 'AND'
  | 'OR'
  | 'NOT'
  | 'NAND'
  | 'NOR'
  | 'XOR'
  | 'XNOR'
  | 'LED'
  | 'OUTPUT_DISPLAY'
  | 'DFF'
  | 'REGISTER'
  | 'MUX2'
  | 'MUX'
  | 'DECODER'
  | 'ENCODER';

export interface CircuitNodeData extends Record<string, unknown> {
  label: string;
  componentType: ComponentType;
  value?: LogicValue;
  period?: number;
  liveOutputs?: Record<string, LogicValue | string>;
  liveInputs?: Record<string, LogicValue>;
}

export type CircuitNode = Node<CircuitNodeData>;

export interface ComponentPortSpec {
  inputs: string[];
  outputs: string[];
  category: 'INPUT' | 'LOGIC' | 'OUTPUT' | 'SEQUENTIAL' | 'ADVANCED';
  title: string;
  description: string;
}

export const COMPONENT_SPECS: Record<ComponentType, ComponentPortSpec> = {
  INPUT_SWITCH: { inputs: [], outputs: ['out'], category: 'INPUT', title: 'Binary Input', description: 'Interactive 0/1 toggle switch' },
  CLOCK: { inputs: [], outputs: ['out'], category: 'INPUT', title: 'Clock', description: 'Periodic square-wave clock generator' },
  CONST_ZERO: { inputs: [], outputs: ['out'], category: 'INPUT', title: 'Const 0', description: 'Constant logic LOW (0)' },
  CONST_ONE: { inputs: [], outputs: ['out'], category: 'INPUT', title: 'Const 1', description: 'Constant logic HIGH (1)' },
  AND: { inputs: ['a', 'b'], outputs: ['out'], category: 'LOGIC', title: 'AND Gate', description: 'Outputs 1 iff a=1 and b=1' },
  OR: { inputs: ['a', 'b'], outputs: ['out'], category: 'LOGIC', title: 'OR Gate', description: 'Outputs 1 if a=1 or b=1' },
  NOT: { inputs: ['a'], outputs: ['out'], category: 'LOGIC', title: 'NOT Gate', description: 'Inverts input bit' },
  NAND: { inputs: ['a', 'b'], outputs: ['out'], category: 'LOGIC', title: 'NAND Gate', description: 'Inverted AND gate' },
  NOR: { inputs: ['a', 'b'], outputs: ['out'], category: 'LOGIC', title: 'NOR Gate', description: 'Inverted OR gate' },
  XOR: { inputs: ['a', 'b'], outputs: ['out'], category: 'LOGIC', title: 'XOR Gate', description: 'Outputs 1 when inputs differ' },
  XNOR: { inputs: ['a', 'b'], outputs: ['out'], category: 'LOGIC', title: 'XNOR Gate', description: 'Outputs 1 when inputs match' },
  LED: { inputs: ['in'], outputs: [], category: 'OUTPUT', title: 'LED Indicator', description: 'Visual 4-state logic indicator' },
  OUTPUT_DISPLAY: { inputs: ['in0', 'in1', 'in2', 'in3'], outputs: [], category: 'OUTPUT', title: '4-Bit Display', description: 'Multi-bit binary/hex readout' },
  DFF: { inputs: ['d', 'clk', 'rst'], outputs: ['q', 'qn'], category: 'SEQUENTIAL', title: 'D Flip-Flop', description: 'Positive-edge-triggered DFF with reset' },
  REGISTER: { inputs: ['d0', 'd1', 'd2', 'd3', 'clk', 'en', 'rst'], outputs: ['q0', 'q1', 'q2', 'q3'], category: 'SEQUENTIAL', title: '4-Bit Register', description: '4-bit parallel register with clk/en/rst' },
  MUX2: { inputs: ['i0', 'i1', 's0'], outputs: ['out'], category: 'ADVANCED', title: '2:1 MUX', description: '2-to-1 multiplexer (s0 select)' },
  MUX: { inputs: ['i0', 'i1', 'i2', 'i3', 's0', 's1'], outputs: ['out'], category: 'ADVANCED', title: '4:1 MUX', description: '4-to-1 multiplexer (s1,s0 select)' },
  DECODER: { inputs: ['a0', 'a1', 'en'], outputs: ['y0', 'y1', 'y2', 'y3'], category: 'ADVANCED', title: '2:4 Decoder', description: 'Active-high 2-to-4 decoder with enable' },
  ENCODER: { inputs: ['i0', 'i1', 'i2', 'i3'], outputs: ['a0', 'a1', 'valid'], category: 'ADVANCED', title: '4:2 Encoder', description: 'Priority 4-to-2 encoder with valid' },
};

export interface ValidationIssue {
  code: string;
  severity: 'error' | 'warning';
  nodeId?: string;
  handle?: string;
  message: string;
}

export interface CircuitValidation {
  valid: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  topologicalOrder: string[];
}

export function evalGate(kind: ComponentType, inputs: LogicValue[]): LogicValue {
  if (kind === 'NOT') {
    const a = inputs[0] ?? 'x';
    return a === '0' ? '1' : a === '1' ? '0' : 'x';
  }
  if (kind === 'AND') {
    if (inputs.includes('0')) return '0';
    if (inputs.length === 0 || inputs.some((v) => v === 'x' || v === 'z')) return 'x';
    return '1';
  }
  if (kind === 'NAND') {
    const r = evalGate('AND', inputs);
    return r === '0' ? '1' : r === '1' ? '0' : 'x';
  }
  if (kind === 'OR') {
    if (inputs.includes('1')) return '1';
    if (inputs.length === 0 || inputs.some((v) => v === 'x' || v === 'z')) return 'x';
    return '0';
  }
  if (kind === 'NOR') {
    const r = evalGate('OR', inputs);
    return r === '0' ? '1' : r === '1' ? '0' : 'x';
  }
  if (kind === 'XOR') {
    if (inputs.length === 0 || inputs.some((v) => v === 'x' || v === 'z')) return 'x';
    const ones = inputs.filter((v) => v === '1').length;
    return ones % 2 === 1 ? '1' : '0';
  }
  if (kind === 'XNOR') {
    const r = evalGate('XOR', inputs);
    return r === '0' ? '1' : r === '1' ? '0' : 'x';
  }
  return 'x';
}

export function defaultTargetHandle(componentType: ComponentType): string {
  if (componentType === 'LED') return 'in';
  if (componentType === 'OUTPUT_DISPLAY') return 'in0';
  if (componentType === 'DFF') return 'd';
  if (componentType === 'REGISTER') return 'd0';
  if (componentType === 'MUX2' || componentType === 'MUX' || componentType === 'ENCODER') return 'i0';
  if (componentType === 'DECODER') return 'a0';
  return 'a';
}

export function validateCircuitGraph(nodes: CircuitNode[], edges: Edge[]): CircuitValidation {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const targetDrivers = new Map<string, Edge[]>();
  const outgoingSources = new Set<string>();

  for (const e of edges) {
    const srcNode = nodeMap.get(e.source);
    const tgtNode = nodeMap.get(e.target);
    if (!srcNode || !tgtNode) {
      errors.push({ code: 'INVALID_ENDPOINT', severity: 'error', message: `Wire ${e.id} references missing component.` });
      continue;
    }
    const srcHandle = e.sourceHandle || 'out';
    const tgtHandle = e.targetHandle || defaultTargetHandle(tgtNode.data.componentType);
    const srcSpec = COMPONENT_SPECS[srcNode.data.componentType];
    const tgtSpec = COMPONENT_SPECS[tgtNode.data.componentType];
    if (srcSpec && !srcSpec.outputs.includes(srcHandle)) {
      errors.push({ code: 'INVALID_DIRECTION', severity: 'error', nodeId: srcNode.id, message: `Invalid source pin '${srcHandle}' on ${srcNode.data.label}.` });
    }
    if (tgtSpec && !tgtSpec.inputs.includes(tgtHandle)) {
      errors.push({ code: 'INVALID_DIRECTION', severity: 'error', nodeId: tgtNode.id, message: `Invalid target pin '${tgtHandle}' on ${tgtNode.data.label}.` });
    }

    const tgtKey = `${e.target}::${tgtHandle}`;
    const list = targetDrivers.get(tgtKey) || [];
    list.push(e);
    targetDrivers.set(tgtKey, list);
    outgoingSources.add(`${e.source}::${srcHandle}`);
  }

  for (const [key, list] of targetDrivers.entries()) {
    if (list.length > 1) {
      const [nid, pin] = key.split('::');
      const label = nodeMap.get(nid)?.data.label ?? nid;
      errors.push({
        code: 'MULTIPLE_DRIVERS',
        severity: 'error',
        nodeId: nid,
        handle: pin,
        message: `Multiple incompatible drivers connected to ${label}.${pin}.`,
      });
    }
  }

  const requiredMap: Partial<Record<ComponentType, string[]>> = {
    NOT: ['a'],
    AND: ['a', 'b'],
    OR: ['a', 'b'],
    NAND: ['a', 'b'],
    NOR: ['a', 'b'],
    XOR: ['a', 'b'],
    XNOR: ['a', 'b'],
    LED: ['in'],
    OUTPUT_DISPLAY: ['in0'],
    DFF: ['d', 'clk'],
    REGISTER: ['d0', 'clk'],
    MUX2: ['i0', 'i1', 's0'],
    MUX: ['i0', 'i1', 's0'],
    DECODER: ['a0', 'a1'],
    ENCODER: ['i0', 'i1'],
  };

  for (const n of nodes) {
    const t = n.data.componentType;
    for (const pin of requiredMap[t] || []) {
      if (!targetDrivers.has(`${n.id}::${pin}`)) {
        warnings.push({
          code: 'MISSING_INPUT',
          severity: 'warning',
          nodeId: n.id,
          handle: pin,
          message: `Input '${pin}' on ${n.data.label} is unconnected (evaluates as X).`,
        });
      }
    }
    const spec = COMPONENT_SPECS[t];
    if (spec?.outputs.length && !spec.outputs.some((outPin) => outgoingSources.has(`${n.id}::${outPin}`))) {
      warnings.push({
        code: 'UNCONNECTED_OUTPUT',
        severity: 'warning',
        nodeId: n.id,
        message: `${n.data.label} output is unconnected.`,
      });
    }
  }

  // Kahn topological sort excluding sequential storage nodes (DFF / REGISTER)
  const combAdj = new Map<string, string[]>();
  const indeg = new Map<string, number>();
  const combNodes = new Set<string>();
  for (const n of nodes) {
    if (n.data.componentType !== 'DFF' && n.data.componentType !== 'REGISTER') {
      combNodes.add(n.id);
      indeg.set(n.id, 0);
      combAdj.set(n.id, []);
    }
  }
  for (const e of edges) {
    if (combNodes.has(e.source) && combNodes.has(e.target)) {
      combAdj.get(e.source)!.push(e.target);
      indeg.set(e.target, (indeg.get(e.target) ?? 0) + 1);
    }
  }
  const queue: string[] = [];
  for (const [nid, deg] of indeg.entries()) {
    if (deg === 0) queue.push(nid);
  }
  const topo: string[] = [];
  while (queue.length > 0) {
    const u = queue.shift()!;
    topo.push(u);
    for (const v of combAdj.get(u) || []) {
      const next = (indeg.get(v) ?? 0) - 1;
      indeg.set(v, next);
      if (next === 0) queue.push(v);
    }
  }
  if (topo.length < combNodes.size) {
    errors.push({
      code: 'COMBINATIONAL_CYCLE',
      severity: 'error',
      message: 'Combinational feedback loop detected. Break the loop using a D Flip-Flop or Register.',
    });
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    topologicalOrder: topo,
  };
}

export interface CircuitSimOutput {
  validation: CircuitValidation;
  nodePinOutputs: Record<string, Record<string, LogicValue | string>>;
  nodePinInputs: Record<string, Record<string, LogicValue>>;
  edgeValues: Record<string, LogicValue>;
  waveform: WaveformData | null;
  seqState?: Record<string, Record<string, LogicValue>>;
  prevClk?: Record<string, LogicValue>;
}

export function runVisualCircuitSimulation(
  nodes: CircuitNode[],
  edges: Edge[],
  ticks = 16,
  seqInitialState?: Record<string, Record<string, LogicValue>>,
  prevClkInitial?: Record<string, LogicValue>,
  startTick = 0,
): CircuitSimOutput {
  const validation = validateCircuitGraph(nodes, edges);
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const inConn = new Map<string, { src: string; srcHandle: string }>();
  for (const e of edges) {
    const tgtNode = nodeMap.get(e.target);
    const fallbackPin = tgtNode ? defaultTargetHandle(tgtNode.data.componentType) : 'a';
    inConn.set(`${e.target}::${e.targetHandle || fallbackPin}`, {
      src: e.source,
      srcHandle: e.sourceHandle || 'out',
    });
  }

  if (!validation.valid) {
    return { validation, nodePinOutputs: {}, nodePinInputs: {}, edgeValues: {}, waveform: null };
  }

  const seqState: Record<string, Record<string, LogicValue>> = {};
  const prevClk: Record<string, LogicValue> = {};
  for (const n of nodes) {
    if (n.data.componentType === 'DFF') {
      seqState[n.id] = seqInitialState?.[n.id] ? { ...seqInitialState[n.id] } : { q: '0', qn: '1' };
      prevClk[n.id] = prevClkInitial?.[n.id] ?? '0';
    } else if (n.data.componentType === 'REGISTER') {
      seqState[n.id] = seqInitialState?.[n.id]
        ? { ...seqInitialState[n.id] }
        : { q0: '0', q1: '0', q2: '0', q3: '0' };
      prevClk[n.id] = prevClkInitial?.[n.id] ?? '0';
    }
  }

  const traces = new Map<string, { label: string; transitions: WaveformTransition[] }>();
  let lastOutputs: Record<string, Record<string, LogicValue | string>> = {};
  let lastInputs: Record<string, Record<string, LogicValue>> = {};

  const evalComb = (outputs: Record<string, Record<string, LogicValue | string>>, inputs: Record<string, Record<string, LogicValue>>, tick: number) => {
    for (const nid of validation.topologicalOrder) {
      const n = nodeMap.get(nid)!;
      const t = n.data.componentType;
      const pinIn: Record<string, LogicValue> = {};
      const read = (pin: string): LogicValue => {
        const c = inConn.get(`${nid}::${pin}`);
        const v = c ? ((outputs[c.src]?.[c.srcHandle] as LogicValue) ?? 'x') : 'x';
        pinIn[pin] = v;
        return v;
      };

      const out: Record<string, LogicValue | string> = {};
      if (t === 'INPUT_SWITCH') {
        out.out = n.data.value === '1' ? '1' : '0';
      } else if (t === 'CONST_ZERO') {
        out.out = '0';
      } else if (t === 'CONST_ONE') {
        out.out = '1';
      } else if (t === 'CLOCK') {
        const period = Math.max(2, Number(n.data.period || 2));
        out.out = tick % period >= Math.floor(period / 2) ? '1' : '0';
      } else if (t === 'NOT') {
        out.out = evalGate('NOT', [read('a')]);
      } else if (t === 'AND' || t === 'OR' || t === 'NAND' || t === 'NOR' || t === 'XOR' || t === 'XNOR') {
        out.out = evalGate(t, [read('a'), read('b')]);
      } else if (t === 'MUX2') {
        const s0 = read('s0');
        const i0 = read('i0');
        const i1 = read('i1');
        out.out = s0 === 'x' || s0 === 'z' ? 'x' : s0 === '1' ? i1 : i0;
      } else if (t === 'MUX') {
        const s0 = read('s0');
        const s1 = inConn.has(`${nid}::s1`) ? read('s1') : '0';
        const i0 = read('i0');
        const i1 = read('i1');
        const i2 = inConn.has(`${nid}::i2`) ? read('i2') : '0';
        const i3 = inConn.has(`${nid}::i3`) ? read('i3') : '0';
        if (s0 === 'x' || s0 === 'z' || s1 === 'x' || s1 === 'z') {
          out.out = 'x';
        } else {
          const sel = (s1 === '1' ? 2 : 0) + (s0 === '1' ? 1 : 0);
          out.out = [i0, i1, i2, i3][sel] ?? 'x';
        }
      } else if (t === 'DECODER') {
        const en = inConn.has(`${nid}::en`) ? read('en') : '1';
        const a0 = read('a0');
        const a1 = read('a1');
        if (en === '0') {
          out.y0 = '0'; out.y1 = '0'; out.y2 = '0'; out.y3 = '0';
        } else if (en === 'x' || en === 'z' || a0 === 'x' || a0 === 'z' || a1 === 'x' || a1 === 'z') {
          out.y0 = 'x'; out.y1 = 'x'; out.y2 = 'x'; out.y3 = 'x';
        } else {
          const sel = (a1 === '1' ? 2 : 0) + (a0 === '1' ? 1 : 0);
          out.y0 = sel === 0 ? '1' : '0';
          out.y1 = sel === 1 ? '1' : '0';
          out.y2 = sel === 2 ? '1' : '0';
          out.y3 = sel === 3 ? '1' : '0';
        }
      } else if (t === 'ENCODER') {
        const ins = [
          read('i0'),
          read('i1'),
          inConn.has(`${nid}::i2`) ? read('i2') : '0',
          inConn.has(`${nid}::i3`) ? read('i3') : '0',
        ];
        if (ins.some((v) => v === 'x' || v === 'z')) {
          out.a0 = 'x'; out.a1 = 'x'; out.valid = 'x';
        } else if (!ins.includes('1')) {
          out.a0 = '0'; out.a1 = '0'; out.valid = '0';
        } else {
          let hi = 0;
          ins.forEach((v, idx) => { if (v === '1') hi = idx; });
          out.a0 = hi & 1 ? '1' : '0';
          out.a1 = hi & 2 ? '1' : '0';
          out.valid = '1';
        }
      } else if (t === 'LED') {
        out.value = read('in');
      } else if (t === 'OUTPUT_DISPLAY') {
        const wired = [0, 1, 2, 3].filter((i) => inConn.has(`${nid}::in${i}`));
        const maxIdx = wired.length > 0 ? Math.max(...wired) : 0;
        const bits: string[] = [];
        for (let i = maxIdx; i >= 0; i--) {
          bits.push(read(`in${i}`));
        }
        out.value = bits.join('');
      }
      outputs[nid] = out;
      inputs[nid] = pinIn;
    }
  };

  for (let step = 0; step < ticks; step++) {
    const t = startTick + step;
    const outputs: Record<string, Record<string, LogicValue | string>> = {};
    const inputs: Record<string, Record<string, LogicValue>> = {};
    for (const [nid, st] of Object.entries(seqState)) {
      outputs[nid] = { ...st };
    }

    evalComb(outputs, inputs, t);

    // Snapshot pre-edge outputs so chained sequential flip-flops advance in lockstep
    const preEdgeOutputs: Record<string, Record<string, LogicValue | string>> = {};
    for (const [k, v] of Object.entries(outputs)) {
      preEdgeOutputs[k] = { ...v };
    }

    for (const n of nodes) {
      const typ = n.data.componentType;
      if (typ !== 'DFF' && typ !== 'REGISTER') continue;
      const pinIn: Record<string, LogicValue> = {};
      const readSeq = (pin: string): LogicValue => {
        const c = inConn.get(`${n.id}::${pin}`);
        const v = c ? ((preEdgeOutputs[c.src]?.[c.srcHandle] as LogicValue) ?? 'x') : 'x';
        pinIn[pin] = v;
        return v;
      };
      const clk = readSeq('clk');
      const rst = inConn.has(`${n.id}::rst`) ? readSeq('rst') : '0';
      const rising = prevClk[n.id] === '0' && clk === '1';

      if (rst === '1') {
        if (typ === 'DFF') {
          seqState[n.id].q = '0';
          seqState[n.id].qn = '1';
        } else {
          seqState[n.id] = { q0: '0', q1: '0', q2: '0', q3: '0' };
        }
      } else if (rising) {
        if (typ === 'DFF') {
          const d = readSeq('d');
          seqState[n.id].q = d;
          seqState[n.id].qn = d === '0' ? '1' : d === '1' ? '0' : 'x';
        } else {
          const en = inConn.has(`${n.id}::en`) ? readSeq('en') : '1';
          if (en === '1') {
            for (let i = 0; i < 4; i++) {
              if (inConn.has(`${n.id}::d${i}`)) {
                seqState[n.id][`q${i}`] = readSeq(`d${i}`);
              }
            }
          }
        }
      }
      prevClk[n.id] = clk;
      inputs[n.id] = pinIn;
    }

    for (const n of nodes) {
      if (seqState[n.id]) {
        outputs[n.id] = { ...seqState[n.id] };
      }
    }

    evalComb(outputs, inputs, t);
    lastOutputs = outputs;
    lastInputs = inputs;

    const timeNs = t * 5;
    const recordTrace = (sigId: string, label: string, val: string) => {
      if (!val) return;
      if (!traces.has(sigId)) traces.set(sigId, { label, transitions: [] });
      const tr = traces.get(sigId)!.transitions;
      if (tr.length === 0 || tr[tr.length - 1].value !== val) {
        tr.push({ time: timeNs, value: val });
      }
    };

    for (const n of nodes) {
      const typ = n.data.componentType;
      const lbl = n.data.label;
      if (typ === 'LED' || typ === 'OUTPUT_DISPLAY') {
        recordTrace(n.id, lbl, String(outputs[n.id]?.value ?? ''));
      } else if (typ === 'DFF') {
        recordTrace(n.id, lbl, String(outputs[n.id]?.q ?? ''));
        recordTrace(`${n.id}.qn`, `${lbl}.qn`, String(outputs[n.id]?.qn ?? ''));
      } else if (typ === 'REGISTER') {
        const regBus = [3, 2, 1, 0].map((i) => String(outputs[n.id]?.[`q${i}`] ?? '0')).join('');
        recordTrace(`${n.id}.q`, `${lbl}[3:0]`, regBus);
      } else if (typ === 'DECODER') {
        const decBus = [3, 2, 1, 0].map((i) => String(outputs[n.id]?.[`y${i}`] ?? 'x')).join('');
        recordTrace(`${n.id}.y`, `${lbl}.y[3:0]`, decBus);
      } else if (typ === 'ENCODER') {
        const encBus = `${String(outputs[n.id]?.a1 ?? 'x')}${String(outputs[n.id]?.a0 ?? 'x')}`;
        recordTrace(`${n.id}.a`, `${lbl}.a[1:0]`, encBus);
        recordTrace(`${n.id}.valid`, `${lbl}.valid`, String(outputs[n.id]?.valid ?? ''));
      } else {
        recordTrace(n.id, lbl, String(outputs[n.id]?.out ?? ''));
      }
    }
  }

  const edgeValues: Record<string, LogicValue> = {};
  for (const e of edges) {
    const val = lastOutputs[e.source]?.[e.sourceHandle || 'out'];
    edgeValues[e.id] = (val === '0' || val === '1' || val === 'x' || val === 'z' ? val : 'x');
  }

  const signals = Array.from(traces.entries()).map(([nid, info]) => ({
    id: nid,
    vcdId: nid,
    name: info.label,
    scope: 'visual_circuit',
    fullName: `visual_circuit.${info.label}`,
    width: info.transitions[0]?.value.length || 1,
    type: 'wire',
    transitions: info.transitions,
  }));

  return {
    validation,
    nodePinOutputs: lastOutputs,
    nodePinInputs: lastInputs,
    edgeValues,
    seqState,
    prevClk,
    waveform: {
      timescale: '1ns',
      startTime: 0,
      endTime: Math.max(0, (ticks - 1) * 5),
      signals,
      truncated: false,
    },
  };
}

export interface TruthTableResult {
  supported: boolean;
  mode?: 'combinational' | 'sequential';
  note?: string;
  reason?: string;
  inputHeaders: string[];
  outputHeaders: string[];
  rows: Array<{ inputs: string[]; outputs: string[] }>;
}

export function generateTruthTable(nodes: CircuitNode[], edges: Edge[]): TruthTableResult {
  const validation = validateCircuitGraph(nodes, edges);
  if (!validation.valid) {
    return { supported: false, reason: 'Fix circuit errors before generating truth table.', inputHeaders: [], outputHeaders: [], rows: [] };
  }

  const seqNodes = nodes.filter((n) => n.data.componentType === 'DFF' || n.data.componentType === 'REGISTER');
  const clkSwitchIds = new Set<string>();
  for (const e of edges) {
    const tgt = nodes.find((n) => n.id === e.target);
    if (tgt && (tgt.data.componentType === 'DFF' || tgt.data.componentType === 'REGISTER') && (e.targetHandle || 'd') === 'clk') {
      const src = nodes.find((n) => n.id === e.source);
      if (src?.data.componentType === 'INPUT_SWITCH') clkSwitchIds.add(src.id);
    }
  }

  const rawSwitches = nodes.filter((n) => n.data.componentType === 'INPUT_SWITCH');
  const inputNodes = seqNodes.length > 0 ? rawSwitches.filter((n) => !clkSwitchIds.has(n.id)) : rawSwitches;
  let outputNodes = nodes.filter((n) => n.data.componentType === 'LED' || n.data.componentType === 'OUTPUT_DISPLAY');

  // If circuit has terminal logic/seq blocks without LED/Display, still surface those outputs in truth table
  const hasExplicitOutputs = outputNodes.length > 0;
  if (!hasExplicitOutputs && seqNodes.length === 0) {
    const outgoingSources = new Set(edges.map((e) => e.source));
    outputNodes = nodes.filter(
      (n) =>
        !['INPUT_SWITCH', 'CLOCK', 'CONST_ZERO', 'CONST_ONE'].includes(n.data.componentType) &&
        !outgoingSources.has(n.id),
    );
  }

  // Case A: Combinational circuit (no DFF/REGISTER elements; an unwired idle CLOCK doesn't block truth table)
  if (seqNodes.length === 0) {
    if (inputNodes.length === 0 || outputNodes.length === 0) {
      return { supported: false, reason: 'Add at least one Binary Input and one LED / Output Display.', inputHeaders: [], outputHeaders: [], rows: [] };
    }
    const maxBits = Math.min(inputNodes.length, 6);
    const total = 1 << maxBits;
    const rows: Array<{ inputs: string[]; outputs: string[] }> = [];
    for (let mask = 0; mask < total; mask++) {
      const combo: string[] = [];
      const clonedNodes = nodes.map((n) => {
        const idx = inputNodes.findIndex((inp) => inp.id === n.id);
        if (idx === -1) return n;
        const bit: LogicValue =
          idx < maxBits ? (((mask >> (maxBits - 1 - idx)) & 1) === 1 ? '1' : '0') : (n.data.value === '1' ? '1' : '0');
        combo[idx] = bit;
        return { ...n, data: { ...n.data, value: bit } };
      });
      const sim = runVisualCircuitSimulation(clonedNodes, edges, 1);
      const outs = outputNodes.map((o) => {
        const pinOut = sim.nodePinOutputs[o.id];
        return String(pinOut?.value ?? pinOut?.out ?? 'x');
      });
      rows.push({ inputs: combo, outputs: outs });
    }
    return {
      supported: true,
      mode: 'combinational',
      note: inputNodes.length > 6 ? `Showing first 64 combinations (holding inputs 7..${inputNodes.length} constant).` : undefined,
      inputHeaders: inputNodes.map((n) => n.data.label),
      outputHeaders: outputNodes.map((n) => n.data.label),
      rows,
    };
  }

  // Case B: Sequential characteristic / state-transition table across one rising edge (CLK ↑)
  const dffNodes = seqNodes.filter((n) => n.data.componentType === 'DFF');
  const regNodes = seqNodes.filter((n) => n.data.componentType === 'REGISTER');
  const regSamples = inputNodes.length <= 3 ? ['0000', '0001', '0101', '1111'] : ['0000', '0001'];

  // Build input combinations (cap non-clock switches at 4 for clean <= 64-row state tables)
  const activeInputs = inputNodes.slice(0, 4);
  const inputCombos: string[][] = [];
  const totalIn = 1 << activeInputs.length;
  for (let m = 0; m < totalIn; m++) {
    const row: string[] = [];
    for (let i = 0; i < inputNodes.length; i++) {
      row.push(i < activeInputs.length ? (((m >> (activeInputs.length - 1 - i)) & 1) === 1 ? '1' : '0') : (inputNodes[i].data.value === '1' ? '1' : '0'));
    }
    inputCombos.push(row);
  }

  // Build present-state combinations across DFFs (up to 3 DFFs full binary) & REGISTERs
  const stateCombos: Array<{
    stateCols: string[];
    seqInitial: Record<string, Record<string, LogicValue>>;
  }> = [];

  if (dffNodes.length <= 3 && regNodes.length === 0) {
    const totalSt = 1 << dffNodes.length;
    for (let sm = 0; sm < totalSt; sm++) {
      const cols: string[] = [];
      const seqInitial: Record<string, Record<string, LogicValue>> = {};
      dffNodes.forEach((d, di) => {
        const bit: LogicValue = ((sm >> (dffNodes.length - 1 - di)) & 1) === 1 ? '1' : '0';
        cols.push(bit);
        seqInitial[d.id] = { q: bit, qn: bit === '1' ? '0' : '1' };
      });
      stateCombos.push({ stateCols: cols, seqInitial });
    }
  } else {
    const sampleSource = regSamples.slice(0, regNodes.length > 0 ? regSamples.length : 2);
    for (const sampleBus of sampleSource) {
      const cols: string[] = [];
      const seqInitial: Record<string, Record<string, LogicValue>> = {};
      dffNodes.forEach((d) => {
        const bit: LogicValue = sampleBus[3] === '1' ? '1' : '0';
        cols.push(bit);
        seqInitial[d.id] = { q: bit, qn: bit === '1' ? '0' : '1' };
      });
      regNodes.forEach((r) => {
        cols.push(sampleBus);
        seqInitial[r.id] = {
          q3: (sampleBus[0] as LogicValue) || '0',
          q2: (sampleBus[1] as LogicValue) || '0',
          q1: (sampleBus[2] as LogicValue) || '0',
          q0: (sampleBus[3] as LogicValue) || '0',
        };
      });
      stateCombos.push({ stateCols: cols, seqInitial });
    }
  }

  const rows: Array<{ inputs: string[]; outputs: string[] }> = [];
  const prevClkInit: Record<string, LogicValue> = {};
  seqNodes.forEach((sn) => {
    prevClkInit[sn.id] = '0';
  });

  for (const inVals of inputCombos) {
    for (const stCombo of stateCombos) {
      if (rows.length >= 64) break;
      const clonedNodes = nodes.map((n) => {
        if (n.data.componentType === 'CLOCK') {
          // Force period=2 so tick=1 evaluates as rising edge (0 -> 1)
          return { ...n, data: { ...n.data, period: 2 } };
        }
        if (clkSwitchIds.has(n.id)) {
          return { ...n, data: { ...n.data, value: '1' as LogicValue } };
        }
        const idx = inputNodes.findIndex((inp) => inp.id === n.id);
        if (idx !== -1) {
          return { ...n, data: { ...n.data, value: (inVals[idx] as LogicValue) || '0' } };
        }
        return n;
      });

      const sim = runVisualCircuitSimulation(clonedNodes, edges, 1, stCombo.seqInitial, prevClkInit, 1);
      const nextStateCols = [
        ...dffNodes.map((d) => String(sim.nodePinOutputs[d.id]?.q ?? 'x')),
        ...regNodes.map((r) => [3, 2, 1, 0].map((i) => String(sim.nodePinOutputs[r.id]?.[`q${i}`] ?? '0')).join('')),
      ];
      const extOutCols = outputNodes.map((o) => String(sim.nodePinOutputs[o.id]?.value ?? 'x'));
      rows.push({
        inputs: ['↑', ...inVals, ...stCombo.stateCols],
        outputs: [...nextStateCols, ...extOutCols],
      });
    }
    if (rows.length >= 64) break;
  }

  return {
    supported: true,
    mode: 'sequential',
    note: `Sequential state-transition truth table across rising clock edge (CLK ↑)${inputNodes.length > 4 || regNodes.length > 0 ? '; sampled states shown (max 64 rows).' : '.'}`,
    inputHeaders: [
      'CLK',
      ...inputNodes.map((n) => n.data.label),
      ...dffNodes.map((d) => `${d.data.label}(t)`),
      ...regNodes.map((r) => `${r.data.label}(t)`),
    ],
    outputHeaders: [
      ...dffNodes.map((d) => `${d.data.label}(t+1)`),
      ...regNodes.map((r) => `${r.data.label}(t+1)`),
      ...outputNodes.map((o) => o.data.label),
    ],
    rows,
  };
}

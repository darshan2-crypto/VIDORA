import type { Edge } from '@xyflow/react';
import { COMPONENT_SPECS, type CircuitNode, type ComponentType } from '@/engines/visual/circuitEngine';

export interface ParsedCircuitResult {
  valid: boolean;
  moduleName: string;
  nodes: CircuitNode[];
  edges: Edge[];
  summary: string;
  warnings: string[];
}

interface PortDecl {
  dir: 'input' | 'output' | 'inout';
  name: string;
  width: number;
  msb: number;
  lsb: number;
}

interface ExprAst {
  kind: 'ident' | 'const' | 'unary' | 'binary' | 'ternary' | 'concat';
  name?: string;
  bitVal?: '0' | '1';
  op?: string;
  arg?: ExprAst;
  left?: ExprAst;
  right?: ExprAst;
  cond?: ExprAst;
  thenExpr?: ExprAst;
  elseExpr?: ExprAst;
  items?: ExprAst[];
}

interface PinRef {
  nodeId: string;
  handle: string;
  layer: number;
}

function stripVerilogComments(code: string): string {
  return (code || '')
    .replace(/\/\/[^\r\n]*/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '');
}

function parseWidthSpec(spec: string | undefined): { width: number; msb: number; lsb: number } {
  if (!spec) return { width: 1, msb: 0, lsb: 0 };
  const m = spec.match(/\[\s*(\d+)\s*:\s*(\d+)\s*\]/);
  if (!m) return { width: 1, msb: 0, lsb: 0 };
  const a = Number.parseInt(m[1], 10);
  const b = Number.parseInt(m[2], 10);
  return { width: Math.abs(a - b) + 1, msb: a, lsb: b };
}

function extractModulePorts(cleanCode: string): { moduleName: string; ports: PortDecl[]; bodyStart: number } | null {
  const modMatch = cleanCode.match(/\bmodule\s+([a-zA-Z_]\w*)\s*(?:#\s*\([\s\S]*?\)\s*)?\(([\s\S]*?)\)\s*;/);
  if (!modMatch) return null;
  const moduleName = modMatch[1];
  const rawPorts = modMatch[2] || '';
  const bodyStart = (modMatch.index ?? 0) + modMatch[0].length;
  const ports: PortDecl[] = [];

  let curDir: 'input' | 'output' | 'inout' = 'input';
  let curWidth = { width: 1, msb: 0, lsb: 0 };

  for (const part of rawPorts.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const ansi = trimmed.match(/\b(input|output|inout)\b\s*(?:(?:wire|reg|logic)\s+)?(?:signed\s+)?(\[[^\]]+\]\s*)?([a-zA-Z_]\w*)$/);
    if (ansi) {
      curDir = ansi[1] as 'input' | 'output' | 'inout';
      curWidth = parseWidthSpec(ansi[2]);
      ports.push({ dir: curDir, name: ansi[3], ...curWidth });
    } else if (/\b(input|output|inout)\b/.test(rawPorts)) {
      const idM = trimmed.match(/([a-zA-Z_]\w*)$/);
      if (idM) {
        ports.push({ dir: curDir, name: idM[1], ...curWidth });
      }
    } else {
      // Verilog-1995 positional port name: look up declaration in module body
      const idM = trimmed.match(/([a-zA-Z_]\w*)$/);
      if (idM) {
        const pname = idM[1];
        const bodySlice = cleanCode.slice(bodyStart);
        const bodyDecl = bodySlice.match(
          new RegExp(`\\b(input|output|inout)\\b\\s*(?:(?:wire|reg|logic)\\s+)?(?:signed\\s+)?(\\[[^\\]]+\\]\\s*)?[^;]*\\b${pname}\\b`),
        );
        if (bodyDecl) {
          const w = parseWidthSpec(bodyDecl[2]);
          ports.push({ dir: bodyDecl[1] as 'input' | 'output' | 'inout', name: pname, ...w });
        }
      }
    }
  }
  return { moduleName, ports, bodyStart };
}

// Tokenizer & recursive-descent parser for Verilog combinational boolean/ternary expressions
type Token = { type: 'id' | 'num' | 'op' | 'punct'; value: string };

function tokenizeExpr(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    const two = expr.slice(i, i + 2);
    const three = expr.slice(i, i + 3);
    if (three === '===' || three === '!==') {
      tokens.push({ type: 'op', value: three });
      i += 3;
      continue;
    }
    if (['&&', '||', '==', '!=', '<=', '>=', '<<', '>>', '~&', '~|', '~^', '^~'].includes(two)) {
      tokens.push({ type: 'op', value: two });
      i += 2;
      continue;
    }
    if (['~', '!', '&', '|', '^', '+', '-', '*', '?', ':'].includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    if (['(', ')', '[', ']', '{', '}', ','].includes(ch)) {
      tokens.push({ type: 'punct', value: ch });
      i++;
      continue;
    }
    // Verilog numeric literal e.g. 4'b0001, 1'b0, 1'd1, 8'hFF, 0, 1
    const numM = expr.slice(i).match(/^(?:\d+\s*'\s*[bBdDhHoO][0-9a-fA-FxXzZ_]+|\d+)/);
    if (numM) {
      tokens.push({ type: 'num', value: numM[0].replace(/\s+/g, '') });
      i += numM[0].length;
      continue;
    }
    // Identifier optionally with bit/slice index foo[0] or d[sel]
    const idM = expr.slice(i).match(/^[a-zA-Z_]\w*(?:\s*\[[^\]]+\])?/);
    if (idM) {
      tokens.push({ type: 'id', value: idM[0].replace(/\s+/g, '') });
      i += idM[0].length;
      continue;
    }
    i++;
  }
  return tokens;
}

function parseExprAst(rawExpr: string): ExprAst | null {
  const tokens = tokenizeExpr(rawExpr.trim());
  if (tokens.length === 0) return null;
  let pos = 0;

  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  const parseTernary = (): ExprAst | null => {
    const cond = parseOr();
    if (!cond) return null;
    if (peek()?.type === 'op' && peek()?.value === '?') {
      consume();
      const thenExpr = parseTernary();
      if (peek()?.type === 'op' && peek()?.value === ':') consume();
      const elseExpr = parseTernary();
      if (thenExpr && elseExpr) {
        return { kind: 'ternary', cond, thenExpr, elseExpr };
      }
    }
    return cond;
  };

  const parseOr = (): ExprAst | null => {
    let left = parseXor();
    while (left && peek()?.type === 'op' && ['|', '||', '~|'].includes(peek()!.value)) {
      const op = consume().value;
      const right = parseXor();
      if (!right) break;
      left = { kind: 'binary', op, left, right };
    }
    return left;
  };

  const parseXor = (): ExprAst | null => {
    let left = parseAnd();
    while (left && peek()?.type === 'op' && ['^', '~^', '^~', '==', '!=', '===', '!==', '<', '>', '<=', '>='].includes(peek()!.value)) {
      const op = consume().value;
      const right = parseAnd();
      if (!right) break;
      left = { kind: 'binary', op, left, right };
    }
    return left;
  };

  const parseAnd = (): ExprAst | null => {
    let left = parseAdd();
    while (left && peek()?.type === 'op' && ['&', '&&', '~&'].includes(peek()!.value)) {
      const op = consume().value;
      const right = parseAdd();
      if (!right) break;
      left = { kind: 'binary', op, left, right };
    }
    return left;
  };

  const parseAdd = (): ExprAst | null => {
    let left = parseUnary();
    while (left && peek()?.type === 'op' && ['+', '-', '<<', '>>'].includes(peek()!.value)) {
      const op = consume().value;
      const right = parseUnary();
      if (!right) break;
      left = { kind: 'binary', op, left, right };
    }
    return left;
  };

  const parseUnary = (): ExprAst | null => {
    if (peek()?.type === 'op' && ['~', '!', '&', '|', '^'].includes(peek()!.value)) {
      const op = consume().value;
      const arg = parseUnary();
      if (!arg) return null;
      // Recognize negated gate forms: ~(a & b) -> NAND, ~(a | b) -> NOR, ~(a ^ b) -> XNOR
      if ((op === '~' || op === '!') && arg.kind === 'binary') {
        if (arg.op === '&' || arg.op === '&&') return { kind: 'binary', op: '~&', left: arg.left, right: arg.right };
        if (arg.op === '|' || arg.op === '||') return { kind: 'binary', op: '~|', left: arg.left, right: arg.right };
        if (arg.op === '^') return { kind: 'binary', op: '~^', left: arg.left, right: arg.right };
      }
      return { kind: 'unary', op, arg };
    }
    return parsePrimary();
  };

  const parsePrimary = (): ExprAst | null => {
    const tk = peek();
    if (!tk) return null;
    if (tk.type === 'punct' && tk.value === '(') {
      consume();
      const inner = parseTernary();
      if (peek()?.type === 'punct' && peek()?.value === ')') consume();
      return inner;
    }
    if (tk.type === 'punct' && tk.value === '{') {
      consume();
      const items: ExprAst[] = [];
      while (peek() && !(peek()!.type === 'punct' && peek()!.value === '}')) {
        const it = parseTernary();
        if (it) items.push(it);
        if (peek()?.type === 'punct' && peek()?.value === ',') consume();
        else break;
      }
      if (peek()?.type === 'punct' && peek()?.value === '}') consume();
      return { kind: 'concat', items };
    }
    if (tk.type === 'num') {
      consume();
      const clean = tk.value.toLowerCase();
      const ones = clean.endsWith('1') && !/[2-9a-f]/.test(clean.split("'").pop() || '');
      const isNonZero = /[1-9a-f]/.test((clean.split("'").pop() || clean));
      return { kind: 'const', name: tk.value, bitVal: ones || isNonZero ? '1' : '0' };
    }
    if (tk.type === 'id') {
      consume();
      return { kind: 'ident', name: tk.value };
    }
    return null;
  };

  return parseTernary();
}

export function parseVerilogToCircuit(verilogCode: string): ParsedCircuitResult {
  const clean = stripVerilogComments(verilogCode);
  const sig = extractModulePorts(clean);
  if (!sig) {
    return {
      valid: false,
      moduleName: 'unknown',
      nodes: [],
      edges: [],
      summary: 'No synthesizable Verilog module declaration found.',
      warnings: ['Define a module header such as `module top(input wire a, output wire y);`.'],
    };
  }

  const body = clean.slice(sig.bodyStart);
  const nodes: CircuitNode[] = [];
  const edges: Edge[] = [];
  const warnings: string[] = [];
  const signalPins = new Map<string, PinRef>();
  const drivenHandles = new Set<string>();
  let idCounter = 1;
  const nextId = (prefix: string) => `${prefix}_${idCounter++}`;

  const addNode = (componentType: ComponentType, label: string, layer: number, extra: Partial<CircuitNode['data']> = {}): string => {
    const id = nextId(componentType.toLowerCase());
    nodes.push({
      id,
      type: 'circuitNode',
      position: { x: 60 + layer * 220, y: 60 }, // final y laid out topologically below
      data: { label, componentType, ...extra },
      __layer: layer,
    } as CircuitNode & { __layer: number });
    return id;
  };

  const wire = (src: PinRef, targetId: string, targetHandle: string) => {
    const key = `${targetId}::${targetHandle}`;
    if (drivenHandles.has(key)) return;
    drivenHandles.add(key);
    edges.push({
      id: nextId('e'),
      source: src.nodeId,
      sourceHandle: src.handle,
      target: targetId,
      targetHandle,
    });
  };

  const constCache = new Map<'0' | '1', PinRef>();
  const getConstPin = (val: '0' | '1'): PinRef => {
    const hit = constCache.get(val);
    if (hit) return hit;
    const id = addNode(val === '1' ? 'CONST_ONE' : 'CONST_ZERO', val === '1' ? 'CONST_1' : 'CONST_0', 0);
    const pin = { nodeId: id, handle: 'out', layer: 0 };
    constCache.set(val, pin);
    return pin;
  };

  const getOrCreateInput = (rawName: string): PinRef => {
    const existing = signalPins.get(rawName);
    if (existing) return existing;
    const baseName = rawName.replace(/\[.*$/, '');
    const basePin = signalPins.get(baseName);
    if (basePin) return basePin;

    const isClk = /^(clk|clock|sclk)/i.test(baseName);
    const id = isClk
      ? addNode('CLOCK', baseName.toUpperCase(), 0, { period: 2 })
      : addNode('INPUT_SWITCH', rawName.toUpperCase(), 0, { value: '0' });
    const pin = { nodeId: id, handle: 'out', layer: 0 };
    signalPins.set(rawName, pin);
    return pin;
  };

  // Pre-seed declared inputs (expand up to 4 bits for small vectors if bit-indexed in code)
  const portByName = new Map(sig.ports.map((p) => [p.name, p]));
  for (const p of sig.ports) {
    if (p.dir !== 'input') continue;
    if (p.width > 1 && p.width <= 4) {
      const bitUsed = new RegExp(`\\b${p.name}\\s*\\[\\s*\\d+\\s*\\]`).test(body);
      if (bitUsed) {
        for (let b = 0; b < p.width; b++) {
          getOrCreateInput(`${p.name}[${b}]`);
        }
        const firstBit = signalPins.get(`${p.name}[0]`);
        if (firstBit) signalPins.set(p.name, firstBit);
        continue;
      }
    }
    getOrCreateInput(p.name);
  }

  // Lower AST recursively into visual ComponentType nodes (with common-subexpression reuse)
  const exprCache = new Map<string, PinRef>();
  const exprKey = (ast: ExprAst | null): string => {
    if (!ast) return '0';
    if (ast.kind === 'const') return `C:${ast.bitVal}`;
    if (ast.kind === 'ident') return `I:${ast.name}`;
    if (ast.kind === 'unary') return `U:${ast.op}(${exprKey(ast.arg || null)})`;
    if (ast.kind === 'binary') return `B:${ast.op}(${exprKey(ast.left || null)},${exprKey(ast.right || null)})`;
    if (ast.kind === 'ternary') return `T(${exprKey(ast.cond || null)}?${exprKey(ast.thenExpr || null)}:${exprKey(ast.elseExpr || null)})`;
    return `K:${(ast.items || []).map((x) => exprKey(x)).join(',')}`;
  };

  const lowerExpr = (ast: ExprAst | null): PinRef => {
    if (!ast) return getConstPin('0');
    const cKey = exprKey(ast);
    const cached = exprCache.get(cKey);
    if (cached) return cached;

    let outPin: PinRef;
    if (ast.kind === 'const') {
      outPin = getConstPin(ast.bitVal || '0');
    } else if (ast.kind === 'ident') {
      const nm = ast.name || 'sig';
      // Special indexed mux pattern d[sel] where d is 4-bit input & sel is 2-bit select
      const dynIdx = nm.match(/^([a-zA-Z_]\w*)\[([a-zA-Z_]\w*)\]$/);
      if (dynIdx) {
        const arr = dynIdx[1];
        const sel = dynIdx[2];
        const arrPort = portByName.get(arr);
        if (arrPort && arrPort.width === 4) {
          const d0 = getOrCreateInput(`${arr}[0]`);
          const d1 = getOrCreateInput(`${arr}[1]`);
          const d2 = getOrCreateInput(`${arr}[2]`);
          const d3 = getOrCreateInput(`${arr}[3]`);
          const s0 = getOrCreateInput(`${sel}[0]`);
          const s1 = getOrCreateInput(`${sel}[1]`);
          const layer = Math.max(d0.layer, d1.layer, d2.layer, d3.layer, s0.layer, s1.layer) + 1;
          const mId = addNode('MUX', 'MUX4', layer);
          wire(d0, mId, 'i0');
          wire(d1, mId, 'i1');
          wire(d2, mId, 'i2');
          wire(d3, mId, 'i3');
          wire(s0, mId, 's0');
          wire(s1, mId, 's1');
          outPin = { nodeId: mId, handle: 'out', layer };
          exprCache.set(cKey, outPin);
          return outPin;
        }
      }
      outPin = getOrCreateInput(nm);
    } else if (ast.kind === 'unary') {
      const src = lowerExpr(ast.arg || null);
      if (ast.op === '~' || ast.op === '!') {
        const layer = src.layer + 1;
        const nId = addNode('NOT', 'NOT', layer);
        wire(src, nId, 'a');
        outPin = { nodeId: nId, handle: 'out', layer };
      } else {
        outPin = src;
      }
    } else if (ast.kind === 'ternary') {
      const cPin = lowerExpr(ast.cond || null);
      const tPin = lowerExpr(ast.thenExpr || null);
      const ePin = lowerExpr(ast.elseExpr || null);
      const layer = Math.max(cPin.layer, tPin.layer, ePin.layer) + 1;
      const muxId = addNode('MUX2', 'MUX2', layer);
      wire(ePin, muxId, 'i0');
      wire(tPin, muxId, 'i1');
      wire(cPin, muxId, 's0');
      outPin = { nodeId: muxId, handle: 'out', layer };
    } else if (ast.kind === 'binary') {
      const lPin = lowerExpr(ast.left || null);
      const rPin = lowerExpr(ast.right || null);
      const layer = Math.max(lPin.layer, rPin.layer) + 1;
      const op = ast.op || '&';
      let gType: ComponentType = 'AND';
      if (op === '&' || op === '&&') gType = 'AND';
      else if (op === '|'|| op === '||') gType = 'OR';
      else if (op === '^') gType = 'XOR';
      else if (op === '~&') gType = 'NAND';
      else if (op === '~|') gType = 'NOR';
      else if (op === '~^' || op === '^~' || op === '==' || op === '===') gType = 'XNOR';
      else if (op === '!=' || op === '!==') gType = 'XOR';
      else gType = 'XOR'; // fallback combinational operator

      const gId = addNode(gType, gType, layer);
      wire(lPin, gId, 'a');
      wire(rPin, gId, 'b');
      outPin = { nodeId: gId, handle: 'out', layer };
    } else if (ast.kind === 'concat' && ast.items && ast.items.length > 0) {
      outPin = lowerExpr(ast.items[ast.items.length - 1]);
    } else {
      outPin = getConstPin('0');
    }

    exprCache.set(cKey, outPin);
    return outPin;
  };

  // Track finalized signal driver pins for module outputs / internal wires
  const drivenSignals = new Map<string, PinRef>();
  const registerDriver = (sigName: string, pin: PinRef) => {
    signalPins.set(sigName, pin);
    drivenSignals.set(sigName, pin);
  };

  // 1. Parse continuous `assign` statements & adder concatenations `{cout, sum} = a + b (+ cin);`
  const assignRe = /\bassign\s+([^=;]+?)\s*=\s*([^;]+);/g;
  for (const am of body.matchAll(assignRe)) {
    const lhsRaw = am[1].trim();
    const rhsRaw = am[2].trim();

    // Detect `{cout, sum} = a + b + cin;` or `{carry, sum} = a + b;`
    const concatM = lhsRaw.match(/^\{\s*([a-zA-Z_]\w*)\s*,\s*([a-zA-Z_]\w*)\s*\}$/);
    const addTerms = rhsRaw.split('+').map((s) => s.trim());
    if (concatM && addTerms.length >= 2 && addTerms.length <= 3) {
      const carryName = concatM[1];
      const sumName = concatM[2];
      if (addTerms.length === 2) {
        registerDriver(sumName, lowerExpr(parseExprAst(`(${addTerms[0]}) ^ (${addTerms[1]})`)));
        registerDriver(carryName, lowerExpr(parseExprAst(`(${addTerms[0]}) & (${addTerms[1]})`)));
      } else {
        const [a, b, c] = addTerms;
        registerDriver(sumName, lowerExpr(parseExprAst(`(${a}) ^ (${b}) ^ (${c})`)));
        registerDriver(carryName, lowerExpr(parseExprAst(`((${a}) & (${b})) | ((${c}) & ((${a}) ^ (${b})))`)));
      }
      continue;
    }

    const lhsName = lhsRaw.replace(/\[[^\]]+\]/, '').trim();
    registerDriver(lhsName, lowerExpr(parseExprAst(rhsRaw)));
  }

  // 2. Parse gate-level primitives e.g. `and u1(y, a, b);`, `not u2(yb, y);`
  const primRe = /^\s*(and|or|not|nand|nor|xor|xnor)\s+(?:[a-zA-Z_]\w*\s*)?\(\s*([^)]+)\s*\)\s*;/gm;
  for (const pm of body.matchAll(primRe)) {
    const gKind = pm[1].toUpperCase() as ComponentType;
    const args = pm[2].split(',').map((s) => s.trim()).filter(Boolean);
    if (args.length < 2) continue;
    const outSig = args[0];
    const inPins = args.slice(1).map((s) => getOrCreateInput(s));
    const layer = Math.max(...inPins.map((p) => p.layer)) + 1;
    const gId = addNode(gKind, gKind, layer);
    if (gKind === 'NOT') {
      wire(inPins[0], gId, 'a');
    } else {
      wire(inPins[0], gId, 'a');
      wire(inPins[1] || inPins[0], gId, 'b');
    }
    registerDriver(outSig, { nodeId: gId, handle: 'out', layer });
  }

  // 3. Parse combinational `always @(*)` / `always_comb` blocks
  const alwaysBlocks = [...body.matchAll(/\balways(?:_comb|_ff|_latch)?\s*(?:@\s*(?:\(([^)]*)\)|\*))?\s*([\s\S]*?)(?=\balways\b|\binitial\b|\bendmodule\b|$)/g)];
  for (const blkM of alwaysBlocks) {
    const sens = (blkM[1] || '').trim();
    const blkBody = blkM[2] || '';
    const isSeq = /\b(?:posedge|negedge)\b/.test(sens);

    if (!isSeq) {
      // Check decoder shift pattern e.g. `y = en ? (4'b0001 << a) : 4'b0000;`
      const decM = blkBody.match(/([a-zA-Z_]\w*)\s*(?:<=|=)\s*([a-zA-Z_]\w*)\s*\?\s*\(\s*4'b0*1\s*<<\s*([a-zA-Z_]\w*)\s*\)\s*:\s*4'b0+/i);
      if (decM) {
        const [, outSig, enSig, addrSig] = decM;
        const a0 = getOrCreateInput(`${addrSig}[0]`);
        const a1 = getOrCreateInput(`${addrSig}[1]`);
        const en = getOrCreateInput(enSig);
        const layer = Math.max(a0.layer, a1.layer, en.layer) + 1;
        const decId = addNode('DECODER', 'DEC2_4', layer);
        wire(a0, decId, 'a0');
        wire(a1, decId, 'a1');
        wire(en, decId, 'en');
        const outP = portByName.get(outSig);
        const dispId = addNode('OUTPUT_DISPLAY', outSig.toUpperCase(), layer + 1);
        wire({ nodeId: decId, handle: 'y0', layer }, dispId, 'in0');
        wire({ nodeId: decId, handle: 'y1', layer }, dispId, 'in1');
        wire({ nodeId: decId, handle: 'y2', layer }, dispId, 'in2');
        wire({ nodeId: decId, handle: 'y3', layer }, dispId, 'in3');
        if (outP) registerDriver(`__handled__${outSig}`, { nodeId: dispId, handle: 'in0', layer: layer + 1 });
        continue;
      }

      // Check priority encoder `if (req[3]) ... else if (req[2]) ...`
      const encM = blkBody.match(/valid\s*=\s*\|\s*([a-zA-Z_]\w*)/);
      if (encM && blkBody.includes(`${encM[1]}[3]`)) {
        const reqSig = encM[1];
        const i0 = getOrCreateInput(`${reqSig}[0]`);
        const i1 = getOrCreateInput(`${reqSig}[1]`);
        const i2 = getOrCreateInput(`${reqSig}[2]`);
        const i3 = getOrCreateInput(`${reqSig}[3]`);
        const layer = Math.max(i0.layer, i1.layer, i2.layer, i3.layer) + 1;
        const encId = addNode('ENCODER', 'ENC4_2', layer);
        wire(i0, encId, 'i0');
        wire(i1, encId, 'i1');
        wire(i2, encId, 'i2');
        wire(i3, encId, 'i3');
        registerDriver('valid', { nodeId: encId, handle: 'valid', layer });
        continue;
      }

      // Check `if (cond) y = t_expr; else y = f_expr;` inside combinational block
      const ifElseM = blkBody.match(/if\s*\(([^)]+)\)\s*([a-zA-Z_]\w*)\s*=\s*([^;]+);\s*else\s*\2\s*=\s*([^;]+);/);
      if (ifElseM) {
        const [, condExpr, outSig, thenStr, elseStr] = ifElseM;
        const pin = lowerExpr(parseExprAst(`(${condExpr}) ? (${thenStr}) : (${elseStr})`));
        registerDriver(outSig, pin);
        continue;
      }

      // General combinational assignments `sig = expr;` (last non-trivial RHS wins if not already driven)
      const combAsns = [...blkBody.matchAll(/([a-zA-Z_]\w*)\s*=\s*([^;{}\n]+);/g)];
      for (const ca of combAsns) {
        const target = ca[1];
        const rhs = ca[2].trim();
        if (['integer', 'localparam', 'parameter', 'for'].includes(target)) continue;
        if (rhs === target) continue;
        if (/^4'b0+$|^1'b0$|^2'd0$/.test(rhs) && drivenSignals.has(target)) continue;
        registerDriver(target, lowerExpr(parseExprAst(rhs)));
      }
      continue;
    }

    // 4. Sequential `always @(posedge clk ...)` -> DFF (1-bit) or 4-Bit REGISTER (multi-bit)
    const clkM = sens.match(/\b(?:pos|neg)edge\s+([a-zA-Z_]\w*)/);
    const clkName = clkM ? clkM[1] : 'clk';
    const clkPin = getOrCreateInput(clkName);

    const rstNegM = blkBody.match(/if\s*\(\s*!\s*([a-zA-Z_]\w*)\s*\)/);
    const rstPosM = blkBody.match(/if\s*\(\s*([a-zA-Z_]\w*)\s*\)/);
    let rstPin: PinRef | null = null;
    if (rstNegM) {
      const rRaw = getOrCreateInput(rstNegM[1]);
      const invId = addNode('NOT', `INV_${rstNegM[1].toUpperCase()}`, rRaw.layer + 1);
      wire(rRaw, invId, 'a');
      rstPin = { nodeId: invId, handle: 'out', layer: rRaw.layer + 1 };
    } else if (rstPosM && /rst|reset|clr/i.test(rstPosM[1])) {
      rstPin = getOrCreateInput(rstPosM[1]);
    }

    // Collect non-blocking LHS targets inside sequential block
    const seqAssigns = [...blkBody.matchAll(/([a-zA-Z_]\w*)\s*<=\s*([^;]+);/g)];
    const targetsMap = new Map<string, string[]>();
    for (const sa of seqAssigns) {
      const tgt = sa[1];
      const rhs = sa[2].trim();
      const arr = targetsMap.get(tgt) || [];
      arr.push(rhs);
      targetsMap.set(tgt, arr);
    }

    for (const [tgt, rhss] of targetsMap.entries()) {
      const outPort = portByName.get(tgt);
      const nonZeroRhs = rhss.filter((r) => !/^(?:0|1'b0|\d+'[bdh]0+)$/i.test(r));
      const primaryRhs = nonZeroRhs[nonZeroRhs.length - 1] || rhss[rhss.length - 1];
      if (!primaryRhs) continue;

      if (outPort && outPort.width > 1) {
        // Multi-bit sequential output (e.g. counter4, shift_reg4, fsm state) -> 4-Bit REGISTER
        const enMatch = blkBody.match(/else\s+if\s*\(\s*([a-zA-Z_]\w*)\s*\)/);
        const enPin = enMatch ? getOrCreateInput(enMatch[1]) : getConstPin('1');
        const shiftLeftMatch = primaryRhs.match(/^\{\s*\w+\[[^\]]+\]\s*,\s*([a-zA-Z_]\w*)\s*\}$/);
        const shiftRightMatch = primaryRhs.match(/^\{\s*([a-zA-Z_]\w*)\s*,\s*\w+\[[^\]]+\]\s*\}$/);
        const layer = Math.max(clkPin.layer, rstPin?.layer ?? 0, enPin.layer) + 3;
        const gateL1 = Math.max(1, layer - 2);
        const gateL2 = Math.max(2, layer - 1);
        const regId = addNode('REGISTER', tgt.toUpperCase(), layer);
        wire(clkPin, regId, 'clk');
        wire(enPin, regId, 'en');
        if (rstPin) wire(rstPin, regId, 'rst');
        else wire(getConstPin('0'), regId, 'rst');

        if (shiftLeftMatch) {
          const dinPin = getOrCreateInput(shiftLeftMatch[1]);
          wire(dinPin, regId, 'd0');
          wire({ nodeId: regId, handle: 'q0', layer }, regId, 'd1');
          wire({ nodeId: regId, handle: 'q1', layer }, regId, 'd2');
          wire({ nodeId: regId, handle: 'q2', layer }, regId, 'd3');
        } else if (shiftRightMatch) {
          const dinPin = getOrCreateInput(shiftRightMatch[1]);
          wire(dinPin, regId, 'd3');
          wire({ nodeId: regId, handle: 'q3', layer }, regId, 'd2');
          wire({ nodeId: regId, handle: 'q2', layer }, regId, 'd1');
          wire({ nodeId: regId, handle: 'q1', layer }, regId, 'd0');
        } else {
          const dinPort = portByName.get(primaryRhs);
          if (dinPort && dinPort.width >= 4) {
            wire(getOrCreateInput(`${primaryRhs}[0]`), regId, 'd0');
            wire(getOrCreateInput(`${primaryRhs}[1]`), regId, 'd1');
            wire(getOrCreateInput(`${primaryRhs}[2]`), regId, 'd2');
            wire(getOrCreateInput(`${primaryRhs}[3]`), regId, 'd3');
          } else if (new RegExp(`\\b${tgt}\\s*-\\s*(?:\\d+'[bdh])?0*1\\b`, 'i').test(primaryRhs)) {
            // Full 4-bit ripple-borrow decrementer (-1): d0=~q0, d1=q1^~q0, b1=~q1&~q0, d2=q2^b1, b2=~q2&b1, d3=q3^b2
            const inv0 = addNode('NOT', 'DEC_BIT0', gateL1);
            wire({ nodeId: regId, handle: 'q0', layer }, inv0, 'a');
            wire({ nodeId: inv0, handle: 'out', layer: gateL1 }, regId, 'd0');

            const xor1 = addNode('XOR', 'DEC_BIT1', gateL1);
            wire({ nodeId: regId, handle: 'q1', layer }, xor1, 'a');
            wire({ nodeId: inv0, handle: 'out', layer: gateL1 }, xor1, 'b');
            wire({ nodeId: xor1, handle: 'out', layer: gateL1 }, regId, 'd1');

            const invq1 = addNode('NOT', 'DEC_INV_Q1', gateL1);
            wire({ nodeId: regId, handle: 'q1', layer }, invq1, 'a');
            const and1 = addNode('AND', 'BORROW_1', gateL2);
            wire({ nodeId: invq1, handle: 'out', layer: gateL1 }, and1, 'a');
            wire({ nodeId: inv0, handle: 'out', layer: gateL1 }, and1, 'b');

            const xor2 = addNode('XOR', 'DEC_BIT2', gateL2);
            wire({ nodeId: regId, handle: 'q2', layer }, xor2, 'a');
            wire({ nodeId: and1, handle: 'out', layer: gateL2 }, xor2, 'b');
            wire({ nodeId: xor2, handle: 'out', layer: gateL2 }, regId, 'd2');

            const invq2 = addNode('NOT', 'DEC_INV_Q2', gateL1);
            wire({ nodeId: regId, handle: 'q2', layer }, invq2, 'a');
            const and2 = addNode('AND', 'BORROW_2', gateL2);
            wire({ nodeId: invq2, handle: 'out', layer: gateL1 }, and2, 'a');
            wire({ nodeId: and1, handle: 'out', layer: gateL2 }, and2, 'b');

            const xor3 = addNode('XOR', 'DEC_BIT3', gateL2);
            wire({ nodeId: regId, handle: 'q3', layer }, xor3, 'a');
            wire({ nodeId: and2, handle: 'out', layer: gateL2 }, xor3, 'b');
            wire({ nodeId: xor3, handle: 'out', layer: gateL2 }, regId, 'd3');
          } else {
            // Full 4-bit ripple-carry incrementer (+1):
            // d0 = ~q0, d1 = q1 ^ q0, d2 = q2 ^ (q1 & q0), d3 = q3 ^ (q2 & q1 & q0)
            const inv0 = addNode('NOT', 'INC_BIT0', gateL1);
            wire({ nodeId: regId, handle: 'q0', layer }, inv0, 'a');
            wire({ nodeId: inv0, handle: 'out', layer: gateL1 }, regId, 'd0');

            const xor1 = addNode('XOR', 'INC_BIT1', gateL1);
            wire({ nodeId: regId, handle: 'q1', layer }, xor1, 'a');
            wire({ nodeId: regId, handle: 'q0', layer }, xor1, 'b');
            wire({ nodeId: xor1, handle: 'out', layer: gateL1 }, regId, 'd1');

            const and1 = addNode('AND', 'CARRY_1', gateL1);
            wire({ nodeId: regId, handle: 'q1', layer }, and1, 'a');
            wire({ nodeId: regId, handle: 'q0', layer }, and1, 'b');

            const xor2 = addNode('XOR', 'INC_BIT2', gateL2);
            wire({ nodeId: regId, handle: 'q2', layer }, xor2, 'a');
            wire({ nodeId: and1, handle: 'out', layer: gateL1 }, xor2, 'b');
            wire({ nodeId: xor2, handle: 'out', layer: gateL2 }, regId, 'd2');

            const and2 = addNode('AND', 'CARRY_2', gateL2);
            wire({ nodeId: regId, handle: 'q2', layer }, and2, 'a');
            wire({ nodeId: and1, handle: 'out', layer: gateL1 }, and2, 'b');

            const xor3 = addNode('XOR', 'INC_BIT3', gateL2);
            wire({ nodeId: regId, handle: 'q3', layer }, xor3, 'a');
            wire({ nodeId: and2, handle: 'out', layer: gateL2 }, xor3, 'b');
            wire({ nodeId: xor3, handle: 'out', layer: gateL2 }, regId, 'd3');
          }
        }

        const dispId = addNode('OUTPUT_DISPLAY', `${tgt.toUpperCase()}_OUT`, layer + 1);
        wire({ nodeId: regId, handle: 'q0', layer }, dispId, 'in0');
        wire({ nodeId: regId, handle: 'q1', layer }, dispId, 'in1');
        wire({ nodeId: regId, handle: 'q2', layer }, dispId, 'in2');
        wire({ nodeId: regId, handle: 'q3', layer }, dispId, 'in3');
        registerDriver(`__handled__${tgt}`, { nodeId: dispId, handle: 'in0', layer: layer + 1 });
      } else {
        // Scalar register / D Flip-Flop
        const dPin = lowerExpr(parseExprAst(primaryRhs));
        const layer = Math.max(dPin.layer, clkPin.layer, rstPin?.layer ?? 0) + 1;
        const dffId = addNode('DFF', `FF_${tgt.toUpperCase()}`, layer);
        wire(dPin, dffId, 'd');
        wire(clkPin, dffId, 'clk');
        wire(rstPin || getConstPin('0'), dffId, 'rst');
        registerDriver(tgt, { nodeId: dffId, handle: 'q', layer });
      }
    }
  }

  // 5. Connect all declared module outputs to LED or OUTPUT_DISPLAY
  for (const p of sig.ports) {
    if (p.dir === 'input') continue;
    if (drivenSignals.has(`__handled__${p.name}`)) continue;
    const driver = drivenSignals.get(p.name) || signalPins.get(p.name);
    if (p.width > 1) {
      const layer = (driver?.layer ?? 1) + 1;
      const dispId = addNode('OUTPUT_DISPLAY', p.name.toUpperCase(), layer);
      if (driver) wire(driver, dispId, 'in0');
    } else {
      const layer = (driver?.layer ?? 1) + 1;
      const ledId = addNode('LED', p.name.toUpperCase(), layer);
      if (driver) wire(driver, ledId, 'in');
      else warnings.push(`Output '${p.name}' has no parsed combinational/sequential driver expression.`);
    }
  }

  // 6. Clean topological row layout by column layer
  const byLayer = new Map<number, Array<CircuitNode & { __layer?: number }>>();
  for (const n of nodes as Array<CircuitNode & { __layer?: number }>) {
    const lyr = n.__layer ?? 0;
    const bucket = byLayer.get(lyr) || [];
    bucket.push(n);
    byLayer.set(lyr, bucket);
  }
  const cleanNodes: CircuitNode[] = [];
  for (const [lyr, list] of [...byLayer.entries()].sort((a, b) => a[0] - b[0])) {
    list.forEach((n, idx) => {
      const { __layer: _drop, ...rest } = n;
      void _drop;
      cleanNodes.push({
        ...rest,
        position: { x: 60 + lyr * 235, y: 55 + idx * 108 },
      });
    });
  }

  // Ensure every edge targets a valid handle declared in COMPONENT_SPECS
  const nodeMap = new Map(cleanNodes.map((n) => [n.id, n]));
  const safeEdges = edges.filter((e) => {
    const s = nodeMap.get(e.source);
    const t = nodeMap.get(e.target);
    if (!s || !t) return false;
    const ss = COMPONENT_SPECS[s.data.componentType];
    const ts = COMPONENT_SPECS[t.data.componentType];
    return ss.outputs.includes(e.sourceHandle || 'out') && ts.inputs.includes(e.targetHandle || 'a');
  });

  const logicGatesCount = cleanNodes.filter(
    (n) => !['INPUT_SWITCH', 'CLOCK', 'CONST_ZERO', 'CONST_ONE', 'LED', 'OUTPUT_DISPLAY'].includes(n.data.componentType),
  ).length;

  return {
    valid: cleanNodes.length > 0,
    moduleName: sig.moduleName,
    nodes: cleanNodes,
    edges: safeEdges,
    summary: `Synthesized circuit for module '${sig.moduleName}' (${cleanNodes.length} components, ${logicGatesCount} logic/seq block(s), ${safeEdges.length} wires).`,
    warnings,
  };
}

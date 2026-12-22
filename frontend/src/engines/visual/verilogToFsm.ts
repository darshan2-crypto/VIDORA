export interface ParsedFsmState {
  id: string;
  name: string;
  x: number;
  y: number;
  mooreOut: string;
}

export interface ParsedFsmTransition {
  id: string;
  fromId: string;
  toId: string;
  condition: string; // '1' | '0' | '*'
  mealyOut: string;
}

export interface ParsedFsmResult {
  isFsm: boolean;
  moduleName: string;
  machineType: 'moore' | 'mealy';
  inputName: string;
  outputName: string;
  initialStateId: string;
  states: ParsedFsmState[];
  transitions: ParsedFsmTransition[];
  bitStream: string;
  summary: string;
}

function stripComments(code: string): string {
  return (code || '')
    .replace(/\/\/[^\r\n]*/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '');
}

function splitTopCaseBranches(caseBody: string, knownStates: Set<string>): Array<{ stateName: string; body: string }> {
  const lines = caseBody.split(/\r?\n/);
  const branches: Array<{ stateName: string; body: string }> = [];
  let curState: string | null = null;
  let curBuf: string[] = [];
  let beginDepth = 0;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    // Detect start of a new case arm at outer depth when `beginDepth === 0`
    if (beginDepth === 0) {
      const armM = line.match(/^([a-zA-Z_]\w*)\s*:\s*(.*)$/);
      if (armM && (knownStates.has(armM[1]) || armM[1] === 'default')) {
        if (curState && curState !== 'default') {
          branches.push({ stateName: curState, body: curBuf.join('\n') });
        }
        curState = armM[1];
        curBuf = armM[2] ? [armM[2]] : [];
        const bCnt = (line.match(/\bbegin\b/g) || []).length;
        const eCnt = (line.match(/\bend\b/g) || []).length;
        beginDepth += bCnt - eCnt;
        continue;
      }
    }
    if (curState) {
      curBuf.push(line);
      const bCnt = (line.match(/\bbegin\b/g) || []).length;
      const eCnt = (line.match(/\bend\b/g) || []).length;
      beginDepth = Math.max(0, beginDepth + bCnt - eCnt);
    }
  }
  if (curState && curState !== 'default') {
    branches.push({ stateName: curState, body: curBuf.join('\n') });
  }
  return branches;
}

function normalizeConditionPolarity(condRaw: string): '1' | '0' | null {
  const c = condRaw.trim().replace(/^\(+|\)+$/g, '').trim();
  if (!c) return null;
  if (/^!\s*[a-zA-Z_]\w*$/.test(c) || /==\s*(?:\d+'\s*[bdh])?0\b/i.test(c)) {
    return '0';
  }
  if (/^[a-zA-Z_]\w*$/.test(c) || /==\s*(?:\d+'\s*[bdh])?1\b/i.test(c) || /!=\s*(?:\d+'\s*[bdh])?0\b/i.test(c)) {
    return '1';
  }
  return null;
}

export function parseVerilogToFsm(verilogCode: string): ParsedFsmResult {
  const clean = stripComments(verilogCode);
  const modM = clean.match(/\bmodule\s+([a-zA-Z_]\w*)\s*(?:#\s*\([\s\S]*?\)\s*)?\(([\s\S]*?)\)\s*;/);
  const moduleName = modM ? modM[1] : 'custom_fsm';
  const portsText = modM ? modM[2] : '';

  // Identify input & output names (supports shared-direction comma lists + output reg/wire/logic)
  const inputs: string[] = [];
  const outputs: string[] = [];
  let curDir: 'input' | 'output' | 'inout' | null = null;
  for (const part of portsText.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const pm = trimmed.match(/\b(input|output|inout)\b\s*(?:(?:wire|reg|logic)\s+)?(?:signed\s+)?(?:\[[^\]]+\]\s*)?([a-zA-Z_]\w*)$/);
    if (pm) {
      curDir = pm[1] as 'input' | 'output' | 'inout';
      if (curDir === 'input') inputs.push(pm[2]);
      else if (curDir === 'output') outputs.push(pm[2]);
    } else if (curDir) {
      const idM = trimmed.match(/([a-zA-Z_]\w*)$/);
      if (idM) {
        if (curDir === 'input') inputs.push(idM[1]);
        else if (curDir === 'output') outputs.push(idM[1]);
      }
    }
  }
  const inputName = inputs.find((n) => !/^(clk|clock|sclk|rst|rst_n|reset|areset)/i.test(n)) || inputs[0] || 'din';
  const outputName = outputs[0] || 'dout';

  // 1. Collect symbolic states from `localparam`, `parameter`, or SystemVerilog `typedef enum`
  const stateNames: string[] = [];
  for (const pm of clean.matchAll(/\b(?:localparam|parameter)\b(?:\s+(?:reg|logic|integer))?(?:\s*\[[^\]]+\])?\s*([^;]+);/g)) {
    for (const item of pm[1].split(',')) {
      const im = item.trim().match(/^([A-Za-z_]\w*)\s*=\s*(.+)$/);
      if (!im) continue;
      const nm = im[1];
      const rhs = im[2].trim();
      // Heuristic: state encodings are symbolic (2'd0, 3'b001, integer enum constants) and skip size parameters like WIDTH/DEPTH
      if (/^(WIDTH|DATA_WIDTH|DEPTH|ADDR_WIDTH|CLK_DIV|MAX|MIN|LIMIT)$/i.test(nm)) continue;
      if (/^\d+'[bdh]|^\d+$/.test(rhs)) {
        if (!stateNames.includes(nm)) stateNames.push(nm);
      }
    }
  }
  for (const em of clean.matchAll(/\btypedef\s+enum\b[^{]*\{([^}]+)\}/g)) {
    for (const item of em[1].split(',')) {
      const nm = item.trim().split('=')[0].trim();
      if (/^[A-Za-z_]\w*$/.test(nm) && !stateNames.includes(nm)) {
        stateNames.push(nm);
      }
    }
  }

  // Fallback: inspect `case (<var>)` arms directly if literal or named arms exist
  const caseMatches = [...clean.matchAll(/\bcase[xz]?\s*\(\s*([a-zA-Z_]\w*)\s*\)([\s\S]*?)\bendcase\b/g)];
  const primaryStateCase = caseMatches.find((cm) => {
    const varNm = cm[1];
    const body = cm[2];
    if (/(state|st|curr|present|mode|phase|fsm)/i.test(varNm)) return true;
    return stateNames.length >= 2 && stateNames.some((sn) => new RegExp(`\\b${sn}\\s*:`).test(body));
  });

  if (!primaryStateCase && stateNames.length < 2) {
    return {
      isFsm: false,
      moduleName,
      machineType: 'moore',
      inputName,
      outputName,
      initialStateId: 's0',
      states: [],
      transitions: [],
      bitStream: '1011010',
      summary: `Module '${moduleName}' does not contain a recognizable multi-state FSM (localparam + case/state register).`,
    };
  }

  const stateSet = new Set(stateNames);
  if (primaryStateCase) {
    for (const arm of primaryStateCase[2].matchAll(/^\s*([A-Za-z_]\w*)\s*:/gm)) {
      const nm = arm[1];
      if (nm !== 'default' && !stateSet.has(nm)) {
        stateSet.add(nm);
        stateNames.push(nm);
      }
    }
  }

  if (stateNames.length < 2) {
    return {
      isFsm: false,
      moduleName,
      machineType: 'moore',
      inputName,
      outputName,
      initialStateId: 's0',
      states: [],
      transitions: [],
      bitStream: '1011010',
      summary: `Module '${moduleName}' has fewer than 2 FSM states.`,
    };
  }

  // 2. Identify reset initial state (`if (!rst_n) state <= IDLE;` or `if (rst) st <= ...`)
  let initStateName = stateNames[0];
  const rstM = clean.match(/if\s*\(\s*!?\s*(?:rst|rst_n|reset|areset\w*)\s*\)\s*(?:begin\b[\s\S]*?)?\b[a-zA-Z_]\w*\s*(?:<=|=)\s*([A-Za-z_]\w*)\s*;/i);
  if (rstM && stateSet.has(rstM[1])) {
    initStateName = rstM[1];
  }

  // Arrange initial state leftmost/first, remaining states clockwise on crisp 500x280 canvas
  const orderedNames = [initStateName, ...stateNames.filter((n) => n !== initStateName)];
  const n = orderedNames.length;
  const states: ParsedFsmState[] = orderedNames.map((name, idx) => {
    const id = `st_${idx}`;
    const angle = Math.PI + (idx * 2 * Math.PI) / n;
    const rx = n <= 2 ? 120 : 165;
    const ry = n <= 2 ? 0 : 88;
    return {
      id,
      name,
      x: Math.round(250 + Math.cos(angle) * rx),
      y: Math.round(140 + Math.sin(angle) * ry),
      mooreOut: '0',
    };
  });
  const idByName = new Map(states.map((s) => [s.name, s.id]));

  // 3. Parse Moore output map from `assign out = (state == X)` or procedural `out = (state == X)` or output `case` block
  for (const am of clean.matchAll(/\b(?:assign\s+)?[a-zA-Z_]\w*\s*(?:<=|=)\s*\(?\s*[a-zA-Z_]\w*\s*==\s*([A-Za-z_]\w*)\s*\)?\s*;/g)) {
    const stObj = states.find((s) => s.name === am[1]);
    if (stObj) stObj.mooreOut = '1';
  }
  for (const cm of caseMatches) {
    if (cm === primaryStateCase && /\b(?:next_state|nxt|ns|state_out|state)\s*(?:<=|=)/.test(cm[2])) {
      // May contain BOTH transition and output; handled below too
    }
    const outBranches = splitTopCaseBranches(cm[2], stateSet);
    for (const br of outBranches) {
      const stObj = states.find((s) => s.name === br.stateName);
      if (!stObj) continue;
      // Check Moore assignment e.g. `detected = 1'b1;` or `out = 1;` (outside an `if (...)` check)
      const mooreHit = br.body.match(new RegExp(`\\b${outputName}\\s*(?:<=|=)\\s*(?:\\d+'[bdh])?([01])\\s*;`, 'i'));
      if (mooreHit && !/\bif\s*\(|\?/.test(br.body.split(mooreHit[0])[0].split('\n').pop() || '')) {
        stObj.mooreOut = mooreHit[1];
      }
    }
  }

  // 4. Parse transitions from `primaryStateCase` (or all case blocks referencing next-state assignments)
  const transitions: ParsedFsmTransition[] = [];
  let tIdx = 1;
  let detectedMealy = false;

  const pushTr = (fromName: string, toName: string, condition: '1' | '0' | '*', mealyOut = '0') => {
    const fromId = idByName.get(fromName);
    const toId = idByName.get(toName);
    if (!fromId || !toId) return;
    if (transitions.some((t) => t.fromId === fromId && t.condition === condition)) return;
    transitions.push({ id: `tr_${tIdx++}`, fromId, toId, condition, mealyOut });
  };

  if (primaryStateCase) {
    const branches = splitTopCaseBranches(primaryStateCase[2], stateSet);
    for (const br of branches) {
      const bText = br.body;

      // Pattern A: ternary `next_var = cond ? STATE_T : STATE_F;`
      const ternM = bText.match(/\b[a-zA-Z_]\w*\s*(?:<=|=)\s*([^?;\n]+)\?\s*([A-Za-z_]\w*)\s*:\s*([A-Za-z_]\w*)\s*;/);
      if (ternM && stateSet.has(ternM[2]) && stateSet.has(ternM[3])) {
        const pol = normalizeConditionPolarity(ternM[1]) ?? '1';
        const trueState = ternM[2];
        const falseState = ternM[3];
        if (pol === '1') {
          pushTr(br.stateName, trueState, '1', idByName.get(trueState) ? states.find((s) => s.name === trueState)?.mooreOut || '0' : '0');
          pushTr(br.stateName, falseState, '0', idByName.get(falseState) ? states.find((s) => s.name === falseState)?.mooreOut || '0' : '0');
        } else {
          pushTr(br.stateName, trueState, '0');
          pushTr(br.stateName, falseState, '1');
        }
        // Check Mealy output ternary in same branch
        const mTern = bText.match(new RegExp(`\\b${outputName}\\s*(?:<=|=)\\s*[^?;\\n]+\\?\\s*(?:\\d+'[bdh])?([01])\\s*:\\s*(?:\\d+'[bdh])?([01])`, 'i'));
        if (mTern) {
          detectedMealy = true;
          transitions
            .filter((t) => t.fromId === idByName.get(br.stateName))
            .forEach((t) => {
              t.mealyOut = t.condition === '1' ? mTern[1] : mTern[2];
            });
        }
        continue;
      }

      // Pattern B: `if (cond) ... next = A; ... else ... next = B;`
      const ifElseM = bText.match(
        /if\s*\(([^)]+)\)\s*(?:begin\b([\s\S]*?)\bend\b|([^\n;]+;))(?:\s*else\s*(?:begin\b([\s\S]*?)\bend\b|([^\n;]+;)))?/i,
      );
      if (ifElseM) {
        const condRaw = ifElseM[1];
        const thenBlk = ifElseM[2] || ifElseM[3] || '';
        const elseBlk = ifElseM[4] || ifElseM[5] || '';
        const pol = normalizeConditionPolarity(condRaw) ?? '1';
        const thenStateM = thenBlk.match(/\b[a-zA-Z_]\w*\s*(?:<=|=)\s*([A-Za-z_]\w*)\s*;/);
        const elseStateM = elseBlk.match(/\b[a-zA-Z_]\w*\s*(?:<=|=)\s*([A-Za-z_]\w*)\s*;/);

        const thenOutM = thenBlk.match(new RegExp(`\\b${outputName}\\s*(?:<=|=)\\s*(?:\\d+'[bdh])?([01])`, 'i'));
        const elseOutM = elseBlk.match(new RegExp(`\\b${outputName}\\s*(?:<=|=)\\s*(?:\\d+'[bdh])?([01])`, 'i'));
        if (thenOutM || elseOutM) detectedMealy = true;

        const targetT = thenStateM && stateSet.has(thenStateM[1]) ? thenStateM[1] : br.stateName;
        const targetF = elseStateM && stateSet.has(elseStateM[1]) ? elseStateM[1] : br.stateName;
        if (pol === '1') {
          pushTr(br.stateName, targetT, '1', thenOutM?.[1] || states.find((s) => s.name === targetT)?.mooreOut || '0');
          pushTr(br.stateName, targetF, '0', elseOutM?.[1] || states.find((s) => s.name === targetF)?.mooreOut || '0');
        } else {
          pushTr(br.stateName, targetT, '0', thenOutM?.[1] || '0');
          pushTr(br.stateName, targetF, '1', elseOutM?.[1] || '0');
        }
        continue;
      }

      // Pattern C: unconditional transition `next_state = S_TARGET;`
      for (const asM of bText.matchAll(/\b[a-zA-Z_]\w*\s*(?:<=|=)\s*([A-Za-z_]\w*)\s*;/g)) {
        if (stateSet.has(asM[1])) {
          const tOut = states.find((s) => s.name === asM[1])?.mooreOut || '0';
          pushTr(br.stateName, asM[1], '*', tOut);
          break;
        }
      }
    }
  }

  // Fallback self-loop / ring if states had no explicit edges extracted
  if (transitions.length === 0) {
    orderedNames.forEach((sn, idx) => {
      const next = orderedNames[(idx + 1) % orderedNames.length];
      pushTr(sn, next, '*');
    });
  }

  return {
    isFsm: true,
    moduleName,
    machineType: detectedMealy ? 'mealy' : 'moore',
    inputName,
    outputName,
    initialStateId: idByName.get(initStateName) || states[0].id,
    states,
    transitions,
    bitStream: '1011010',
    summary: `Parsed ${detectedMealy ? 'Mealy' : 'Moore'} FSM '${moduleName}' (${states.length} states, ${transitions.length} transitions).`,
  };
}

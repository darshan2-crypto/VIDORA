import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Code2, FastForward, GitBranch, Play, Plus, RefreshCw, RotateCcw, Save, StepForward, Trash2 } from 'lucide-react';
import { AppShell } from '@/layouts/AppShell';
import { parseVerilogToFsm } from '@/engines/visual/verilogToFsm';
import { api } from '@/services/api';
import { useIdeStore } from '@/stores/useIdeStore';
import type { Project } from '@/types';

interface FsmStateNode {
  id: string;
  name: string;
  x: number;
  y: number;
  mooreOut: string;
}

interface FsmTransition {
  id: string;
  fromId: string;
  toId: string;
  condition: string; // '1', '0', '*'
  mealyOut: string;
}

interface FsmPreset {
  label: string;
  machineType: 'moore' | 'mealy';
  moduleName: string;
  inputName: string;
  outputName: string;
  bitStream: string;
  initialStateId: string;
  states: FsmStateNode[];
  transitions: FsmTransition[];
}

const FSM_PRESETS: Record<string, FsmPreset> = {
  detector_101: {
    label: '101 Sequence Detector',
    machineType: 'moore',
    moduleName: 'fsm_101',
    inputName: 'din',
    outputName: 'detected',
    bitStream: '1011010',
    initialStateId: 's0',
    states: [
      { id: 's0', name: 'S_IDLE', x: 90, y: 140, mooreOut: '0' },
      { id: 's1', name: 'S_1', x: 230, y: 70, mooreOut: '0' },
      { id: 's2', name: 'S_10', x: 370, y: 70, mooreOut: '0' },
      { id: 's3', name: 'S_101', x: 370, y: 215, mooreOut: '1' },
    ],
    transitions: [
      { id: 't1', fromId: 's0', toId: 's1', condition: '1', mealyOut: '0' },
      { id: 't2', fromId: 's0', toId: 's0', condition: '0', mealyOut: '0' },
      { id: 't3', fromId: 's1', toId: 's2', condition: '0', mealyOut: '0' },
      { id: 't4', fromId: 's1', toId: 's1', condition: '1', mealyOut: '0' },
      { id: 't5', fromId: 's2', toId: 's3', condition: '1', mealyOut: '1' },
      { id: 't6', fromId: 's2', toId: 's0', condition: '0', mealyOut: '0' },
      { id: 't7', fromId: 's3', toId: 's1', condition: '1', mealyOut: '0' },
      { id: 't8', fromId: 's3', toId: 's2', condition: '0', mealyOut: '0' },
    ],
  },
  traffic_controller: {
    label: 'Traffic Controller (3-State)',
    machineType: 'moore',
    moduleName: 'traffic_fsm',
    inputName: 'car_wait',
    outputName: 'green_ns',
    bitStream: '011010',
    initialStateId: 'g0',
    states: [
      { id: 'g0', name: 'S_GREEN', x: 110, y: 140, mooreOut: '1' },
      { id: 'y1', name: 'S_YELLOW', x: 260, y: 70, mooreOut: '0' },
      { id: 'r2', name: 'S_RED', x: 400, y: 140, mooreOut: '0' },
    ],
    transitions: [
      { id: 'tf1', fromId: 'g0', toId: 'y1', condition: '1', mealyOut: '0' },
      { id: 'tf2', fromId: 'g0', toId: 'g0', condition: '0', mealyOut: '1' },
      { id: 'tf3', fromId: 'y1', toId: 'r2', condition: '*', mealyOut: '0' },
      { id: 'tf4', fromId: 'r2', toId: 'g0', condition: '0', mealyOut: '1' },
      { id: 'tf5', fromId: 'r2', toId: 'r2', condition: '1', mealyOut: '0' },
    ],
  },
  toggle_2state: {
    label: '2-State Toggle (Mealy)',
    machineType: 'mealy',
    moduleName: 'toggle_fsm',
    inputName: 'tgl',
    outputName: 'q',
    bitStream: '010110',
    initialStateId: 'st0',
    states: [
      { id: 'st0', name: 'S_OFF', x: 140, y: 140, mooreOut: '0' },
      { id: 'st1', name: 'S_ON', x: 350, y: 140, mooreOut: '1' },
    ],
    transitions: [
      { id: 'tg1', fromId: 'st0', toId: 'st1', condition: '1', mealyOut: '1' },
      { id: 'tg2', fromId: 'st0', toId: 'st0', condition: '0', mealyOut: '0' },
      { id: 'tg3', fromId: 'st1', toId: 'st0', condition: '1', mealyOut: '0' },
      { id: 'tg4', fromId: 'st1', toId: 'st1', condition: '0', mealyOut: '1' },
    ],
  },
  blank_fsm: {
    label: 'Blank FSM (Start Fresh)',
    machineType: 'moore',
    moduleName: 'custom_fsm',
    inputName: 'din',
    outputName: 'dout',
    bitStream: '1010',
    initialStateId: 'init0',
    states: [{ id: 'init0', name: 'S_INIT', x: 240, y: 140, mooreOut: '0' }],
    transitions: [],
  },
};

export const FsmVisualizerPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const syncedRtl = useIdeStore((s) => s.syncedRtl);
  const setSyncedRtlSource = useIdeStore((s) => s.setSyncedRtlSource);

  const [machineType, setMachineType] = useState<'moore' | 'mealy'>('moore');
  const [moduleName, setModuleName] = useState('fsm_101');
  const [inputName, setInputName] = useState('din');
  const [outputName, setOutputName] = useState('detected');

  const [states, setStates] = useState<FsmStateNode[]>(FSM_PRESETS.detector_101.states);
  const [initialStateId, setInitialStateId] = useState('s0');
  const [transitions, setTransitions] = useState<FsmTransition[]>(FSM_PRESETS.detector_101.transitions);

  const [savedFsmProjects, setSavedFsmProjects] = useState<Project[]>([]);
  const [loadedProjectId, setLoadedProjectId] = useState<string | null>(null);
  const [loadedJsonFileId, setLoadedJsonFileId] = useState<string | null>(null);
  const [selectedPresetKey, setSelectedPresetKey] = useState<string>('preset:detector_101');
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [rtlSyncEnabled, setRtlSyncEnabled] = useState<boolean>(true);
  const [showRtlDrawer, setShowRtlDrawer] = useState<boolean>(false);
  const [rtlDraftPath, setRtlDraftPath] = useState<string>('fsm.v');
  const [rtlDraftCode, setRtlDraftCode] = useState<string>('');
  const lastVersionRef = useRef<number>(-1);
  const lastAppliedFsmKeyRef = useRef<string>('');

  // Interactive stepper
  const [currentStateId, setCurrentStateId] = useState('s0');
  const [bitStream, setBitStream] = useState('1011010');
  const [streamIdx, setStreamIdx] = useState(0);
  const [stepHistory, setStepHistory] = useState<Array<{ bit: string; from: string; to: string; out: string }>>([]);

  // Forms & SVG drag state
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [newStateName, setNewStateName] = useState('');
  const [newStateOut, setNewStateOut] = useState('0');
  const [trFrom, setTrFrom] = useState('s0');
  const [trTo, setTrTo] = useState('s1');
  const [trCond, setTrCond] = useState('1');
  const [trMealy, setTrMealy] = useState('0');

  useEffect(() => {
    api
      .listProjects()
      .then((res) => {
        setSavedFsmProjects(res.projects.filter((p) => p.description.includes('[FSM]')));
      })
      .catch(() => {});
  }, []);

  const applyVerilogToFsm = useCallback((code: string, sourcePath: string, announceNonFsm = false) => {
    const parsed = parseVerilogToFsm(code);
    if (!parsed.isFsm) {
      if (announceNonFsm) {
        setStatusBanner(parsed.summary);
      }
      return false;
    }
    setMachineType(parsed.machineType);
    setModuleName(parsed.moduleName);
    setInputName(parsed.inputName);
    setOutputName(parsed.outputName);
    setBitStream(parsed.bitStream);
    setStates(parsed.states);
    setTransitions(parsed.transitions);
    setInitialStateId(parsed.initialStateId);
    setCurrentStateId(parsed.initialStateId);
    setTrFrom(parsed.states[0]?.id || '');
    setTrTo(parsed.states[1]?.id || parsed.states[0]?.id || '');
    setStreamIdx(0);
    setStepHistory([]);
    setLoadedProjectId(null);
    setLoadedJsonFileId(null);
    setSelectedPresetKey('synced:rtl');
    setStatusBanner(`Synced FSM from '${sourcePath}': ${parsed.summary}`);
    return true;
  }, []);

  useEffect(() => {
    if (syncedRtl) {
      const vChanged = syncedRtl.version !== lastVersionRef.current;
      const explicitSync = searchParams.get('sync') === 'rtl';
      if (vChanged || explicitSync) {
        lastVersionRef.current = syncedRtl.version;
        setRtlSyncEnabled(true);
      }
    }
  }, [syncedRtl, searchParams]);

  useEffect(() => {
    if (loadedProjectId || !rtlSyncEnabled || !syncedRtl) return;
    setRtlDraftPath(syncedRtl.filePath);
    setRtlDraftCode(syncedRtl.content);
    const key = `${syncedRtl.filePath}::${syncedRtl.version}::${syncedRtl.content}`;
    if (key === lastAppliedFsmKeyRef.current) return;
    lastAppliedFsmKeyRef.current = key;

    // Prefer active file if it is an FSM; otherwise inspect sibling non-TB HDL files in the project
    const activeParsed = parseVerilogToFsm(syncedRtl.content);
    if (activeParsed.isFsm) {
      applyVerilogToFsm(syncedRtl.content, syncedRtl.filePath, true);
      return;
    }
    const siblingFsm = syncedRtl.files.find((f) => f.path !== syncedRtl.filePath && !/tb_/i.test(f.path) && parseVerilogToFsm(f.content).isFsm);
    if (siblingFsm) {
      setRtlDraftPath(siblingFsm.path);
      setRtlDraftCode(siblingFsm.content);
      applyVerilogToFsm(siblingFsm.content, siblingFsm.path, true);
    } else if (searchParams.get('sync') === 'rtl') {
      setStatusBanner(activeParsed.summary);
    }
  }, [loadedProjectId, rtlSyncEnabled, syncedRtl, searchParams, applyVerilogToFsm]);

  const stateMap = useMemo(() => new Map(states.map((s) => [s.id, s])), [states]);

  const applyPreset = (key: string) => {
    const p = FSM_PRESETS[key];
    if (!p) return;
    setRtlSyncEnabled(false);
    setMachineType(p.machineType);
    setModuleName(p.moduleName);
    setInputName(p.inputName);
    setOutputName(p.outputName);
    setBitStream(p.bitStream);
    setStates(p.states.map((s) => ({ ...s })));
    setTransitions(p.transitions.map((t) => ({ ...t })));
    setInitialStateId(p.initialStateId);
    setCurrentStateId(p.initialStateId);
    setTrFrom(p.states[0]?.id || '');
    setTrTo(p.states[1]?.id || p.states[0]?.id || '');
    setStreamIdx(0);
    setStepHistory([]);
    setLoadedProjectId(null);
    setLoadedJsonFileId(null);
    setSelectedPresetKey(`preset:${key}`);
    setStatusBanner(`Loaded "${p.label}".`);
  };

  const loadSavedFsmProject = async (projId: string) => {
    try {
      const proj = await api.getProject(projId);
      const jsonFile = (proj.files || []).find((f) => f.path.endsWith('.fsm.json'));
      if (!jsonFile) {
        setStatusBanner('Selected project does not contain an FSM definition file.');
        return;
      }
      const doc = JSON.parse(jsonFile.content);
      setMachineType(doc.machineType || 'moore');
      setModuleName(doc.moduleName || 'custom_fsm');
      setInputName(doc.inputName || 'din');
      setOutputName(doc.outputName || 'dout');
      setBitStream(doc.bitStream || '1010');
      setStates(doc.states || []);
      setTransitions(doc.transitions || []);
      setInitialStateId(doc.initialStateId || doc.states?.[0]?.id || '');
      setCurrentStateId(doc.initialStateId || doc.states?.[0]?.id || '');
      setTrFrom(doc.states?.[0]?.id || '');
      setTrTo(doc.states?.[1]?.id || doc.states?.[0]?.id || '');
      setStreamIdx(0);
      setStepHistory([]);
      setLoadedProjectId(proj.id);
      setLoadedJsonFileId(jsonFile.id);
      setSelectedPresetKey(proj.id);
      setStatusBanner(`Loaded saved FSM "${proj.name}".`);
    } catch (err) {
      setStatusBanner(err instanceof Error ? err.message : 'Failed to load saved FSM project.');
    }
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!draggingId) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(36, Math.min(464, Math.round(((e.clientX - rect.left) / rect.width) * 500)));
    const y = Math.max(36, Math.min(244, Math.round(((e.clientY - rect.top) / rect.height) * 280)));
    setStates((prev) => prev.map((s) => (s.id === draggingId ? { ...s, x, y } : s)));
  };

  const evaluateOneStep = (currId: string, bit: string) => {
    const match =
      transitions.find((t) => t.fromId === currId && t.condition === bit) ||
      transitions.find((t) => t.fromId === currId && t.condition === '*');
    const nextId = match ? match.toId : currId;
    const nextNode = stateMap.get(nextId);
    const fromNode = stateMap.get(currId);
    const out = machineType === 'moore' ? nextNode?.mooreOut ?? '0' : match?.mealyOut ?? '0';
    return { nextId, entry: { bit, from: fromNode?.name || currId, to: nextNode?.name || nextId, out } };
  };

  const stepFsm = () => {
    if (streamIdx >= bitStream.length) return;
    const { nextId, entry } = evaluateOneStep(currentStateId, bitStream[streamIdx]);
    setStepHistory((prev) => [...prev, entry]);
    setCurrentStateId(nextId);
    setStreamIdx((i) => i + 1);
  };

  const runAllStream = () => {
    let curr = currentStateId;
    let idx = streamIdx;
    const newEntries: Array<{ bit: string; from: string; to: string; out: string }> = [];
    while (idx < bitStream.length) {
      const res = evaluateOneStep(curr, bitStream[idx]);
      newEntries.push(res.entry);
      curr = res.nextId;
      idx += 1;
    }
    setStepHistory((prev) => [...prev, ...newEntries]);
    setCurrentStateId(curr);
    setStreamIdx(idx);
  };

  const resetStepper = () => {
    setCurrentStateId(initialStateId);
    setStreamIdx(0);
    setStepHistory([]);
  };

  const addState = (e: React.FormEvent) => {
    e.preventDefault();
    let clean = newStateName.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    if (!clean) return;
    if (/^\d/.test(clean)) clean = `S_${clean}`;
    if (states.some((s) => s.name === clean)) {
      setStatusBanner(`State '${clean}' already exists.`);
      return;
    }
    const id = `s_${Date.now().toString(36)}`;
    const idx = states.length;
    setStates((prev) => [
      ...prev,
      { id, name: clean, x: 90 + (idx % 4) * 115, y: 70 + Math.floor(idx / 4) * 120, mooreOut: newStateOut },
    ]);
    setNewStateName('');
  };

  const removeState = (id: string) => {
    if (states.length <= 1) {
      setStatusBanner('At least 1 state is required in an FSM.');
      return;
    }
    const remaining = states.filter((s) => s.id !== id);
    setStates(remaining);
    setTransitions((ts) => ts.filter((t) => t.fromId !== id && t.toId !== id));
    const fallbackId = remaining[0].id;
    if (initialStateId === id) setInitialStateId(fallbackId);
    if (currentStateId === id) setCurrentStateId(fallbackId);
    if (trFrom === id) setTrFrom(fallbackId);
    if (trTo === id) setTrTo(fallbackId);
  };

  const addTransition = (e: React.FormEvent) => {
    e.preventDefault();
    const safeFrom = stateMap.has(trFrom) ? trFrom : states[0]?.id;
    const safeTo = stateMap.has(trTo) ? trTo : states[0]?.id;
    if (!safeFrom || !safeTo) return;
    if (transitions.some((t) => t.fromId === safeFrom && t.condition === trCond)) {
      setStatusBanner('A transition for that source state and condition already exists.');
      return;
    }
    setTransitions((prev) => [
      ...prev,
      { id: `t_${Date.now().toString(36)}`, fromId: safeFrom, toId: safeTo, condition: trCond, mealyOut: trMealy },
    ]);
  };

  // Generate valid unique state identifiers + Verilog RTL matching evaluateOneStep exactly
  const generatedVerilog = useMemo(() => {
    let safeMod = moduleName.replace(/[^a-zA-Z0-9_]/g, '_') || 'custom_fsm';
    if (/^\d/.test(safeMod)) safeMod = `m_${safeMod}`;
    let safeIn = inputName.replace(/[^a-zA-Z0-9_]/g, '_') || 'din';
    if (/^\d/.test(safeIn)) safeIn = `in_${safeIn}`;
    let safeOut = outputName.replace(/[^a-zA-Z0-9_]/g, '_') || 'dout';
    if (/^\d/.test(safeOut)) safeOut = `out_${safeOut}`;
    const width = Math.max(1, Math.ceil(Math.log2(Math.max(2, states.length))));

    const usedNames = new Set<string>();
    const safeStateNames = new Map<string, string>();
    states.forEach((s, idx) => {
      let base = (s.name || `S_${idx}`).toUpperCase().replace(/[^A-Z0-9_]/g, '_');
      if (!base || /^\d/.test(base)) base = `S_${base}`;
      let cand = base;
      let suffix = 2;
      while (usedNames.has(cand)) {
        cand = `${base}_${suffix++}`;
      }
      usedNames.add(cand);
      safeStateNames.set(s.id, cand);
    });

    const initNode = stateMap.get(initialStateId) || states[0];
    const sNameOf = (sid: string, fallback: string) => safeStateNames.get(sid) || fallback;

    const params = states
      .map((s, idx) => `    localparam [${width - 1}:0] ${sNameOf(s.id, `S_${idx}`)} = ${width}'d${idx};`)
      .join('\n');

    const caseBranches = states
      .map((st) => {
        const sn = sNameOf(st.id, st.name || 'S0');
        const outs = transitions.filter((t) => t.fromId === st.id);
        if (outs.length === 0) {
          return `            ${sn}: next_state = ${sn};`;
        }
        const cond1 = outs.find((t) => t.condition === '1');
        const cond0 = outs.find((t) => t.condition === '0');
        const wildcard = outs.find((t) => t.condition === '*');
        if (cond1 && cond0) {
          const t1 = sNameOf(cond1.toId, sn);
          const t0 = sNameOf(cond0.toId, sn);
          return `            ${sn}: next_state = ${safeIn} ? ${t1} : ${t0};`;
        }
        if (cond1) {
          const t1 = sNameOf(cond1.toId, sn);
          if (wildcard) {
            const tw = sNameOf(wildcard.toId, sn);
            return `            ${sn}: next_state = ${safeIn} ? ${t1} : ${tw};`;
          }
          return `            ${sn}: if (${safeIn}) next_state = ${t1};`;
        }
        if (cond0) {
          const t0 = sNameOf(cond0.toId, sn);
          if (wildcard) {
            const tw = sNameOf(wildcard.toId, sn);
            return `            ${sn}: next_state = (!${safeIn}) ? ${t0} : ${tw};`;
          }
          return `            ${sn}: if (!${safeIn}) next_state = ${t0};`;
        }
        const tw = sNameOf(wildcard!.toId, sn);
        return `            ${sn}: next_state = ${tw};`;
      })
      .join('\n');

    let outputBlock = '';
    if (machineType === 'moore') {
      const outCases = states
        .map((st) => `            ${sNameOf(st.id, 'S0')}: ${safeOut} = 1'b${st.mooreOut === '1' ? '1' : '0'};`)
        .join('\n');
      outputBlock = `    always @(*) begin\n        ${safeOut} = 1'b0;\n        case (state)\n${outCases}\n            default: ${safeOut} = 1'b0;\n        endcase\n    end`;
    } else {
      const mealyCases = states
        .map((st) => {
          const c1 = transitions.find((t) => t.fromId === st.id && t.condition === '1');
          const c0 = transitions.find((t) => t.fromId === st.id && t.condition === '0');
          const cw = transitions.find((t) => t.fromId === st.id && t.condition === '*');
          const o1 = (c1 ?? cw)?.mealyOut === '1' ? '1' : '0';
          const o0 = (c0 ?? cw)?.mealyOut === '1' ? '1' : '0';
          return `            ${sNameOf(st.id, 'S0')}: ${safeOut} = ${safeIn} ? 1'b${o1} : 1'b${o0};`;
        })
        .join('\n');
      outputBlock = `    always @(*) begin\n        ${safeOut} = 1'b0;\n        case (state)\n${mealyCases}\n            default: ${safeOut} = 1'b0;\n        endcase\n    end`;
    }

    const initName = initNode ? sNameOf(initNode.id, 'S0') : '0';
    return `\`timescale 1ns/1ps

module ${safeMod} (
    input  wire clk,
    input  wire rst_n,
    input  wire ${safeIn},
    output reg  ${safeOut}
);
${params}

    reg [${width - 1}:0] state, next_state;

    always @(posedge clk) begin
        if (!rst_n)
            state <= ${initName};
        else
            state <= next_state;
    end

    always @(*) begin
        next_state = state;
        case (state)
${caseBranches}
            default: next_state = ${initName};
        endcase
    end

${outputBlock}
endmodule
`;
  }, [states, transitions, initialStateId, machineType, moduleName, inputName, outputName, stateMap]);

  const buildTestbench = () => {
    const safeMod = moduleName.replace(/[^a-zA-Z0-9_]/g, '_') || 'custom_fsm';
    const safeIn = inputName.replace(/[^a-zA-Z0-9_]/g, '_') || 'din';
    const safeOut = outputName.replace(/[^a-zA-Z0-9_]/g, '_') || 'dout';
    const cleanBits = bitStream.replace(/[^01]/g, '0') || '0';
    const n = cleanBits.length;
    return `\`timescale 1ns/1ps
module tb_${safeMod};
    reg clk = 0;
    reg rst_n, ${safeIn};
    wire ${safeOut};
    reg [${n - 1}:0] stream = ${n}'b${cleanBits};
    integer i;

    ${safeMod} dut (.clk(clk), .rst_n(rst_n), .${safeIn}(${safeIn}), .${safeOut}(${safeOut}));
    always #5 clk = ~clk;

    initial begin
        $dumpfile("dump.vcd");
        $dumpvars(0, tb_${safeMod});
        rst_n = 0; ${safeIn} = 0;
        @(posedge clk); #1;
        rst_n = 1;
        for (i = ${n - 1}; i >= 0; i = i - 1) begin
            ${safeIn} = stream[i];
            @(posedge clk); #1;
            $display("bit=%b -> ${safeOut}=%b", ${safeIn}, ${safeOut});
        end
        $finish;
    end
endmodule
`;
  };

  const handleSaveFsmProject = async () => {
    const safeMod = moduleName.replace(/[^a-zA-Z0-9_]/g, '_') || 'custom_fsm';
    const fsmJson = JSON.stringify(
      { machineType, moduleName: safeMod, inputName, outputName, bitStream, initialStateId, states, transitions },
      null,
      2,
    );
    try {
      if (loadedProjectId && loadedJsonFileId) {
        const existing = await api.getProject(loadedProjectId);
        const modFile = existing.files?.find((f) => f.path.endsWith('.v') && !f.path.startsWith('tb_'));
        const tbFile = existing.files?.find((f) => f.path.startsWith('tb_'));
        await api.updateFile(loadedProjectId, loadedJsonFileId, { content: fsmJson });
        if (modFile) await api.updateFile(loadedProjectId, modFile.id, { content: generatedVerilog });
        if (tbFile) await api.updateFile(loadedProjectId, tbFile.id, { content: buildTestbench() });
        setStatusBanner(`Updated saved FSM "${existing.name}".`);
        return;
      }

      const proj = await api.createProject({
        name: `FSM: ${safeMod}`,
        description: `[FSM] ${machineType.toUpperCase()} machine (${states.length} states)`,
        project_type: 'rtl',
        top_module: `tb_${safeMod}`,
        files: [
          { path: `${safeMod}.v`, content: generatedVerilog, language: 'verilog', is_entrypoint: false },
          { path: `tb_${safeMod}.v`, content: buildTestbench(), language: 'verilog', is_entrypoint: true },
          { path: `${safeMod}.fsm.json`, content: fsmJson, language: 'json', is_entrypoint: false },
        ],
      });
      setLoadedProjectId(proj.id);
      setLoadedJsonFileId(proj.files?.find((f) => f.path.endsWith('.fsm.json'))?.id || null);
      setSelectedPresetKey(proj.id);
      setSavedFsmProjects((prev) => [proj, ...prev]);
      setStatusBanner(`Saved FSM project "${proj.name}".`);
    } catch (err) {
      setStatusBanner(err instanceof Error ? err.message : 'Failed to save FSM project.');
    }
  };

  const handleOpenInPlayground = async () => {
    const safeMod = moduleName.replace(/[^a-zA-Z0-9_]/g, '_') || 'custom_fsm';
    try {
      const proj = await api.createProject({
        name: `FSM: ${safeMod}`,
        description: `[FSM] ${machineType.toUpperCase()} machine`,
        project_type: 'rtl',
        top_module: `tb_${safeMod}`,
        files: [
          { path: `${safeMod}.v`, content: generatedVerilog, language: 'verilog', is_entrypoint: false },
          { path: `tb_${safeMod}.v`, content: buildTestbench(), language: 'verilog', is_entrypoint: true },
        ],
      });
      navigate(`/playground/${proj.id}`);
    } catch (err) {
      setStatusBanner(err instanceof Error ? err.message : 'Failed to open FSM in Playground.');
    }
  };

  return (
    <AppShell>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-5">
        {/* Header & Presets */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-[#263042] pb-4">
          <div>
            <h1 className="text-xl font-bold text-slate-100 flex items-center gap-2">
              <GitBranch className="w-5 h-5 text-cyan-300" /> Interactive FSM Visualizer &amp; RTL Generator
            </h1>
            <p className="text-xs text-slate-400">
              Add/remove states &amp; transitions, drag nodes, switch Moore/Mealy, step bit streams, and generate Verilog RTL.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Load FSM Preset or Saved Project"
              value={selectedPresetKey}
              onChange={(e) => {
                const v = e.target.value;
                if (v === 'synced:rtl' && syncedRtl) {
                  setRtlSyncEnabled(true);
                  applyVerilogToFsm(syncedRtl.content, syncedRtl.filePath, true);
                } else if (v.startsWith('preset:')) applyPreset(v.replace('preset:', ''));
                else if (v) loadSavedFsmProject(v);
              }}
              className="px-2.5 py-1.5 rounded bg-[#111827] border border-[#263042] text-xs text-slate-200"
            >
              <option value="">Load Preset / Saved FSM...</option>
              {syncedRtl && <option value="synced:rtl">Synced RTL: {syncedRtl.filePath}</option>}
              <optgroup label="Presets">
                {Object.entries(FSM_PRESETS).map(([k, p]) => (
                  <option key={k} value={`preset:${k}`}>
                    {p.label}
                  </option>
                ))}
              </optgroup>
              {savedFsmProjects.length > 0 && (
                <optgroup label="Saved FSM Projects">
                  {savedFsmProjects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>

            <div className="flex rounded border border-[#263042] bg-[#111827] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setMachineType('moore')}
                className={`px-3 py-1 rounded ${machineType === 'moore' ? 'bg-cyan-500/20 text-cyan-300 font-semibold' : 'text-slate-400'}`}
              >
                Moore
              </button>
              <button
                type="button"
                onClick={() => setMachineType('mealy')}
                className={`px-3 py-1 rounded ${machineType === 'mealy' ? 'bg-amber-500/20 text-amber-300 font-semibold' : 'text-slate-400'}`}
              >
                Mealy
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowRtlDrawer((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded border text-xs ${
                showRtlDrawer || (rtlSyncEnabled && selectedPresetKey === 'synced:rtl')
                  ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                  : 'border-[#263042] bg-[#161b22] text-slate-200 hover:border-cyan-500/40'
              }`}
            >
              <RefreshCw className="w-3.5 h-3.5" /> Sync RTL Code
            </button>

            <button
              type="button"
              onClick={handleSaveFsmProject}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#263042] bg-[#161b22] text-xs text-slate-200 hover:border-cyan-500/40"
            >
              <Save className="w-3.5 h-3.5" /> Save FSM
            </button>

            <button
              type="button"
              onClick={handleOpenInPlayground}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400"
            >
              <Play className="w-3.5 h-3.5" /> Simulate in Playground
            </button>
          </div>
        </div>

        {statusBanner && (
          <div className="px-3 py-1.5 rounded border border-cyan-500/30 bg-cyan-500/10 text-xs text-cyan-200 flex justify-between">
            <span>{statusBanner}</span>
            <button type="button" aria-label="Dismiss status message" onClick={() => setStatusBanner(null)}>×</button>
          </div>
        )}

        {showRtlDrawer && (
          <div className="p-3.5 rounded-lg border border-[#263042] bg-[#111827] space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-cyan-300">Live Verilog FSM RTL -&gt; State Diagram</span>
                {syncedRtl && syncedRtl.files.length > 0 && (
                  <select
                    aria-label="Select RTL File for FSM"
                    value={rtlDraftPath}
                    onChange={(e) => {
                      const nextPath = e.target.value;
                      const found = syncedRtl.files.find((f) => f.path === nextPath);
                      setRtlDraftPath(nextPath);
                      if (found) {
                        setRtlDraftCode(found.content);
                        setRtlSyncEnabled(true);
                        setSyncedRtlSource(found.path, found.content);
                      }
                    }}
                    className="px-2 py-0.5 rounded bg-[#0d1117] border border-[#263042] font-mono text-[11px] text-slate-200"
                  >
                    {syncedRtl.files.map((f) => (
                      <option key={f.path} value={f.path}>
                        {f.path}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setRtlSyncEnabled(true);
                    setSyncedRtlSource(rtlDraftPath || 'fsm.v', rtlDraftCode);
                    applyVerilogToFsm(rtlDraftCode, rtlDraftPath || 'fsm.v', true);
                  }}
                  className="px-3 py-1 rounded bg-cyan-500 text-slate-950 font-semibold hover:bg-cyan-400"
                >
                  Apply Code to FSM
                </button>
                <button type="button" onClick={() => setShowRtlDrawer(false)} className="text-slate-400 hover:text-white px-1">
                  Close
                </button>
              </div>
            </div>
            <textarea
              aria-label="Verilog FSM RTL Source"
              value={rtlDraftCode}
              onChange={(e) => {
                const next = e.target.value;
                setRtlDraftCode(next);
                setRtlSyncEnabled(true);
                setSyncedRtlSource(rtlDraftPath || 'fsm.v', next);
              }}
              rows={6}
              placeholder="Paste or edit FSM Verilog code with localparam states and case(state) — Diagram updates automatically..."
              className="w-full p-2 rounded bg-[#0d1117] border border-[#263042] font-mono text-[11px] text-slate-200 focus:outline-none focus:border-cyan-500"
            />
          </div>
        )}

        <div className="grid lg:grid-cols-12 gap-5">
          {/* Left: Graphical State Diagram + Interactive Stepper + Table */}
          <div className="lg:col-span-7 space-y-4">
            <div className="rounded-lg border border-[#263042] bg-[#0b0f16] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2 text-xs">
                <span className="font-mono text-slate-400">
                  {machineType === 'moore'
                    ? 'Moore: outputs depend only on current state'
                    : 'Mealy: outputs depend on state + live input'}{' '}
                  • Reset: <strong className="text-emerald-300">{stateMap.get(initialStateId)?.name}</strong>
                </span>
                <span className="font-mono text-cyan-300">
                  Current: {stateMap.get(currentStateId)?.name}
                </span>
              </div>

              <svg
                viewBox="0 0 500 280"
                onPointerMove={handleSvgPointerMove}
                onPointerUp={() => setDraggingId(null)}
                onPointerLeave={() => setDraggingId(null)}
                className="w-full h-72 bg-[#0d1117] rounded border border-[#1c2432] select-none touch-none"
              >
                <defs>
                  <marker id="fsm-arrow" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto">
                    <polygon points="0 0, 8 3, 0 6" fill="#64748b" />
                  </marker>
                </defs>

                {transitions.map((t, idx) => {
                  const from = stateMap.get(t.fromId);
                  const to = stateMap.get(t.toId);
                  if (!from || !to) return null;
                  const label = machineType === 'mealy' ? `${t.condition}/${t.mealyOut}` : t.condition;
                  const pairPeers = transitions.filter((p) => p.fromId === t.fromId && p.toId === t.toId);
                  const peerIdx = Math.max(0, pairPeers.findIndex((p) => p.id === t.id));

                  if (from.id === to.id) {
                    const spread = (peerIdx - (pairPeers.length - 1) / 2) * 26;
                    return (
                      <g key={t.id}>
                        <path
                          d={`M ${from.x - 14 + spread * 0.4} ${from.y - 24} C ${from.x - 32 + spread} ${from.y - 64 - peerIdx * 10}, ${from.x + 32 + spread} ${from.y - 64 - peerIdx * 10}, ${from.x + 14 + spread * 0.4} ${from.y - 24}`}
                          fill="none"
                          stroke="#64748b"
                          strokeWidth="1.4"
                          markerEnd="url(#fsm-arrow)"
                        />
                        <text x={from.x + spread} y={from.y - 54 - peerIdx * 10} textAnchor="middle" fill="#cbd5e1" fontSize="10" fontFamily="JetBrains Mono">
                          {label}
                        </text>
                      </g>
                    );
                  }

                  const dx = to.x - from.x;
                  const dy = to.y - from.y;
                  const len = Math.max(1, Math.hypot(dx, dy));
                  const ux = dx / len;
                  const uy = dy / len;
                  const sign = idx % 2 === 0 ? 1 : -1;
                  const offset = sign * (16 + peerIdx * 18);
                  const nx = -uy * offset;
                  const ny = ux * offset;
                  const x1 = from.x + ux * 28 + nx * 0.4;
                  const y1 = from.y + uy * 28 + ny * 0.4;
                  const x2 = to.x - ux * 30 + nx * 0.4;
                  const y2 = to.y - uy * 30 + ny * 0.4;
                  const cx = (x1 + x2) / 2 + nx;
                  const cy = (y1 + y2) / 2 + ny;

                  return (
                    <g key={t.id}>
                      <path
                        d={`M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}`}
                        fill="none"
                        stroke="#64748b"
                        strokeWidth="1.4"
                        markerEnd="url(#fsm-arrow)"
                      />
                      <text x={cx} y={cy - 4} textAnchor="middle" fill="#fbbf24" fontSize="10" fontFamily="JetBrains Mono">
                        {label}
                      </text>
                    </g>
                  );
                })}

                {states.map((st) => {
                  const isCurr = st.id === currentStateId;
                  const isInit = st.id === initialStateId;
                  return (
                    <g
                      key={st.id}
                      onPointerDown={() => setDraggingId(st.id)}
                      className="cursor-grab active:cursor-grabbing"
                    >
                      {isInit && (
                        <circle cx={st.x} cy={st.y} r={31} fill="none" stroke="#10b981" strokeWidth="1.2" strokeDasharray="3 2" />
                      )}
                      <circle
                        cx={st.x}
                        cy={st.y}
                        r={26}
                        fill={isCurr ? 'rgba(34,211,238,0.22)' : '#161b22'}
                        stroke={isCurr ? '#22d3ee' : '#475569'}
                        strokeWidth={isCurr ? 2.5 : 1.5}
                      />
                      <text x={st.x} y={st.y - (machineType === 'moore' ? 3 : -3)} textAnchor="middle" fill="#f1f5f9" fontSize="10" fontWeight="600" fontFamily="JetBrains Mono">
                        {st.name}
                      </text>
                      {machineType === 'moore' && (
                        <text x={st.x} y={st.y + 12} textAnchor="middle" fill="#34d399" fontSize="9" fontFamily="JetBrains Mono">
                          out={st.mooreOut}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>

              {/* Live Input Stream Stepper */}
              <div className="mt-3 pt-3 border-t border-[#263042] flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <label htmlFor="fsm-bit-stream" className="text-slate-400">Input Stream:</label>
                  <input
                    id="fsm-bit-stream"
                    type="text"
                    value={bitStream}
                    onChange={(e) => {
                      setBitStream(e.target.value.replace(/[^01]/g, ''));
                      resetStepper();
                    }}
                    className="px-2 py-1 rounded bg-[#0d1117] border border-[#263042] font-mono text-cyan-300 w-32"
                  />
                  <span className="font-mono text-[11px] text-slate-400">
                    idx {streamIdx}/{bitStream.length}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={stepFsm}
                    disabled={streamIdx >= bitStream.length}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-500 text-slate-950 font-semibold disabled:opacity-40"
                  >
                    <StepForward className="w-3.5 h-3.5" /> Step
                  </button>
                  <button
                    type="button"
                    onClick={runAllStream}
                    disabled={streamIdx >= bitStream.length}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-cyan-500/20 border border-cyan-500/40 text-cyan-200 font-medium disabled:opacity-40"
                  >
                    <FastForward className="w-3.5 h-3.5" /> Run All
                  </button>
                  <button
                    type="button"
                    onClick={resetStepper}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#263042] text-slate-300"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Reset
                  </button>
                </div>
              </div>

              {stepHistory.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] font-mono">
                  {stepHistory.map((h, i) => (
                    <span key={i} className="px-2 py-0.5 rounded bg-[#161b22] border border-[#263042] text-slate-300">
                      in={h.bit}: {h.from}→{h.to} (out={h.out})
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* State Transition Table */}
            <div className="rounded-lg border border-[#263042] bg-[#111827] p-4 space-y-2">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                  State Transition Table ({transitions.length})
                </h2>
                {transitions.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setTransitions([])}
                    className="text-[11px] text-slate-400 hover:text-rose-300"
                  >
                    Clear All Transitions
                  </button>
                )}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left font-mono text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-[#263042] text-slate-400">
                      <th className="py-1.5 px-2">Present State</th>
                      <th className="py-1.5 px-2">Input</th>
                      <th className="py-1.5 px-2">Next State</th>
                      <th className="py-1.5 px-2">Output</th>
                      <th className="py-1.5 px-2"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {transitions.map((t) => {
                      const f = stateMap.get(t.fromId);
                      const to = stateMap.get(t.toId);
                      return (
                        <tr key={t.id} className="border-b border-[#1c2432] text-slate-200">
                          <td className="py-1 px-2">{f?.name}</td>
                          <td className="py-1 px-2 text-amber-300">{t.condition}</td>
                          <td className="py-1 px-2 text-cyan-300">{to?.name}</td>
                          <td className="py-1 px-2 text-emerald-300">
                            {machineType === 'moore' ? to?.mooreOut : t.mealyOut}
                          </td>
                          <td className="py-1 px-2 text-right">
                            <button
                              type="button"
                              title="Remove transition"
                              onClick={() => setTransitions((prev) => prev.filter((x) => x.id !== t.id))}
                              className="text-slate-500 hover:text-rose-400"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Right: State/Transition Editor + Generated Verilog RTL */}
          <div className="lg:col-span-5 space-y-4">
            <div className="rounded-lg border border-[#263042] bg-[#111827] p-4 space-y-3 text-xs">
              <h2 className="font-semibold text-slate-100">Edit States &amp; Initial State</h2>
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  aria-label="FSM Module Name"
                  value={moduleName}
                  onChange={(e) => setModuleName(e.target.value)}
                  placeholder="Module name"
                  className="px-2 py-1 rounded bg-[#0d1117] border border-[#263042] font-mono"
                />
                <input
                  type="text"
                  aria-label="Input Port Name"
                  value={inputName}
                  onChange={(e) => setInputName(e.target.value)}
                  placeholder="Input port"
                  className="px-2 py-1 rounded bg-[#0d1117] border border-[#263042] font-mono"
                />
                <input
                  type="text"
                  aria-label="Output Port Name"
                  value={outputName}
                  onChange={(e) => setOutputName(e.target.value)}
                  placeholder="Output port"
                  className="px-2 py-1 rounded bg-[#0d1117] border border-[#263042] font-mono"
                />
              </div>

              <div className="space-y-1.5 max-h-44 overflow-y-auto">
                {states.map((st, stIdx) => (
                  <div key={st.id} className="flex items-center justify-between gap-2 p-1.5 rounded bg-[#0d1117] border border-[#263042]">
                    <div className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="init-state"
                        checked={initialStateId === st.id}
                        onChange={() => setInitialStateId(st.id)}
                        title="Initial reset state"
                        aria-label={`Set ${st.name} as reset state`}
                      />
                      <input
                        type="text"
                        aria-label={`Edit state ${st.name}`}
                        value={st.name}
                        onChange={(e) => {
                          const v = e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '_');
                          setStates((prev) => prev.map((x) => (x.id === st.id ? { ...x, name: v } : x)));
                        }}
                        onBlur={(e) => {
                          let clean = e.target.value.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
                          if (!clean) clean = `S_${stIdx}`;
                          if (/^\d/.test(clean)) clean = `S_${clean}`;
                          setStates((prev) => prev.map((x) => (x.id === st.id ? { ...x, name: clean } : x)));
                        }}
                        className="w-28 px-1.5 py-0.5 rounded bg-[#161b22] border border-[#263042] font-mono font-semibold text-slate-200"
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      {machineType === 'moore' && (
                        <button
                          type="button"
                          onClick={() =>
                            setStates((prev) =>
                              prev.map((x) => (x.id === st.id ? { ...x, mooreOut: x.mooreOut === '1' ? '0' : '1' } : x)),
                            )
                          }
                          className="px-2 py-0.5 rounded bg-[#161b22] border border-[#263042] font-mono text-emerald-300"
                        >
                          out={st.mooreOut}
                        </button>
                      )}
                      <button
                        type="button"
                        title="Remove state"
                        onClick={() => removeState(st.id)}
                        className="text-slate-500 hover:text-rose-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <form onSubmit={addState} className="flex gap-1.5">
                <input
                  type="text"
                  value={newStateName}
                  onChange={(e) => setNewStateName(e.target.value)}
                  placeholder="New state (e.g. S_ERR)"
                  className="flex-1 px-2 py-1 rounded bg-[#0d1117] border border-[#263042] font-mono"
                />
                <select
                  value={newStateOut}
                  onChange={(e) => setNewStateOut(e.target.value)}
                  className="px-2 py-1 rounded bg-[#0d1117] border border-[#263042] font-mono"
                >
                  <option value="0">out=0</option>
                  <option value="1">out=1</option>
                </select>
                <button type="submit" className="px-2.5 py-1 rounded bg-cyan-500 text-slate-950 font-semibold inline-flex items-center gap-1">
                  <Plus className="w-3.5 h-3.5" /> State
                </button>
              </form>

              <form onSubmit={addTransition} className="pt-2 border-t border-[#263042] space-y-1.5">
                <div className="font-semibold text-slate-300">Add Transition</div>
                <div className={`grid ${machineType === 'mealy' ? 'grid-cols-4' : 'grid-cols-3'} gap-1.5`}>
                  <select aria-label="Transition From State" value={trFrom} onChange={(e) => setTrFrom(e.target.value)} className="px-1.5 py-1 rounded bg-[#0d1117] border border-[#263042] font-mono">
                    {states.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                  <select aria-label="Transition To State" value={trTo} onChange={(e) => setTrTo(e.target.value)} className="px-1.5 py-1 rounded bg-[#0d1117] border border-[#263042] font-mono">
                    {states.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                  <select aria-label="Transition Condition" value={trCond} onChange={(e) => setTrCond(e.target.value)} className="px-1.5 py-1 rounded bg-[#0d1117] border border-[#263042] font-mono">
                    <option value="1">in=1</option>
                    <option value="0">in=0</option>
                    <option value="*">always</option>
                  </select>
                  {machineType === 'mealy' && (
                    <select aria-label="Mealy Output" value={trMealy} onChange={(e) => setTrMealy(e.target.value)} className="px-1.5 py-1 rounded bg-[#0d1117] border border-[#263042] font-mono">
                      <option value="0">out=0</option>
                      <option value="1">out=1</option>
                    </select>
                  )}
                </div>
                <button type="submit" className="w-full py-1 rounded border border-cyan-500/40 text-cyan-300 hover:bg-cyan-500/15 font-medium">
                  + Add Transition
                </button>
              </form>
            </div>

            {/* Generated Verilog Code */}
            <div className="rounded-lg border border-[#263042] bg-[#111827] p-4 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-100 flex items-center gap-1.5">
                  <Code2 className="w-4 h-4 text-cyan-300" /> Generated Verilog RTL
                </span>
                <span className="font-mono text-[11px] text-emerald-300">{machineType.toUpperCase()} Style</span>
              </div>
              <pre className="p-3 rounded bg-[#0d1117] border border-[#263042] font-mono text-[11px] text-slate-200 max-h-80 overflow-auto leading-relaxed">
                {generatedVerilog}
              </pre>
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
};

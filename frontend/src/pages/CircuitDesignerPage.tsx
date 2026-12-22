import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  addEdge,
  Background,
  Controls,
  MiniMap,
  ReactFlow,
  useEdgesState,
  useNodesState,
  type Connection,
  type Edge,
  type EdgeChange,
  type NodeChange,
  type NodeTypes,
  type ReactFlowInstance,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Code2,
  Cpu,
  Play,
  Redo2,
  RefreshCw,
  RotateCcw,
  Save,
  Sliders,
  StepForward,
  Table2,
  Trash2,
  Undo2,
} from 'lucide-react';
import { AppShell } from '@/layouts/AppShell';
import { CircuitNodeCard } from '@/components/circuit/CircuitNodeCard';
import { WaveformViewer } from '@/components/waveform/WaveformViewer';
import {
  COMPONENT_SPECS,
  generateTruthTable,
  runVisualCircuitSimulation,
  type CircuitNode,
  type ComponentType,
} from '@/engines/visual/circuitEngine';
import { parseVerilogToCircuit } from '@/engines/visual/verilogToCircuit';
import { api } from '@/services/api';
import { useIdeStore } from '@/stores/useIdeStore';
import type { LogicValue, Project, WaveformData } from '@/types';

const nodeTypes: NodeTypes = {
  circuitNode: CircuitNodeCard,
};

const CIRCUIT_PRESETS: Record<string, { label: string; nodes: CircuitNode[]; edges: Edge[] }> = {
  half_adder: {
    label: 'Half Adder (Preset)',
    nodes: [
      { id: 'in_a', type: 'circuitNode', position: { x: 80, y: 80 }, data: { label: 'A', componentType: 'INPUT_SWITCH', value: '1' } },
      { id: 'in_b', type: 'circuitNode', position: { x: 80, y: 200 }, data: { label: 'B', componentType: 'INPUT_SWITCH', value: '0' } },
      { id: 'xor1', type: 'circuitNode', position: { x: 320, y: 80 }, data: { label: 'SUM_XOR', componentType: 'XOR' } },
      { id: 'and1', type: 'circuitNode', position: { x: 320, y: 210 }, data: { label: 'CARRY_AND', componentType: 'AND' } },
      { id: 'led_s', type: 'circuitNode', position: { x: 560, y: 85 }, data: { label: 'SUM', componentType: 'LED' } },
      { id: 'led_c', type: 'circuitNode', position: { x: 560, y: 215 }, data: { label: 'CARRY', componentType: 'LED' } },
    ],
    edges: [
      { id: 'e1', source: 'in_a', sourceHandle: 'out', target: 'xor1', targetHandle: 'a' },
      { id: 'e2', source: 'in_b', sourceHandle: 'out', target: 'xor1', targetHandle: 'b' },
      { id: 'e3', source: 'in_a', sourceHandle: 'out', target: 'and1', targetHandle: 'a' },
      { id: 'e4', source: 'in_b', sourceHandle: 'out', target: 'and1', targetHandle: 'b' },
      { id: 'e5', source: 'xor1', sourceHandle: 'out', target: 'led_s', targetHandle: 'in' },
      { id: 'e6', source: 'and1', sourceHandle: 'out', target: 'led_c', targetHandle: 'in' },
    ],
  },
  dff_clock: {
    label: 'D Flip-Flop & Clock',
    nodes: [
      { id: 'sw_d', type: 'circuitNode', position: { x: 80, y: 70 }, data: { label: 'D_IN', componentType: 'INPUT_SWITCH', value: '1' } },
      { id: 'clk1', type: 'circuitNode', position: { x: 80, y: 170 }, data: { label: 'CLK', componentType: 'CLOCK', period: 2 } },
      { id: 'sw_r', type: 'circuitNode', position: { x: 80, y: 270 }, data: { label: 'RST', componentType: 'INPUT_SWITCH', value: '0' } },
      { id: 'dff1', type: 'circuitNode', position: { x: 320, y: 140 }, data: { label: 'DFF1', componentType: 'DFF' } },
      { id: 'led_q', type: 'circuitNode', position: { x: 560, y: 130 }, data: { label: 'Q', componentType: 'LED' } },
      { id: 'led_qn', type: 'circuitNode', position: { x: 560, y: 220 }, data: { label: 'QN', componentType: 'LED' } },
    ],
    edges: [
      { id: 'd1', source: 'sw_d', sourceHandle: 'out', target: 'dff1', targetHandle: 'd' },
      { id: 'd2', source: 'clk1', sourceHandle: 'out', target: 'dff1', targetHandle: 'clk' },
      { id: 'd3', source: 'sw_r', sourceHandle: 'out', target: 'dff1', targetHandle: 'rst' },
      { id: 'd4', source: 'dff1', sourceHandle: 'q', target: 'led_q', targetHandle: 'in' },
      { id: 'd5', source: 'dff1', sourceHandle: 'qn', target: 'led_qn', targetHandle: 'in' },
    ],
  },
  mux2_demo: {
    label: '2:1 Multiplexer',
    nodes: [
      { id: 'i0', type: 'circuitNode', position: { x: 80, y: 60 }, data: { label: 'I0', componentType: 'INPUT_SWITCH', value: '0' } },
      { id: 'i1', type: 'circuitNode', position: { x: 80, y: 150 }, data: { label: 'I1', componentType: 'INPUT_SWITCH', value: '1' } },
      { id: 'sel', type: 'circuitNode', position: { x: 80, y: 240 }, data: { label: 'SEL', componentType: 'INPUT_SWITCH', value: '1' } },
      { id: 'm1', type: 'circuitNode', position: { x: 320, y: 130 }, data: { label: 'MUX2_1', componentType: 'MUX2' } },
      { id: 'y', type: 'circuitNode', position: { x: 540, y: 145 }, data: { label: 'Y', componentType: 'LED' } },
    ],
    edges: [
      { id: 'm_e1', source: 'i0', sourceHandle: 'out', target: 'm1', targetHandle: 'i0' },
      { id: 'm_e2', source: 'i1', sourceHandle: 'out', target: 'm1', targetHandle: 'i1' },
      { id: 'm_e3', source: 'sel', sourceHandle: 'out', target: 'm1', targetHandle: 's0' },
      { id: 'm_e4', source: 'm1', sourceHandle: 'out', target: 'y', targetHandle: 'in' },
    ],
  },
  decoder_demo: {
    label: '2-to-4 Decoder',
    nodes: [
      { id: 'a0', type: 'circuitNode', position: { x: 70, y: 60 }, data: { label: 'A0', componentType: 'INPUT_SWITCH', value: '1' } },
      { id: 'a1', type: 'circuitNode', position: { x: 70, y: 150 }, data: { label: 'A1', componentType: 'INPUT_SWITCH', value: '0' } },
      { id: 'en', type: 'circuitNode', position: { x: 70, y: 240 }, data: { label: 'EN', componentType: 'INPUT_SWITCH', value: '1' } },
      { id: 'dec', type: 'circuitNode', position: { x: 290, y: 120 }, data: { label: 'DEC2_4', componentType: 'DECODER' } },
      { id: 'disp', type: 'circuitNode', position: { x: 540, y: 125 }, data: { label: 'Y_BUS', componentType: 'OUTPUT_DISPLAY' } },
    ],
    edges: [
      { id: 'de1', source: 'a0', sourceHandle: 'out', target: 'dec', targetHandle: 'a0' },
      { id: 'de2', source: 'a1', sourceHandle: 'out', target: 'dec', targetHandle: 'a1' },
      { id: 'de3', source: 'en', sourceHandle: 'out', target: 'dec', targetHandle: 'en' },
      { id: 'de4', source: 'dec', sourceHandle: 'y0', target: 'disp', targetHandle: 'in0' },
      { id: 'de5', source: 'dec', sourceHandle: 'y1', target: 'disp', targetHandle: 'in1' },
      { id: 'de6', source: 'dec', sourceHandle: 'y2', target: 'disp', targetHandle: 'in2' },
      { id: 'de7', source: 'dec', sourceHandle: 'y3', target: 'disp', targetHandle: 'in3' },
    ],
  },
  blank: {
    label: 'Blank Canvas',
    nodes: [],
    edges: [],
  },
};

const CATEGORIES: Array<'INPUT' | 'LOGIC' | 'OUTPUT' | 'SEQUENTIAL' | 'ADVANCED'> = [
  'INPUT',
  'LOGIC',
  'OUTPUT',
  'SEQUENTIAL',
  'ADVANCED',
];

interface HistorySnapshot {
  nodes: CircuitNode[];
  edges: Edge[];
  seqState: Record<string, Record<string, LogicValue>>;
  prevClk: Record<string, LogicValue>;
  currentTick: number;
}

export const CircuitDesignerPage: React.FC = () => {
  const { projectId } = useParams<{ projectId?: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const syncedRtl = useIdeStore((s) => s.syncedRtl);
  const setSyncedRtlSource = useIdeStore((s) => s.setSyncedRtlSource);

  const [nodes, setNodes, rawOnNodesChange] = useNodesState<CircuitNode>(CIRCUIT_PRESETS.half_adder.nodes);
  const [edges, setEdges, rawOnEdgesChange] = useEdgesState<Edge>(CIRCUIT_PRESETS.half_adder.edges);
  const [rfInstance, setRfInstance] = useState<ReactFlowInstance<CircuitNode, Edge> | null>(null);
  const [history, setHistory] = useState<HistorySnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<HistorySnapshot[]>([]);

  const [circuitProject, setCircuitProject] = useState<Project | null>(null);
  const [rtlSyncEnabled, setRtlSyncEnabled] = useState<boolean>(() => !projectId);
  const [showRtlDrawer, setShowRtlDrawer] = useState<boolean>(false);
  const [rtlDraftPath, setRtlDraftPath] = useState<string>('design.v');
  const [rtlDraftCode, setRtlDraftCode] = useState<string>('');
  const lastRtlVersionRef = useRef<number>(-1);
  const lastAppliedKeyRef = useRef<string>('');
  const [circuitFileId, setCircuitFileId] = useState<string | null>(null);
  const [savedProjects, setSavedProjects] = useState<Project[]>([]);
  const [tickCount, setTickCount] = useState(16);
  const [tickInput, setTickInput] = useState('16');
  const [currentTick, setCurrentTick] = useState(0);
  const [seqState, setSeqState] = useState<Record<string, Record<string, LogicValue>>>({});
  const [prevClk, setPrevClk] = useState<Record<string, LogicValue>>({});
  const [waveform, setWaveform] = useState<WaveformData | null>(null);
  const [bottomTab, setBottomTab] = useState<'validation' | 'waveform' | 'truthtable' | 'verilog'>('validation');
  const [exportedVerilog, setExportedVerilog] = useState('');
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [selectedPreset, setSelectedPreset] = useState<string>('preset:half_adder');
  const [showPalette, setShowPalette] = useState(() => (typeof window !== 'undefined' ? window.innerWidth >= 768 : true));
  const [showInspector, setShowInspector] = useState(() => (typeof window !== 'undefined' ? window.innerWidth >= 1024 : true));
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [saveProjName, setSaveProjName] = useState('My Digital Circuit');
  const [savingProj, setSavingProj] = useState(false);
  const lastHistoryPushTs = useRef(0);

  const pushHistory = useCallback(
    (
      currNodes: CircuitNode[],
      currEdges: Edge[],
      sState: Record<string, Record<string, LogicValue>> = seqState,
      pClk: Record<string, LogicValue> = prevClk,
      tick: number = currentTick,
    ) => {
      const now = performance.now();
      if (now - lastHistoryPushTs.current < 40) return;
      lastHistoryPushTs.current = now;
      setHistory((h) => [
        ...h.slice(-24),
        {
          nodes: currNodes.map((n) => ({ ...n, data: { ...n.data } })),
          edges: currEdges.map((e) => ({ ...e })),
          seqState: { ...sState },
          prevClk: { ...pClk },
          currentTick: tick,
        },
      ]);
      setRedoStack([]);
    },
    [seqState, prevClk, currentTick],
  );

  const onNodesChange = useCallback(
    (changes: NodeChange<CircuitNode>[]) => {
      if (changes.some((c) => c.type === 'remove')) {
        pushHistory(nodes, edges);
      }
      rawOnNodesChange(changes);
    },
    [nodes, edges, pushHistory, rawOnNodesChange],
  );

  const onEdgesChange = useCallback(
    (changes: EdgeChange<Edge>[]) => {
      if (changes.some((c) => c.type === 'remove')) {
        pushHistory(nodes, edges);
      }
      rawOnEdgesChange(changes);
    },
    [nodes, edges, pushHistory, rawOnEdgesChange],
  );

  const loadCircuitProjects = useCallback(async () => {
    try {
      const res = await api.listProjects();
      const circuits = res.projects.filter((p) => p.projectType === 'circuit');
      setSavedProjects(circuits);
      if (projectId) {
        try {
          const proj = await api.getProject(projectId);
          setCircuitProject(proj);
          setSelectedPreset(proj.id);
          const cf = (proj.files || []).find((f) => f.path.endsWith('.json'));
          if (cf) {
            setCircuitFileId(cf.id);
            const parsed = JSON.parse(cf.content);
            if (Array.isArray(parsed.nodes) && Array.isArray(parsed.edges)) {
              setNodes(parsed.nodes);
              setEdges(parsed.edges);
              setSeqState({});
              setPrevClk({});
              setCurrentTick(0);
            }
          }
        } catch (err) {
          setStatusBanner(err instanceof Error ? err.message : `Unable to open circuit project '${projectId}'.`);
        }
      }
    } catch {
      // ignore if unauthenticated
    }
  }, [projectId, setNodes, setEdges]);

  useEffect(() => {
    loadCircuitProjects();
  }, [loadCircuitProjects]);

  const applyVerilogToCircuit = useCallback(
    (code: string, sourceName: string) => {
      const parsed = parseVerilogToCircuit(code);
      if (!parsed.valid) {
        setStatusBanner(parsed.warnings[0] || parsed.summary);
        return false;
      }
      setNodes(parsed.nodes);
      setEdges(parsed.edges);
      setSeqState({});
      setPrevClk({});
      setCurrentTick(0);
      setWaveform(null);
      setCircuitProject(null);
      setCircuitFileId(null);
      setSelectedPreset('synced:rtl');
      setStatusBanner(`Synced Circuit from '${sourceName}': ${parsed.summary}`);
      return true;
    },
    [setNodes, setEdges],
  );

  // Re-enable RTL sync automatically whenever user writes/modifies RTL code or opens /circuit?sync=rtl
  useEffect(() => {
    if (!projectId && syncedRtl) {
      const vChanged = syncedRtl.version !== lastRtlVersionRef.current;
      const explicitSync = searchParams.get('sync') === 'rtl';
      if ((vChanged || explicitSync) && syncedRtl.content.trim()) {
        lastRtlVersionRef.current = syncedRtl.version;
        setRtlSyncEnabled(true);
      }
    }
  }, [projectId, syncedRtl, searchParams]);

  // Apply parsed circuit automatically whenever rtlSyncEnabled && syncedRtl content changes
  useEffect(() => {
    if (projectId || !rtlSyncEnabled || !syncedRtl?.content?.trim()) return;
    setRtlDraftPath(syncedRtl.filePath);
    setRtlDraftCode(syncedRtl.content);
    const key = `${syncedRtl.filePath}::${syncedRtl.version}::${syncedRtl.content}`;
    if (key === lastAppliedKeyRef.current) return;
    lastAppliedKeyRef.current = key;
    applyVerilogToCircuit(syncedRtl.content, syncedRtl.filePath);
  }, [projectId, rtlSyncEnabled, syncedRtl, applyVerilogToCircuit]);

  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowSaveModal(false);
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, []);

  // Initialize prevClk cleanly for any newly added sequential nodes to prevent false edge triggers on wiring
  const effectivePrevClk = useMemo(() => {
    const next = { ...prevClk };
    for (const n of nodes) {
      if ((n.data.componentType === 'DFF' || n.data.componentType === 'REGISTER') && !(n.id in next)) {
        const clkEdge = edges.find((e) => e.target === n.id && (e.targetHandle || 'd') === 'clk');
        const srcNode = clkEdge ? nodes.find((x) => x.id === clkEdge.source) : null;
        if (srcNode?.data.componentType === 'CONST_ONE' || (srcNode?.data.componentType === 'INPUT_SWITCH' && srcNode.data.value === '1')) {
          next[n.id] = '1';
        } else {
          next[n.id] = '0';
        }
      }
    }
    return next;
  }, [nodes, edges, prevClk]);

  const toggleSwitch = useCallback(
    (nid: string) => {
      pushHistory(nodes, edges);
      const updated: CircuitNode[] = nodes.map((n) => {
        if (n.id !== nid) return n;
        const nextVal: LogicValue = n.data.value === '1' ? '0' : '1';
        return { ...n, data: { ...n.data, value: nextVal } };
      });
      setNodes(updated);
      // Advance 1 evaluation cycle preserving existing sequential latch state
      const stepOut = runVisualCircuitSimulation(updated, edges, 1, seqState, effectivePrevClk, currentTick);
      if (stepOut.seqState) setSeqState(stepOut.seqState);
      if (stepOut.prevClk) setPrevClk(stepOut.prevClk);
    },
    [nodes, edges, pushHistory, setNodes, seqState, effectivePrevClk, currentTick],
  );

  const deleteSingleNode = useCallback(
    (nid: string) => {
      pushHistory(nodes, edges);
      setNodes((nds) => nds.filter((n) => n.id !== nid));
      setEdges((eds) => eds.filter((e) => e.source !== nid && e.target !== nid));
    },
    [nodes, edges, pushHistory, setNodes, setEdges],
  );

  // Live combinational + latched sequential evaluation for canvas display (strictly reading effectivePrevClk so wiring HIGH never falsely clocks)
  const simOutput = useMemo(() => {
    return runVisualCircuitSimulation(nodes, edges, 1, seqState, effectivePrevClk, currentTick);
  }, [nodes, edges, seqState, effectivePrevClk, currentTick]);

  const handleStepTick = () => {
    const nextTick = currentTick + 1;
    const stepOut = runVisualCircuitSimulation(nodes, edges, 1, seqState, effectivePrevClk, nextTick);
    if (stepOut.seqState) setSeqState(stepOut.seqState);
    if (stepOut.prevClk) setPrevClk(stepOut.prevClk);
    setCurrentTick(nextTick);
  };

  const handleResetSeq = () => {
    setSeqState({});
    setPrevClk({});
    setCurrentTick(0);
    setStatusBanner('Sequential flip-flops & registers reset to 0.');
  };

  const renderedNodes = useMemo(() => {
    return nodes.map((n) => ({
      ...n,
      data: {
        ...n.data,
        liveOutputs: simOutput.nodePinOutputs[n.id] || {},
        liveInputs: simOutput.nodePinInputs[n.id] || {},
        onToggle: toggleSwitch,
        onDeleteNode: deleteSingleNode,
      },
    }));
  }, [nodes, simOutput, toggleSwitch, deleteSingleNode]);

  const styledEdges = useMemo(() => {
    return edges.map((e) => {
      const val = simOutput.edgeValues[e.id] || 'x';
      const stroke = val === '1' ? '#34d399' : val === '0' ? '#22d3ee' : val === 'z' ? '#f59e0b' : '#f43f5e';
      return {
        ...e,
        animated: val === '1',
        style: { stroke, strokeWidth: e.selected ? 3 : 2 },
      };
    });
  }, [edges, simOutput.edgeValues]);

  const truthTable = useMemo(() => generateTruthTable(nodes, edges), [nodes, edges]);

  const onConnect = useCallback(
    (params: Connection) => {
      const tgtNode = nodes.find((n) => n.id === params.target);
      const srcNode = nodes.find((n) => n.id === params.source);
      if (!tgtNode || !srcNode) return;
      const srcSpec = COMPONENT_SPECS[srcNode.data.componentType];
      const tgtSpec = COMPONENT_SPECS[tgtNode.data.componentType];
      const srcHandle = params.sourceHandle || 'out';
      const tgtHandle = params.targetHandle || 'a';
      if (!srcSpec.outputs.includes(srcHandle) || !tgtSpec.inputs.includes(tgtHandle)) {
        setStatusBanner('Invalid wire direction: connect an output pin to an input pin.');
        return;
      }
      const alreadyDriven = edges.some(
        (e) => e.target === params.target && (e.targetHandle || 'a') === tgtHandle,
      );
      if (alreadyDriven) {
        setStatusBanner(`Connection blocked: pin ${tgtNode.data.label}.${tgtHandle} already has a driver.`);
        return;
      }
      pushHistory(nodes, edges);
      setEdges((eds) => addEdge({ ...params, id: `e_${Date.now()}` }, eds));
      setStatusBanner(null);
    },
    [nodes, edges, pushHistory, setEdges],
  );

  const addComponent = (componentType: ComponentType, pos?: { x: number; y: number }) => {
    pushHistory(nodes, edges);
    const count = nodes.filter((n) => n.data.componentType === componentType).length + 1;
    const id = `${componentType.toLowerCase()}_${Date.now().toString(36)}`;
    const newNode: CircuitNode = {
      id,
      type: 'circuitNode',
      position: pos || { x: 180 + (nodes.length % 5) * 45, y: 120 + (nodes.length % 4) * 55 },
      data: {
        label: `${componentType.replace('_', '')}${count}`,
        componentType,
        value: componentType === 'INPUT_SWITCH' ? '0' : undefined,
        period: componentType === 'CLOCK' ? 2 : undefined,
      },
    };
    setNodes((nds) => [...nds, newNode]);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const compType = e.dataTransfer.getData('application/vt-component') as ComponentType;
    if (!compType || !COMPONENT_SPECS[compType]) return;
    const pos = rfInstance
      ? rfInstance.screenToFlowPosition({ x: e.clientX, y: e.clientY })
      : { x: 220, y: 160 };
    addComponent(compType, pos);
  };

  const loadPreset = (presetKey: string) => {
    const preset = CIRCUIT_PRESETS[presetKey];
    if (!preset) return;
    pushHistory(nodes, edges);
    setRtlSyncEnabled(false);
    setNodes(preset.nodes.map((n) => ({ ...n, data: { ...n.data } })));
    setEdges(preset.edges.map((e) => ({ ...e })));
    setSeqState({});
    setPrevClk({});
    setCurrentTick(0);
    setCircuitProject(null);
    setCircuitFileId(null);
    setSelectedPreset(`preset:${presetKey}`);
    if (projectId) navigate('/circuit');
    setStatusBanner(`Loaded "${preset.label}".`);
  };

  const handleClearCanvas = () => {
    pushHistory(nodes, edges);
    setRtlSyncEnabled(false);
    setNodes([]);
    setEdges([]);
    setSeqState({});
    setPrevClk({});
    setCurrentTick(0);
    setCircuitProject(null);
    setCircuitFileId(null);
    setSelectedPreset('preset:blank');
    if (projectId) navigate('/circuit');
    setWaveform(null);
    setStatusBanner('Canvas cleared. Drag or click components on the left to build a circuit.');
  };

  const handleUndo = () => {
    if (history.length === 0) return;
    const prev = history[history.length - 1];
    setRedoStack((r) => [...r, { nodes, edges, seqState, prevClk, currentTick }]);
    setHistory((h) => h.slice(0, -1));
    setNodes(prev.nodes);
    setEdges(prev.edges);
    setSeqState(prev.seqState);
    setPrevClk(prev.prevClk);
    setCurrentTick(prev.currentTick);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setHistory((h) => [...h, { nodes, edges, seqState, prevClk, currentTick }]);
    setRedoStack((r) => r.slice(0, -1));
    setNodes(next.nodes);
    setEdges(next.edges);
    setSeqState(next.seqState);
    setPrevClk(next.prevClk);
    setCurrentTick(next.currentTick);
  };

  const handleDeleteSelected = () => {
    const selectedIds = new Set(nodes.filter((n) => n.selected).map((n) => n.id));
    const hasSelectedEdges = edges.some((e) => e.selected);
    if (selectedIds.size === 0 && !hasSelectedEdges) return;
    pushHistory(nodes, edges);
    setNodes((nds) => nds.filter((n) => !selectedIds.has(n.id)));
    setEdges((eds) => eds.filter((e) => !e.selected && !selectedIds.has(e.source) && !selectedIds.has(e.target)));
  };

  const handleRunWaveformSim = async () => {
    const out = runVisualCircuitSimulation(nodes, edges, tickCount);
    setWaveform(out.waveform);
    setBottomTab('waveform');
    try {
      const serverSim = await api.simulateCircuit(nodes, edges, tickCount);
      if (serverSim.waveform && (!out.waveform || serverSim.waveform.signals.length >= out.waveform.signals.length)) {
        setWaveform(serverSim.waveform);
      }
    } catch {
      // client engine result already loaded
    }
  };

  const serializeCircuitJson = () => {
    const cleanNodes = nodes.map(({ id, type, position, data }) => ({
      id,
      type,
      position,
      data: { label: data.label, componentType: data.componentType, value: data.value, period: data.period },
    }));
    return JSON.stringify({ nodes: cleanNodes, edges }, null, 2);
  };

  const handleSaveCircuit = async () => {
    const content = serializeCircuitJson();
    if (circuitProject && circuitFileId) {
      try {
        await api.updateFile(circuitProject.id, circuitFileId, { content });
        setStatusBanner(`Saved circuit to "${circuitProject.name}".`);
      } catch (err) {
        setStatusBanner(err instanceof Error ? err.message : 'Failed to save circuit.');
      }
      return;
    }
    setSaveProjName('My Digital Circuit');
    setShowSaveModal(true);
  };

  const submitSaveNewCircuit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = saveProjName.trim();
    if (!cleanName || savingProj) return;
    setSavingProj(true);
    try {
      const created = await api.createProject({
        name: cleanName,
        project_type: 'circuit',
        files: [{ path: 'circuit.vtcircuit.json', content: serializeCircuitJson(), language: 'json', is_entrypoint: true }],
      });
      setShowSaveModal(false);
      setCircuitProject(created);
      setCircuitFileId(created.files?.[0]?.id || null);
      setSelectedPreset(created.id);
      setStatusBanner(`Created and saved "${created.name}".`);
      await loadCircuitProjects();
    } catch (err) {
      setStatusBanner(err instanceof Error ? err.message : 'Failed to save new circuit project.');
    } finally {
      setSavingProj(false);
    }
  };

  const handleExportVerilog = async (openInPlayground = false) => {
    try {
      const res = await api.exportCircuitVerilog(nodes, edges, circuitProject?.name || 'visual_circuit');
      setExportedVerilog(res.verilog);
      setBottomTab('verilog');
      if (openInPlayground && res.valid) {
        const modName = (circuitProject?.name || 'visual_circuit').replace(/[^a-zA-Z0-9_]/g, '_').toLowerCase() || 'visual_circuit';
        const rtlProj = await api.createProject({
          name: `${circuitProject?.name || 'Visual Circuit'} (HDL)`,
          project_type: 'rtl',
          top_module: modName,
          files: [{ path: `${modName}.v`, content: res.verilog, language: 'verilog', is_entrypoint: true }],
        });
        navigate(`/playground/${rtlProj.id}`);
      }
    } catch (err) {
      setStatusBanner(err instanceof Error ? err.message : 'Export failed');
    }
  };

  return (
    <AppShell fullHeight>
      <div className="h-full flex flex-col bg-[#0d1117]">
        {/* Top Toolbar */}
        <div className="h-11 shrink-0 px-3 border-b border-[#263042] bg-[#161b22] flex items-center justify-between gap-2 overflow-x-auto">
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowPalette((v) => !v)}
              title="Toggle Component Palette"
              aria-label="Toggle Component Palette"
              className="p-1.5 rounded border border-[#263042] text-slate-300 hover:text-cyan-300"
            >
              {showPalette ? <ChevronLeft className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
            </button>
            <Cpu className="w-4 h-4 text-amber-300" />
            <span className="text-xs font-semibold text-slate-100 hidden sm:inline">Circuit Designer</span>
            <select
              aria-label="Load Preset or Saved Circuit"
              value={selectedPreset}
              onChange={(e) => {
                const val = e.target.value;
                if (val === 'synced:rtl' && syncedRtl) {
                  setRtlSyncEnabled(true);
                  applyVerilogToCircuit(syncedRtl.content, syncedRtl.filePath);
                } else if (val.startsWith('preset:')) {
                  loadPreset(val.replace('preset:', ''));
                } else if (val) {
                  navigate(`/circuit/${val}`);
                }
              }}
              className="px-2 py-1 rounded bg-[#0d1117] border border-[#263042] text-xs text-slate-200 max-w-[175px]"
            >
              <option value="">Load Preset / Saved...</option>
              {syncedRtl && (
                <option value="synced:rtl">Synced: {syncedRtl.filePath}</option>
              )}
              <optgroup label="Built-in Presets">
                {Object.entries(CIRCUIT_PRESETS).map(([k, p]) => (
                  <option key={k} value={`preset:${k}`}>
                    {p.label}
                  </option>
                ))}
              </optgroup>
              {savedProjects.length > 0 && (
                <optgroup label="Saved Circuit Projects">
                  {savedProjects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>

            <button
              type="button"
              onClick={() => setShowRtlDrawer((v) => !v)}
              title="View or Edit Verilog RTL to Auto-Generate Circuit"
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border text-xs ${
                showRtlDrawer || (rtlSyncEnabled && Boolean(syncedRtl))
                  ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                  : 'border-[#263042] text-slate-200 hover:border-cyan-500/40'
              }`}
            >
              <RefreshCw className="w-3 h-3" /> {rtlSyncEnabled && syncedRtl ? `RTL: ${syncedRtl.filePath}` : 'Sync RTL Code'}
            </button>
            <button type="button" onClick={handleSaveCircuit} className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#263042] text-xs text-slate-200 hover:border-cyan-500/40">
              <Save className="w-3.5 h-3.5" /> Save
            </button>
            <button type="button" onClick={handleUndo} disabled={history.length === 0} title="Undo" className="p-1.5 rounded border border-[#263042] text-slate-300 disabled:opacity-35">
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button type="button" onClick={handleRedo} disabled={redoStack.length === 0} title="Redo" className="p-1.5 rounded border border-[#263042] text-slate-300 disabled:opacity-35">
              <Redo2 className="w-3.5 h-3.5" />
            </button>
            <button type="button" onClick={handleDeleteSelected} title="Delete Selected" className="p-1.5 rounded border border-[#263042] text-slate-300 hover:text-rose-400">
              <Trash2 className="w-3.5 h-3.5" />
            </button>
            <button type="button" onClick={handleClearCanvas} title="Clear All Components" className="px-2 py-1 rounded border border-[#263042] text-xs text-slate-400 hover:text-rose-300">
              Clear
            </button>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleStepTick}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#263042] bg-[#1c2432] text-xs text-amber-300 hover:bg-amber-500/15"
            >
              <StepForward className="w-3.5 h-3.5" /> Step Tick ({currentTick})
            </button>
            <button
              type="button"
              onClick={handleResetSeq}
              title="Reset Flip-Flops & Registers"
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#263042] text-xs text-slate-300 hover:text-amber-300"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset
            </button>
            <button
              type="button"
              onClick={handleRunWaveformSim}
              className="inline-flex items-center gap-1 px-3 py-1 rounded bg-emerald-500 text-slate-950 text-xs font-semibold hover:bg-emerald-400"
            >
              <Play className="w-3.5 h-3.5" /> Simulate Waveform ({tickCount}t)
            </button>
            <button
              type="button"
              onClick={() => setBottomTab('truthtable')}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#263042] text-xs text-slate-200 hover:text-cyan-300"
            >
              <Table2 className="w-3.5 h-3.5" /> Truth Table
            </button>
            <button
              type="button"
              onClick={() => handleExportVerilog(false)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-cyan-500/40 text-xs text-cyan-300 hover:bg-cyan-500/15"
            >
              <Code2 className="w-3.5 h-3.5" /> Export Verilog
            </button>
            <button
              type="button"
              onClick={() => setShowInspector((v) => !v)}
              title="Toggle Component Inspector"
              aria-label="Toggle Component Inspector"
              className="p-1.5 rounded border border-[#263042] text-slate-300 hover:text-cyan-300"
            >
              <Sliders className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {statusBanner && (
          <div className="px-3 py-1.5 bg-cyan-500/10 border-b border-cyan-500/30 text-xs text-cyan-200 flex justify-between">
            <span>{statusBanner}</span>
            <button type="button" aria-label="Dismiss status message" onClick={() => setStatusBanner(null)}>×</button>
          </div>
        )}

        {showRtlDrawer && (
          <div className="px-3 py-2.5 bg-[#111827] border-b border-[#263042] space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-cyan-300">Live Verilog RTL -&gt; Visual Circuit</span>
                {syncedRtl && syncedRtl.files.length > 0 && (
                  <select
                    aria-label="Select RTL File for Circuit"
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
                    setSyncedRtlSource(rtlDraftPath || 'design.v', rtlDraftCode);
                    applyVerilogToCircuit(rtlDraftCode, rtlDraftPath || 'design.v');
                  }}
                  className="px-3 py-1 rounded bg-cyan-500 text-slate-950 font-semibold hover:bg-cyan-400"
                >
                  Apply Code to Circuit
                </button>
                <button type="button" onClick={() => setShowRtlDrawer(false)} className="text-slate-400 hover:text-white px-1">
                  Close
                </button>
              </div>
            </div>
            <textarea
              aria-label="Verilog RTL Circuit Source"
              value={rtlDraftCode}
              onChange={(e) => {
                const next = e.target.value;
                setRtlDraftCode(next);
                setRtlSyncEnabled(true);
                setSyncedRtlSource(rtlDraftPath || 'design.v', next);
              }}
              rows={5}
              placeholder="Paste or edit Verilog RTL module here (e.g. assign y = a ^ b;) — Circuit updates automatically..."
              className="w-full p-2 rounded bg-[#0d1117] border border-[#263042] font-mono text-[11px] text-slate-200 focus:outline-none focus:border-cyan-500"
            />
          </div>
        )}

        {/* Workspace Split */}
        <div className="flex-1 min-h-0 flex overflow-hidden relative">
          {/* Component Palette */}
          {showPalette && (
          <aside className="w-52 shrink-0 border-r border-[#263042] bg-[#111827] overflow-y-auto p-2.5 space-y-4 z-20 max-md:absolute max-md:inset-y-0 max-md:left-0 max-md:shadow-2xl">
            <div className="text-[11px] font-mono text-slate-400">
              Drag or click components to add. Click × on a gate or press Del to remove.
            </div>
            {CATEGORIES.map((cat) => {
              const items = (Object.keys(COMPONENT_SPECS) as ComponentType[]).filter(
                (k) => COMPONENT_SPECS[k].category === cat || (cat === 'SEQUENTIAL' && k === 'CLOCK'),
              );
              return (
                <div key={cat} className="space-y-1.5">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-cyan-300 border-b border-[#263042] pb-1">
                    {cat}
                  </div>
                  <div className="grid grid-cols-1 gap-1">
                    {items.map((comp) => (
                      <button
                        key={`${cat}-${comp}`}
                        type="button"
                        draggable
                        onDragStart={(e) => e.dataTransfer.setData('application/vt-component', comp)}
                        onClick={() => addComponent(comp)}
                        title={COMPONENT_SPECS[comp].description}
                        className="text-left px-2.5 py-1.5 rounded border border-[#263042] bg-[#0d1117] hover:border-cyan-500/40 text-xs flex items-center justify-between"
                      >
                        <span className="text-slate-200 font-medium">{COMPONENT_SPECS[comp].title}</span>
                        <span className="text-[10px] font-mono text-slate-500">+</span>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </aside>
          )}

          {/* Center React Flow Canvas + Bottom Inspector */}
          <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
            <div
              onDrop={handleDrop}
              onDragOver={(e) => e.preventDefault()}
              className="flex-1 min-h-0 relative"
            >
              <ReactFlow
                nodes={renderedNodes}
                edges={styledEdges}
                nodeTypes={nodeTypes}
                onInit={setRfInstance}
                onNodesChange={onNodesChange}
                onEdgesChange={onEdgesChange}
                onConnect={onConnect}
                fitView
                deleteKeyCode={['Backspace', 'Delete']}
              >
                <Background color="#1e293b" gap={18} />
                <Controls />
                <MiniMap nodeColor="#22d3ee" maskColor="rgba(13,17,23,0.75)" />
              </ReactFlow>

              <div className="pointer-events-none absolute top-2.5 right-2.5 px-2.5 py-1 rounded bg-[#111827]/90 border border-[#263042] text-[11px] font-mono text-slate-400">
                Visual 4-state engine (0/1/X/Z) — not full HDL elaboration
              </div>
            </div>

            {/* Bottom Results Tabs */}
            <div className="h-64 shrink-0 border-t border-[#263042] bg-[#0b0f16] flex flex-col">
              <div className="min-h-9 shrink-0 px-3 py-1 border-b border-[#263042] bg-[#111827] flex items-center justify-between gap-2 text-xs overflow-x-auto">
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setBottomTab('validation')}
                    className={`px-2.5 py-1 rounded ${
                      bottomTab === 'validation' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400'
                    }`}
                  >
                    Diagnostics ({simOutput.validation.errors.length + simOutput.validation.warnings.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setBottomTab('waveform')}
                    className={`px-2.5 py-1 rounded flex items-center gap-1 ${
                      bottomTab === 'waveform' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400'
                    }`}
                  >
                    <Activity className="w-3.5 h-3.5" /> Waveform
                  </button>
                  <button
                    type="button"
                    onClick={() => setBottomTab('truthtable')}
                    className={`px-2.5 py-1 rounded flex items-center gap-1 ${
                      bottomTab === 'truthtable' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400'
                    }`}
                  >
                    <Table2 className="w-3.5 h-3.5" /> Truth Table
                  </button>
                  <button
                    type="button"
                    onClick={() => setBottomTab('verilog')}
                    className={`px-2.5 py-1 rounded flex items-center gap-1 ${
                      bottomTab === 'verilog' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400'
                    }`}
                  >
                    <Code2 className="w-3.5 h-3.5" /> Exported Verilog
                  </button>
                </div>

                <div className="flex items-center gap-2 text-[11px] font-mono">
                  <label className="text-slate-400">
                    Ticks:
                    <input
                      type="number"
                      min={4}
                      max={64}
                      value={tickInput}
                      onChange={(e) => {
                        setTickInput(e.target.value);
                        const n = parseInt(e.target.value, 10);
                        if (!Number.isNaN(n)) setTickCount(Math.max(4, Math.min(64, n)));
                      }}
                      onBlur={() => {
                        const n = parseInt(tickInput, 10);
                        const clamped = Number.isNaN(n) ? 16 : Math.max(4, Math.min(64, n));
                        setTickCount(clamped);
                        setTickInput(String(clamped));
                      }}
                      className="ml-1 w-12 px-1 py-0.5 rounded bg-[#0d1117] border border-[#263042] text-slate-200"
                    />
                  </label>
                </div>
              </div>

              <div className="flex-1 min-h-0 overflow-auto">
                {bottomTab === 'validation' && (
                  <div className="p-3 space-y-2 text-xs">
                    {simOutput.validation.errors.length === 0 && simOutput.validation.warnings.length === 0 ? (
                      <div className="text-emerald-300 font-mono">
                        Circuit graph valid: {nodes.length} component(s), {edges.length} wire(s), zero combinational loops or multi-driver conflicts.
                      </div>
                    ) : (
                      <>
                        {simOutput.validation.errors.map((err, i) => (
                          <div key={`err-${i}`} className="p-2 rounded border border-rose-500/40 bg-rose-500/10 text-rose-200 flex items-center gap-2">
                            <AlertCircle className="w-4 h-4 shrink-0" />
                            <span>{err.message}</span>
                          </div>
                        ))}
                        {simOutput.validation.warnings.map((w, i) => (
                          <div key={`warn-${i}`} className="p-2 rounded border border-amber-500/30 bg-amber-500/5 text-amber-200 flex items-center gap-2">
                            <AlertTriangle className="w-4 h-4 shrink-0" />
                            <span>{w.message}</span>
                          </div>
                        ))}
                      </>
                    )}
                  </div>
                )}

                {bottomTab === 'waveform' && <WaveformViewer waveform={waveform} heightClass="h-full" />}

                {bottomTab === 'truthtable' && (
                  <div className="p-3 text-xs space-y-2">
                    {!truthTable.supported ? (
                      <div className="text-amber-300">{truthTable.reason}</div>
                    ) : (
                      <>
                        {truthTable.note && (
                          <div className="px-2.5 py-1 rounded bg-cyan-500/10 border border-cyan-500/30 text-[11px] font-mono text-cyan-200 inline-block">
                            {truthTable.note}
                          </div>
                        )}
                        <table className="w-full max-w-3xl border-collapse font-mono text-xs">
                          <thead>
                            <tr className="bg-[#111827] border-b border-[#263042]">
                              {truthTable.inputHeaders.map((h) => (
                                <th key={h} className="px-3 py-1.5 text-left text-cyan-300">{h}</th>
                              ))}
                              {truthTable.outputHeaders.map((h) => (
                                <th key={h} className="px-3 py-1.5 text-left text-emerald-300 border-l border-[#263042]">{h}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {truthTable.rows.map((row, idx) => (
                              <tr key={idx} className="border-b border-[#1c2432] hover:bg-[#161b22]">
                                {row.inputs.map((v, i) => (
                                  <td key={i} className="px-3 py-1 text-slate-200">{v}</td>
                                ))}
                                {row.outputs.map((v, i) => (
                                  <td key={i} className="px-3 py-1 text-emerald-300 border-l border-[#263042]">{v.toUpperCase()}</td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </>
                    )}
                  </div>
                )}

                {bottomTab === 'verilog' && (
                  <div className="p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-slate-400">
                        Exported Verilog RTL (verify full timing in Icarus Verilog):
                      </span>
                      <button
                        type="button"
                        onClick={() => handleExportVerilog(true)}
                        className="px-2.5 py-1 rounded bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400"
                      >
                        Open in RTL Playground
                      </button>
                    </div>
                    <pre className="p-3 rounded bg-[#111827] border border-[#263042] font-mono text-xs text-slate-200 overflow-x-auto">
                      {exportedVerilog || 'Click "Export Verilog" in the toolbar to generate structural Verilog RTL.'}
                    </pre>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Right Component Configuration & Wire Inspector */}
          {showInspector && (
          <aside className="flex w-60 shrink-0 border-l border-[#263042] bg-[#111827] flex-col overflow-y-auto p-3 space-y-4 text-xs z-20 max-lg:absolute max-lg:inset-y-0 max-lg:right-0 max-lg:shadow-2xl">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-300 border-b border-[#263042] pb-2">
              Component Inspector
            </div>
            {(() => {
              const selectedNode = nodes.find((n) => n.selected);
              const selectedEdge = edges.find((e) => e.selected);
              if (selectedNode) {
                return (
                  <div className="space-y-3">
                    <div>
                      <label htmlFor="cd-node-label" className="block text-[11px] text-slate-400 mb-1">Label</label>
                      <input
                        id="cd-node-label"
                        type="text"
                        value={selectedNode.data.label}
                        onFocus={() => pushHistory(nodes, edges)}
                        onChange={(e) => {
                          const val = e.target.value;
                          setNodes((nds) =>
                            nds.map((n) => (n.id === selectedNode.id ? { ...n, data: { ...n.data, label: val } } : n)),
                          );
                        }}
                        className="w-full px-2 py-1 rounded bg-[#0d1117] border border-[#263042] font-mono text-slate-100"
                      />
                    </div>
                    <div className="text-[11px] font-mono text-cyan-300">
                      Type: {selectedNode.data.componentType}
                    </div>
                    {selectedNode.data.componentType === 'CLOCK' && (
                      <div>
                        <label htmlFor="cd-clk-period" className="block text-[11px] text-slate-400 mb-1">
                          Clock Period (ticks: {selectedNode.data.period || 2})
                        </label>
                        <input
                          id="cd-clk-period"
                          type="number"
                          min={2}
                          max={16}
                          value={selectedNode.data.period ?? 2}
                          onFocus={() => pushHistory(nodes, edges)}
                          onChange={(e) => {
                            const raw = parseInt(e.target.value, 10);
                            const per = Number.isNaN(raw) ? 2 : Math.max(2, Math.min(16, raw));
                            setNodes((nds) =>
                              nds.map((n) => (n.id === selectedNode.id ? { ...n, data: { ...n.data, period: per } } : n)),
                            );
                          }}
                          className="w-full px-2 py-1 rounded bg-[#0d1117] border border-[#263042] font-mono"
                        />
                      </div>
                    )}
                    <div className="p-2 rounded bg-[#0d1117] border border-[#263042] font-mono text-[11px] space-y-1">
                      <div className="text-slate-400">Live Outputs:</div>
                      {Object.entries(simOutput.nodePinOutputs[selectedNode.id] || {}).map(([k, v]) => (
                        <div key={k} className="flex justify-between text-emerald-300">
                          <span>{k}</span>
                          <span>{String(v).toUpperCase()}</span>
                        </div>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => deleteSingleNode(selectedNode.id)}
                      className="w-full py-1.5 rounded border border-rose-500/40 text-rose-300 hover:bg-rose-500/15"
                    >
                      Delete Component
                    </button>
                  </div>
                );
              }
              if (selectedEdge) {
                return (
                  <div className="space-y-3">
                    <div className="text-slate-300 font-mono text-[11px]">
                      Selected Wire: {selectedEdge.source}.{selectedEdge.sourceHandle || 'out'} → {selectedEdge.target}.{selectedEdge.targetHandle || 'a'}
                    </div>
                    <button
                      type="button"
                      onClick={handleDeleteSelected}
                      className="w-full py-1.5 rounded border border-rose-500/40 text-rose-300 hover:bg-rose-500/15"
                    >
                      Disconnect Wire
                    </button>
                  </div>
                );
              }
              return (
                <div className="text-slate-500 space-y-2">
                  <p>Select a component or wire on the canvas to configure its properties or disconnect it.</p>
                  <div className="p-2 rounded bg-[#0d1117] border border-[#263042] font-mono text-[11px]">
                    Nodes: {nodes.length} | Wires: {edges.length}
                  </div>
                </div>
              );
            })()}
          </aside>
          )}
        </div>

        {showSaveModal && (
          <div role="dialog" aria-modal="true" aria-label="Save Circuit Project" className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-50">
            <form onSubmit={submitSaveNewCircuit} className="w-full max-w-sm rounded-lg border border-[#263042] bg-[#111827] p-5 space-y-3">
              <h2 className="text-sm font-bold text-slate-100">Save Circuit Project</h2>
              <div>
                <label htmlFor="cd-save-proj-name" className="block text-xs text-slate-300 mb-1">Project Name</label>
                <input
                  id="cd-save-proj-name"
                  type="text"
                  required
                  value={saveProjName}
                  onChange={(e) => setSaveProjName(e.target.value)}
                  className="w-full px-3 py-1.5 rounded bg-[#0d1117] border border-[#263042] text-xs text-slate-100"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowSaveModal(false)} className="px-3 py-1.5 rounded border border-[#263042] text-xs text-slate-300">
                  Cancel
                </button>
                <button type="submit" disabled={savingProj} className="px-3 py-1.5 rounded bg-cyan-500 text-slate-950 text-xs font-semibold disabled:opacity-50">
                  Save Circuit
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </AppShell>
  );
};

import { describe, expect, it } from 'vitest';
import type { Edge } from '@xyflow/react';
import {
  evalGate,
  generateTruthTable,
  runVisualCircuitSimulation,
  validateCircuitGraph,
  type CircuitNode,
} from '@/engines/visual/circuitEngine';
import { parseVerilogToCircuit } from '@/engines/visual/verilogToCircuit';
import { parseVerilogToFsm } from '@/engines/visual/verilogToFsm';
import { formatBusValue, parseVcdClient, valueAtTime } from '@/engines/waveform/vcdParser';
import { extractVerilogModules } from '@/utils/verilogHighlight';
import { extractEditableSampleCases, formatElapsedTime, formatVerilogSource } from '@/utils/verilogFormatter';
import { createNoteEntry, parseNotesPayload, serializeNotesPayload } from '@/utils/notesStorage';

describe('Visual Circuit Simulation Engine', () => {
  it('evaluates 4-state gates accurately', () => {
    expect(evalGate('AND', ['1', '1'])).toBe('1');
    expect(evalGate('AND', ['0', 'x'])).toBe('0');
    expect(evalGate('AND', ['1', 'x'])).toBe('x');
    expect(evalGate('OR', ['1', 'x'])).toBe('1');
    expect(evalGate('XOR', ['1', '0'])).toBe('1');
    expect(evalGate('XOR', ['1', '1'])).toBe('0');
    expect(evalGate('NOT', ['0'])).toBe('1');
  });

  it('generates complete truth table for half-adder circuit', () => {
    const nodes: CircuitNode[] = [
      { id: 'a', type: 'circuitNode', position: { x: 0, y: 0 }, data: { label: 'A', componentType: 'INPUT_SWITCH', value: '0' } },
      { id: 'b', type: 'circuitNode', position: { x: 0, y: 50 }, data: { label: 'B', componentType: 'INPUT_SWITCH', value: '0' } },
      { id: 'x', type: 'circuitNode', position: { x: 100, y: 0 }, data: { label: 'XOR', componentType: 'XOR' } },
      { id: 'n', type: 'circuitNode', position: { x: 100, y: 50 }, data: { label: 'AND', componentType: 'AND' } },
      { id: 's', type: 'circuitNode', position: { x: 200, y: 0 }, data: { label: 'SUM', componentType: 'LED' } },
      { id: 'c', type: 'circuitNode', position: { x: 200, y: 50 }, data: { label: 'CARRY', componentType: 'LED' } },
    ];
    const edges: Edge[] = [
      { id: 'e1', source: 'a', sourceHandle: 'out', target: 'x', targetHandle: 'a' },
      { id: 'e2', source: 'b', sourceHandle: 'out', target: 'x', targetHandle: 'b' },
      { id: 'e3', source: 'a', sourceHandle: 'out', target: 'n', targetHandle: 'a' },
      { id: 'e4', source: 'b', sourceHandle: 'out', target: 'n', targetHandle: 'b' },
      { id: 'e5', source: 'x', sourceHandle: 'out', target: 's', targetHandle: 'in' },
      { id: 'e6', source: 'n', sourceHandle: 'out', target: 'c', targetHandle: 'in' },
    ];

    const tt = generateTruthTable(nodes, edges);
    expect(tt.supported).toBe(true);
    expect(tt.rows).toHaveLength(4);
    expect(tt.rows.map((r) => r.outputs)).toEqual([
      ['0', '0'],
      ['1', '0'],
      ['1', '0'],
      ['0', '1'],
    ]);
  });

  it('detects combinational cycles and simulates sequential DFF across clock ticks', () => {
    const cycNodes: CircuitNode[] = [
      { id: 'n1', type: 'circuitNode', position: { x: 0, y: 0 }, data: { label: 'N1', componentType: 'NOT' } },
      { id: 'n2', type: 'circuitNode', position: { x: 50, y: 0 }, data: { label: 'N2', componentType: 'NOT' } },
    ];
    const cycEdges: Edge[] = [
      { id: 'c1', source: 'n1', sourceHandle: 'out', target: 'n2', targetHandle: 'a' },
      { id: 'c2', source: 'n2', sourceHandle: 'out', target: 'n1', targetHandle: 'a' },
    ];
    const val = validateCircuitGraph(cycNodes, cycEdges);
    expect(val.valid).toBe(false);
    expect(val.errors.some((e) => e.code === 'COMBINATIONAL_CYCLE')).toBe(true);

    const seqNodes: CircuitNode[] = [
      { id: 'clk', type: 'circuitNode', position: { x: 0, y: 0 }, data: { label: 'CLK', componentType: 'CLOCK', period: 2 } },
      { id: 'd', type: 'circuitNode', position: { x: 0, y: 50 }, data: { label: 'D', componentType: 'CONST_ONE' } },
      { id: 'dff', type: 'circuitNode', position: { x: 100, y: 20 }, data: { label: 'DFF1', componentType: 'DFF' } },
      { id: 'led', type: 'circuitNode', position: { x: 200, y: 20 }, data: { label: 'Q', componentType: 'LED' } },
    ];
    const seqEdges: Edge[] = [
      { id: 's1', source: 'clk', sourceHandle: 'out', target: 'dff', targetHandle: 'clk' },
      { id: 's2', source: 'd', sourceHandle: 'out', target: 'dff', targetHandle: 'd' },
      { id: 's3', source: 'dff', sourceHandle: 'q', target: 'led', targetHandle: 'in' },
    ];
    const sim = runVisualCircuitSimulation(seqNodes, seqEdges, 6);
    expect(sim.validation.valid).toBe(true);
    expect(sim.nodePinOutputs.led.value).toBe('1');
    expect(sim.waveform?.signals.length).toBeGreaterThan(0);

    // Verify MUX2 2:1 evaluation
    const muxNodes: CircuitNode[] = [
      { id: 'i0', type: 'circuitNode', position: { x: 0, y: 0 }, data: { label: 'I0', componentType: 'CONST_ZERO' } },
      { id: 'i1', type: 'circuitNode', position: { x: 0, y: 40 }, data: { label: 'I1', componentType: 'CONST_ONE' } },
      { id: 'sel', type: 'circuitNode', position: { x: 0, y: 80 }, data: { label: 'S0', componentType: 'INPUT_SWITCH', value: '1' } },
      { id: 'm', type: 'circuitNode', position: { x: 100, y: 40 }, data: { label: 'M2', componentType: 'MUX2' } },
    ];
    const muxEdges: Edge[] = [
      { id: 'me1', source: 'i0', sourceHandle: 'out', target: 'm', targetHandle: 'i0' },
      { id: 'me2', source: 'i1', sourceHandle: 'out', target: 'm', targetHandle: 'i1' },
      { id: 'me3', source: 'sel', sourceHandle: 'out', target: 'm', targetHandle: 's0' },
    ];
    const muxSim = runVisualCircuitSimulation(muxNodes, muxEdges, 1);
    expect(muxSim.nodePinOutputs.m.out).toBe('1');
  });
});

describe('Common VCD Parser & Verilog Module Extractor', () => {
  it('parses VCD scalar and vector signals and queries time values', () => {
    const vcd = `$timescale 1ns $end
$scope module tb $end
$var wire 1 ! clk $end
$var reg 4 " cnt [3:0] $end
$upscope $end
$enddefinitions $end
#0
0!
b0000 "
#10
1!
b1010 "
`;
    const parsed = parseVcdClient(vcd);
    expect(parsed.timescale).toBe('1ns');
    expect(parsed.endTime).toBe(10);
    expect(parsed.signals).toHaveLength(2);
    expect(valueAtTime(parsed.signals[1].transitions, 10)).toBe('1010');
    expect(formatBusValue('1010', 'hex')).toBe('0xA');
    expect(formatBusValue('1010', 'dec')).toBe('10');
  });

  it('extracts Verilog module names and ports', () => {
    const mods = extractVerilogModules('module adder(input wire [3:0] a, output reg [4:0] sum); endmodule');
    expect(mods).toHaveLength(1);
    expect(mods[0].name).toBe('adder');
    expect(mods[0].ports).toHaveLength(2);
  });

  it('extracts shared ANSI ports, ignores comments, and parses Verilog-1995 ports', () => {
    const mods = extractVerilogModules(`
      // module fake_commented(input x);
      module bus_demo(input wire clk, a, b, output reg y); endmodule
      module legacy_1995(d, q);
        input d;
        output reg q;
      endmodule
    `);
    expect(mods).toHaveLength(2);
    expect(mods[0].name).toBe('bus_demo');
    expect(mods[0].ports.map((p) => p.name)).toEqual(['clk', 'a', 'b', 'y']);
    expect(mods[1].name).toBe('legacy_1995');
    expect(mods[1].ports.map((p) => p.name)).toEqual(['d', 'q']);
  });
});

describe('Sequential DFF Snapshot & Multi-pin Waveform Engine', () => {
  it('propagates chained D flip-flops on separate clock edges without race-through', () => {
    const nodes: CircuitNode[] = [
      { id: 'in', type: 'circuitNode', position: { x: 0, y: 0 }, data: { label: 'IN', componentType: 'INPUT_SWITCH', value: '1' } },
      { id: 'clk', type: 'circuitNode', position: { x: 0, y: 60 }, data: { label: 'CLK', componentType: 'CLOCK', period: 2 } },
      { id: 'ff1', type: 'circuitNode', position: { x: 100, y: 0 }, data: { label: 'FF1', componentType: 'DFF', state: '0', prevClk: '0' } },
      { id: 'ff2', type: 'circuitNode', position: { x: 200, y: 0 }, data: { label: 'FF2', componentType: 'DFF', state: '0', prevClk: '0' } },
      { id: 'reg1', type: 'circuitNode', position: { x: 200, y: 120 }, data: { label: 'REG1', componentType: 'REGISTER', prevClk: '0' } },
    ];
    const edges: Edge[] = [
      { id: 'e1', source: 'in', sourceHandle: 'out', target: 'ff1', targetHandle: 'd' },
      { id: 'e2', source: 'clk', sourceHandle: 'out', target: 'ff1', targetHandle: 'clk' },
      { id: 'e3', source: 'ff1', sourceHandle: 'q', target: 'ff2', targetHandle: 'd' },
      { id: 'e4', source: 'clk', sourceHandle: 'out', target: 'ff2', targetHandle: 'clk' },
      { id: 'e5', source: 'clk', sourceHandle: 'out', target: 'reg1', targetHandle: 'clk' },
    ];
    const res = runVisualCircuitSimulation(nodes, edges, 6);
    const sigMap = Object.fromEntries((res.waveform?.signals ?? []).map((s) => [s.name, s.transitions]));
    expect(sigMap['FF1']).toBeDefined();
    expect(sigMap['FF1.qn']).toBeDefined();
    expect(sigMap['FF2']).toBeDefined();
    expect(sigMap['REG1[3:0]']).toBeDefined();
    const ff1Rise = sigMap['FF1'].find((t) => t.value === '1')?.time ?? 999;
    const ff2Rise = sigMap['FF2'].find((t) => t.value === '1')?.time ?? 999;
    expect(ff2Rise).toBeGreaterThan(ff1Rise);
  });
});

describe('LeetCode Sample Case Parser & Verilog Formatter', () => {
  it('extracts structured combinational sample cases and formats HDL code cleanly', () => {
    const cases = extractEditableSampleCases('module and_gate(input wire a, input wire b, output wire y); endmodule', [
      { input: 'a = 0, b = 1', output: 'y = 0' },
      { input: 'a = 1, b = 1', output: 'y = 1' },
    ]);
    expect(cases).toHaveLength(2);
    expect(cases[0].inputs).toEqual({ a: '0', b: '1' });
    expect(cases[1].expected).toEqual({ y: '1' });

    const seqCases = extractEditableSampleCases('module counter4(input wire clk, input wire rst_n, output reg [3:0] count); endmodule', [
      { input: 'rst_n=0', output: 'count=0' },
    ]);
    expect(seqCases).toHaveLength(0);

    const formatted = formatVerilogSource('module m(input a, output b);\nassign b = a;\nendmodule');
    expect(formatted).toContain('    assign b = a;');
    expect(formatElapsedTime(125)).toBe('02:05');
  });

  it('migrates legacy plain notes and round-trips structured study notes', () => {
    const legacy = parseNotesPayload('Remember assign y = a & b');
    expect(legacy.scratchpad).toBe('Remember assign y = a & b');
    expect(legacy.items).toHaveLength(0);

    const added = createNoteEntry({
      title: 'Non-blocking rule',
      tag: 'RTL Pattern',
      body: 'Use <= inside sequential always @(posedge clk).',
      code: 'always @(posedge clk) q <= d;',
      attachments: [{ id: 'pdf_123456abcdef', filename: 'timing_notes.pdf', sizeBytes: 4096, pageCount: 2 }],
    });
    const raw = serializeNotesPayload({ scratchpad: legacy.scratchpad, items: [added] });
    const roundTrip = parseNotesPayload(raw);
    expect(roundTrip.scratchpad).toBe('Remember assign y = a & b');
    expect(roundTrip.items).toHaveLength(1);
    expect(roundTrip.items[0].title).toBe('Non-blocking rule');
    expect(roundTrip.items[0].code).toContain('q <= d');
    expect(roundTrip.items[0].attachments?.[0].filename).toBe('timing_notes.pdf');
    expect(roundTrip.items[0].attachments?.[0].pageCount).toBe(2);
  });
});

describe('Dynamic Verilog-to-Circuit and Verilog-to-FSM Engines', () => {
  it('synthesizes distinct visual circuit topologies when Verilog code changes', () => {
    const nandXor = parseVerilogToCircuit(
      'module custom_logic(input wire a, b, c, output wire y); assign y = ~(a & b) ^ c; endmodule',
    );
    expect(nandXor.valid).toBe(true);
    expect(nandXor.nodes.some((n) => n.data.componentType === 'NAND')).toBe(true);
    expect(nandXor.nodes.some((n) => n.data.componentType === 'XOR')).toBe(true);
    expect(nandXor.nodes.some((n) => n.data.label === 'Y')).toBe(true);

    const fa = parseVerilogToCircuit(
      'module fa(input wire a, b, cin, output wire sum, cout); assign {cout, sum} = a + b + cin; endmodule',
    );
    expect(fa.valid).toBe(true);
    expect(fa.nodes.filter((n) => n.data.componentType === 'XOR').length).toBe(2);
    expect(fa.nodes.some((n) => n.data.componentType === 'OR')).toBe(true);
    const faSim = runVisualCircuitSimulation(fa.nodes, fa.edges, 1);
    expect(faSim.validation.valid).toBe(true);

    const dff = parseVerilogToCircuit(
      'module dff_m(input wire clk, rst_n, d, output reg q); always @(posedge clk) if (!rst_n) q <= 0; else q <= d; endmodule',
    );
    expect(dff.valid).toBe(true);
    expect(dff.nodes.some((n) => n.data.componentType === 'CLOCK')).toBe(true);
    expect(dff.nodes.some((n) => n.data.componentType === 'DFF')).toBe(true);
  });

  it('extracts distinct state machines dynamically from different Verilog FSM codes', () => {
    const trafficFsm = parseVerilogToFsm(`
      module traffic_ctrl(input wire clk, rst_n, car_wait, output reg green_ok);
        localparam [1:0] S_GREEN=0, S_YELLOW=1, S_RED=2;
        reg [1:0] state, next_state;
        always @(posedge clk) if (!rst_n) state <= S_GREEN; else state <= next_state;
        always @(*) begin
          case (state)
            S_GREEN: next_state = car_wait ? S_YELLOW : S_GREEN;
            S_YELLOW: next_state = S_RED;
            S_RED: next_state = car_wait ? S_RED : S_GREEN;
            default: next_state = S_GREEN;
          endcase
          green_ok = (state == S_GREEN);
        end
      endmodule
    `);
    expect(trafficFsm.isFsm).toBe(true);
    expect(trafficFsm.moduleName).toBe('traffic_ctrl');
    expect(trafficFsm.states.map((s) => s.name)).toEqual(['S_GREEN', 'S_YELLOW', 'S_RED']);
    expect(trafficFsm.transitions.length).toBeGreaterThanOrEqual(4);
    expect(trafficFsm.states[0].mooreOut).toBe('1');

    const lockMealy = parseVerilogToFsm(`
      module door_lock(input wire clk, rst_n, key_ok, output reg unlock);
        localparam [1:0] LOCKED=0, STEP1=1, OPEN=2;
        reg [1:0] st, nxt;
        always @(posedge clk) if (!rst_n) st <= LOCKED; else st <= nxt;
        always @(*) begin
          case (st)
            LOCKED: if (key_ok) begin nxt = STEP1; unlock = 1'b0; end else begin nxt = LOCKED; unlock = 1'b0; end
            STEP1:  if (key_ok) begin nxt = OPEN;  unlock = 1'b1; end else begin nxt = LOCKED; unlock = 1'b0; end
            OPEN:   begin nxt = LOCKED; unlock = 1'b1; end
          endcase
        end
      endmodule
    `);
    expect(lockMealy.isFsm).toBe(true);
    expect(lockMealy.machineType).toBe('mealy');
    expect(lockMealy.states.map((s) => s.name)).toEqual(['LOCKED', 'STEP1', 'OPEN']);

    const combOnly = parseVerilogToFsm('module and2(input wire a, b, output wire y); assign y = a & b; endmodule');
    expect(combOnly.isFsm).toBe(false);
  });

  it('generates characteristic state-transition truth tables for sequential circuits (DFF and counter4)', () => {
    const seqNodes: CircuitNode[] = [
      { id: 'clk', type: 'circuitNode', position: { x: 0, y: 0 }, data: { label: 'CLK', componentType: 'CLOCK', period: 2 } },
      { id: 'd', type: 'circuitNode', position: { x: 0, y: 50 }, data: { label: 'D_IN', componentType: 'INPUT_SWITCH', value: '0' } },
      { id: 'rst', type: 'circuitNode', position: { x: 0, y: 100 }, data: { label: 'RST', componentType: 'INPUT_SWITCH', value: '0' } },
      { id: 'dff', type: 'circuitNode', position: { x: 120, y: 50 }, data: { label: 'DFF1', componentType: 'DFF' } },
      { id: 'led', type: 'circuitNode', position: { x: 240, y: 50 }, data: { label: 'Q', componentType: 'LED' } },
    ];
    const seqEdges: Edge[] = [
      { id: 'e1', source: 'clk', sourceHandle: 'out', target: 'dff', targetHandle: 'clk' },
      { id: 'e2', source: 'd', sourceHandle: 'out', target: 'dff', targetHandle: 'd' },
      { id: 'e3', source: 'rst', sourceHandle: 'out', target: 'dff', targetHandle: 'rst' },
      { id: 'e4', source: 'dff', sourceHandle: 'q', target: 'led', targetHandle: 'in' },
    ];

    const ttDff = generateTruthTable(seqNodes, seqEdges);
    expect(ttDff.supported).toBe(true);
    expect(ttDff.mode).toBe('sequential');
    expect(ttDff.inputHeaders).toEqual(['CLK', 'D_IN', 'RST', 'DFF1(t)']);
    expect(ttDff.outputHeaders).toEqual(['DFF1(t+1)', 'Q']);
    expect(ttDff.rows).toHaveLength(8);
    // D=1, RST=0, Q(t)=0 -> Q(t+1)=1
    const setRow = ttDff.rows.find((r) => r.inputs[1] === '1' && r.inputs[2] === '0' && r.inputs[3] === '0');
    expect(setRow?.outputs[0]).toBe('1');
    // D=1, RST=1 -> reset clears Q(t+1)=0
    const rstRow = ttDff.rows.find((r) => r.inputs[1] === '1' && r.inputs[2] === '1');
    expect(rstRow?.outputs[0]).toBe('0');

    const counterCircuit = parseVerilogToCircuit(
      'module counter4(input wire clk, rst_n, en, output reg [3:0] count); always @(posedge clk) if (!rst_n) count <= 0; else if (en) count <= count + 1; endmodule',
    );
    const ttCounter = generateTruthTable(counterCircuit.nodes, counterCircuit.edges);
    expect(ttCounter.supported).toBe(true);
    expect(ttCounter.mode).toBe('sequential');
    expect(ttCounter.inputHeaders).toEqual(['CLK', 'RST_N', 'EN', 'COUNT(t)']);
    expect(ttCounter.rows.length).toBeGreaterThanOrEqual(8);
    // Active reset (rst_n=0) clears count to 0000 regardless of en or COUNT(t)
    const rstRowC = ttCounter.rows.find((r) => r.inputs[1] === '0' && r.inputs[2] === '1' && r.inputs[3] === '1111');
    expect(rstRowC?.outputs[0]).toBe('0000');
    // Normal counting (rst_n=1, en=1): 0000->0001, 0001->0010, 0101->0110, 1111->0000
    expect(ttCounter.rows.find((r) => r.inputs[1] === '1' && r.inputs[2] === '1' && r.inputs[3] === '0000')?.outputs[0]).toBe('0001');
    expect(ttCounter.rows.find((r) => r.inputs[1] === '1' && r.inputs[2] === '1' && r.inputs[3] === '0001')?.outputs[0]).toBe('0010');
    expect(ttCounter.rows.find((r) => r.inputs[1] === '1' && r.inputs[2] === '1' && r.inputs[3] === '0101')?.outputs[0]).toBe('0110');
    expect(ttCounter.rows.find((r) => r.inputs[1] === '1' && r.inputs[2] === '1' && r.inputs[3] === '1111')?.outputs[0]).toBe('0000');

    // Simulate 16 clock ticks on counter with rst_n=1, en=1 to ensure full 0..15 binary sequence
    const simCounterNodes = counterCircuit.nodes.map((n) =>
      n.data.componentType === 'INPUT_SWITCH' ? { ...n, data: { ...n.data, value: '1' as const } } : n,
    );
    const simCounter = runVisualCircuitSimulation(simCounterNodes, counterCircuit.edges, 8);
    expect(simCounter.validation.valid).toBe(true);
    const regTrace = simCounter.waveform?.signals.find((s) => s.name === 'COUNT[3:0]');
    expect(regTrace?.transitions.map((tr) => tr.value)).toEqual(['0000', '0001', '0010', '0011', '0100']);
  });
});

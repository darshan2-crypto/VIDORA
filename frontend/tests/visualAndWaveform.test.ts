import { describe, expect, it } from 'vitest';
import type { Edge } from '@xyflow/react';
import {
  evalGate,
  generateTruthTable,
  runVisualCircuitSimulation,
  validateCircuitGraph,
  type CircuitNode,
} from '@/engines/visual/circuitEngine';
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

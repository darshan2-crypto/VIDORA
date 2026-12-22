import React from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { COMPONENT_SPECS, type CircuitNode, type ComponentType } from '@/engines/visual/circuitEngine';

function pinBadgeColor(val?: string) {
  if (val === '1') return 'text-emerald-300 border-emerald-500/50 bg-emerald-500/15';
  if (val === '0') return 'text-cyan-300 border-cyan-500/40 bg-cyan-500/10';
  if (val === 'z') return 'text-amber-300 border-amber-500/40 bg-amber-500/10';
  return 'text-rose-300 border-rose-500/40 bg-rose-500/10';
}

const GateGlyph: React.FC<{ type: ComponentType }> = ({ type }) => {
  switch (type) {
    case 'AND':
    case 'NAND':
      return (
        <svg viewBox="0 0 46 30" className="w-10 h-7 shrink-0">
          <path d="M6 4 H22 A11 11 0 0 1 22 26 H6 Z" fill="#0d1117" stroke="#38bdf8" strokeWidth="1.6" />
          {type === 'NAND' && <circle cx="37" cy="15" r="3" fill="#0d1117" stroke="#f59e0b" strokeWidth="1.5" />}
        </svg>
      );
    case 'OR':
    case 'NOR':
      return (
        <svg viewBox="0 0 48 30" className="w-10 h-7 shrink-0">
          <path d="M5 4 Q13 15 5 26 Q24 26 35 15 Q24 4 5 4 Z" fill="#0d1117" stroke="#38bdf8" strokeWidth="1.6" />
          {type === 'NOR' && <circle cx="39" cy="15" r="3" fill="#0d1117" stroke="#f59e0b" strokeWidth="1.5" />}
        </svg>
      );
    case 'XOR':
    case 'XNOR':
      return (
        <svg viewBox="0 0 50 30" className="w-11 h-7 shrink-0">
          <path d="M4 4 Q11 15 4 26" fill="none" stroke="#38bdf8" strokeWidth="1.6" />
          <path d="M9 4 Q17 15 9 26 Q27 26 37 15 Q27 4 9 4 Z" fill="#0d1117" stroke="#38bdf8" strokeWidth="1.6" />
          {type === 'XNOR' && <circle cx="41" cy="15" r="3" fill="#0d1117" stroke="#f59e0b" strokeWidth="1.5" />}
        </svg>
      );
    case 'NOT':
      return (
        <svg viewBox="0 0 44 30" className="w-9 h-7 shrink-0">
          <polygon points="6,4 30,15 6,26" fill="#0d1117" stroke="#38bdf8" strokeWidth="1.6" />
          <circle cx="34" cy="15" r="3" fill="#0d1117" stroke="#f59e0b" strokeWidth="1.5" />
        </svg>
      );
    case 'MUX':
    case 'MUX2':
      return (
        <svg viewBox="0 0 36 34" className="w-8 h-8 shrink-0">
          <polygon points="6,3 30,9 30,25 6,31" fill="#0d1117" stroke="#a855f7" strokeWidth="1.5" />
          <text x="18" y="20" textAnchor="middle" fill="#cbd5e1" fontSize="8" fontFamily="JetBrains Mono">
            {type === 'MUX2' ? '2:1' : '4:1'}
          </text>
        </svg>
      );
    case 'DFF':
    case 'REGISTER':
      return (
        <svg viewBox="0 0 38 34" className="w-8 h-8 shrink-0">
          <rect x="4" y="3" width="30" height="28" rx="2" fill="#0d1117" stroke="#10b981" strokeWidth="1.5" />
          <polyline points="4,19 10,23 4,27" fill="none" stroke="#f59e0b" strokeWidth="1.4" />
          <text x="20" y="16" textAnchor="middle" fill="#34d399" fontSize="8" fontFamily="JetBrains Mono">
            {type === 'DFF' ? 'FF' : 'REG'}
          </text>
        </svg>
      );
    default:
      return null;
  }
};

export const CircuitNodeCard: React.FC<NodeProps<CircuitNode>> = ({ id, data, selected }) => {
  const spec = COMPONENT_SPECS[data.componentType];
  const outputs = data.liveOutputs || {};
  const inputs = data.liveInputs || {};
  const onToggle = (data as unknown as { onToggle?: (nid: string) => void }).onToggle;
  const onDeleteNode = (data as unknown as { onDeleteNode?: (nid: string) => void }).onDeleteNode;

  const isLed = data.componentType === 'LED';
  const isSwitch = data.componentType === 'INPUT_SWITCH';
  const isDisplay = data.componentType === 'OUTPUT_DISPLAY';
  const ledVal = String(outputs.value ?? 'x');
  const displayVal = String(outputs.value ?? 'x');

  return (
    <div
      className={`group min-w-[144px] rounded-md border bg-[#111827] shadow-lg transition-colors ${
        selected ? 'border-cyan-400 ring-2 ring-cyan-400/40' : 'border-[#263042]'
      }`}
    >
      <div className="px-2.5 py-1 border-b border-[#263042] bg-[#161b22] rounded-t-md flex items-center justify-between gap-1.5">
        <span className="text-[11px] font-semibold text-slate-100 truncate">{data.label}</span>
        <div className="flex items-center gap-1 shrink-0">
          <span className="text-[9px] font-mono uppercase text-cyan-300">{data.componentType.replace('_', ' ')}</span>
          {onDeleteNode && (
            <button
              type="button"
              title="Remove component"
              aria-label={`Remove ${data.label}`}
              onClick={(e) => {
                e.stopPropagation();
                onDeleteNode(id);
              }}
              className="opacity-60 group-hover:opacity-100 text-slate-400 hover:text-rose-400 font-mono text-xs leading-none px-1"
            >
              ×
            </button>
          )}
        </div>
      </div>

      <div className="px-2 py-2 flex items-center justify-between gap-2 relative">
        {/* Input Handles */}
        <div className="flex flex-col gap-1.5">
          {spec.inputs.map((pin) => (
            <div key={pin} className="relative flex items-center h-4">
              <Handle
                type="target"
                position={Position.Left}
                id={pin}
                className="!w-2.5 !h-2.5 !bg-cyan-400 !border-[#0d1117]"
                style={{ left: -13 }}
              />
              <span className="text-[10px] font-mono text-slate-400 pl-1">
                {pin}
                {inputs[pin] ? `:${inputs[pin].toUpperCase()}` : ''}
              </span>
            </div>
          ))}
        </div>

        {/* Center Visual Symbol / Control */}
        <GateGlyph type={data.componentType} />

        {isSwitch && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggle?.(id);
            }}
            className={`px-3 py-1 rounded font-mono text-xs font-bold border ${pinBadgeColor(data.value || '0')}`}
          >
            {data.value === '1' ? '1 (ON)' : '0 (OFF)'}
          </button>
        )}

        {isLed && (
          <div className="flex items-center gap-1.5 pr-1">
            <span
              className={`w-5 h-5 rounded-full border-2 ${
                ledVal === '1'
                  ? 'bg-emerald-400 border-emerald-200 shadow-[0_0_12px_rgba(52,211,153,0.8)]'
                  : ledVal === '0'
                    ? 'bg-slate-800 border-slate-600'
                    : 'bg-rose-500/40 border-rose-400'
              }`}
            />
            <span className="font-mono text-xs text-slate-200">{ledVal.toUpperCase()}</span>
          </div>
        )}

        {isDisplay && (
          <div className="px-2.5 py-1 rounded bg-[#0d1117] border border-[#263042] font-mono text-xs font-bold text-amber-300 text-center">
            <div>{displayVal.toUpperCase()}</div>
            {/^[01]+$/.test(displayVal) && (
              <div className="text-[10px] text-cyan-300 font-normal">
                0x{parseInt(displayVal, 2).toString(16).toUpperCase()}
              </div>
            )}
          </div>
        )}

        {/* Output Handles */}
        <div className="flex flex-col gap-1.5 items-end">
          {spec.outputs.map((pin) => {
            const val = String(outputs[pin] ?? 'x');
            return (
              <div key={pin} className="relative flex items-center h-4">
                <span className={`text-[10px] font-mono px-1 rounded border mr-1 ${pinBadgeColor(val)}`}>
                  {pin}:{val.toUpperCase()}
                </span>
                <Handle
                  type="source"
                  position={Position.Right}
                  id={pin}
                  className="!w-2.5 !h-2.5 !bg-emerald-400 !border-[#0d1117]"
                  style={{ right: -13 }}
                />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

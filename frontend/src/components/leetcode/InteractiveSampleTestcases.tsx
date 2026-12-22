import React from 'react';
import { Code2, Plus, Trash2 } from 'lucide-react';
import type { EditableSampleCase } from '@/utils/verilogFormatter';

interface InteractiveSampleTestcasesProps {
  cases: EditableSampleCase[];
  activeCaseIdx: number;
  useRawTb: boolean;
  customTb: string;
  onSelectCase: (idx: number) => void;
  onSelectRawTb: () => void;
  onChangeCase: (idx: number, updated: EditableSampleCase) => void;
  onAddCase: () => void;
  onRemoveCase: (idx: number) => void;
  onChangeRawTb: (tb: string) => void;
  onResetRawTb: () => void;
}

export const InteractiveSampleTestcases: React.FC<InteractiveSampleTestcasesProps> = ({
  cases,
  activeCaseIdx,
  useRawTb,
  customTb,
  onSelectCase,
  onSelectRawTb,
  onChangeCase,
  onAddCase,
  onRemoveCase,
  onChangeRawTb,
  onResetRawTb,
}) => {
  const activeCase = cases[activeCaseIdx] || cases[0];

  return (
    <div className="space-y-2.5 h-full flex flex-col text-xs">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1">
          {cases.map((c, idx) => (
            <button
              key={c.id}
              type="button"
              onClick={() => onSelectCase(idx)}
              className={`px-2.5 py-1 rounded border font-mono text-[11px] flex items-center gap-1 ${
                !useRawTb && activeCaseIdx === idx
                  ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                  : 'border-[#263042] bg-[#0d1117] text-slate-400 hover:text-slate-200'
              }`}
            >
              <span>{c.label}</span>
              {cases.length > 1 && !useRawTb && activeCaseIdx === idx && idx >= 2 && (
                <span
                  role="button"
                  tabIndex={0}
                  aria-label={`Remove ${c.label}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onRemoveCase(idx);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      e.stopPropagation();
                      onRemoveCase(idx);
                    }
                  }}
                  className="text-slate-400 hover:text-rose-300"
                >
                  <Trash2 className="w-3 h-3" />
                </span>
              )}
            </button>
          ))}
          {cases.length > 0 && cases.length < 8 && (
            <button
              type="button"
              onClick={onAddCase}
              title="Add custom input vector"
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-dashed border-[#263042] text-[11px] text-slate-400 hover:text-cyan-300 hover:border-cyan-500/40"
            >
              <Plus className="w-3 h-3" /> Case
            </button>
          )}
          <button
            type="button"
            onClick={onSelectRawTb}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border font-mono text-[11px] ${
              useRawTb || cases.length === 0
                ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                : 'border-[#263042] bg-[#0d1117] text-slate-400 hover:text-slate-200'
            }`}
          >
            <Code2 className="w-3 h-3" /> Verilog TB
          </button>
        </div>

        {(useRawTb || cases.length === 0) && (
          <button
            type="button"
            onClick={onResetRawTb}
            className="px-2 py-0.5 rounded border border-[#263042] text-[11px] text-slate-300 hover:text-cyan-300"
          >
            Reset Sample TB
          </button>
        )}
      </div>

      {!useRawTb && activeCase ? (
        <div className="p-3 rounded border border-[#263042] bg-[#0d1117] space-y-3">
          <div className="text-[11px] text-slate-400">
            Edit stimulus inputs or add a custom vector—clicking <strong className="text-cyan-300">Run Sample</strong> compiles &amp; simulates these exact cases in Icarus Verilog.
          </div>
          <div className="grid sm:grid-cols-2 gap-2.5">
            {Object.entries(activeCase.inputs).map(([portName, val]) => (
              <div key={portName} className="space-y-1">
                <label className="block font-mono text-[11px] text-cyan-300">{portName} =</label>
                <input
                  type="text"
                  value={val}
                  onChange={(e) => {
                    onChangeCase(activeCaseIdx, {
                      ...activeCase,
                      inputs: { ...activeCase.inputs, [portName]: e.target.value },
                    });
                  }}
                  className="w-full px-2.5 py-1.5 rounded bg-[#111827] border border-[#263042] font-mono text-xs text-slate-100 focus:outline-none focus:border-cyan-500"
                />
              </div>
            ))}
          </div>

          {Object.keys(activeCase.expected).length > 0 && (
            <div className="pt-2 border-t border-[#1c2432] space-y-1.5">
              <div className="font-mono text-[11px] text-emerald-300">Expected Output(s):</div>
              <div className="grid sm:grid-cols-2 gap-2">
                {Object.entries(activeCase.expected).map(([outPort, expVal]) => (
                  <div key={outPort} className="flex items-center gap-2">
                    <span className="font-mono text-[11px] text-slate-400 min-w-[44px]">{outPort} =</span>
                    <input
                      type="text"
                      value={expVal}
                      onChange={(e) => {
                        onChangeCase(activeCaseIdx, {
                          ...activeCase,
                          expected: { ...activeCase.expected, [outPort]: e.target.value },
                        });
                      }}
                      className="flex-1 px-2 py-1 rounded bg-[#111827] border border-[#263042] font-mono text-xs text-emerald-200 focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <textarea
          aria-label="Custom Sample Verilog Testbench"
          value={customTb}
          onChange={(e) => onChangeRawTb(e.target.value)}
          rows={7}
          className="flex-1 w-full p-2.5 rounded bg-[#0d1117] border border-[#263042] font-mono text-xs text-emerald-200 focus:outline-none focus:border-cyan-500"
        />
      )}
    </div>
  );
};

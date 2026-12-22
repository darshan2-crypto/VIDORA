import React, { useState } from 'react';
import { Clock, Code2, Copy, Cpu, Activity } from 'lucide-react';
import type { ChallengeSubmissionItem } from '@/types';

interface RtlSubmissionDetailCardProps {
  submission: ChallengeSubmissionItem;
  expanded: boolean;
  onToggleExpand: () => void;
  onRestoreCode: (code: string) => void;
  onInspectWaveform?: (submissionId: string) => void;
}

export const RtlSubmissionDetailCard: React.FC<RtlSubmissionDetailCardProps> = ({
  submission,
  expanded,
  onToggleExpand,
  onRestoreCode,
  onInspectWaveform,
}) => {
  const [showCode, setShowCode] = useState(false);

  return (
    <div
      className={`p-3 rounded border cursor-pointer space-y-2 transition-colors ${
        expanded ? 'border-cyan-500/50 bg-cyan-500/10' : 'border-[#263042] bg-[#0d1117] hover:border-slate-600'
      }`}
      onClick={onToggleExpand}
    >
      <div className="flex items-center justify-between gap-2">
        <span className={`font-semibold ${submission.status === 'passed' ? 'text-emerald-300' : 'text-rose-300'}`}>
          {submission.status === 'passed' ? 'Accepted' : submission.status.replace('_', ' ').toUpperCase()} (
          {submission.passedCases}/{submission.totalCases})
        </span>
        <span className="font-mono text-[11px] text-slate-400">
          <Clock className="w-3 h-3 inline mr-1" />
          {new Date(submission.createdAt).toLocaleTimeString()}
        </span>
      </div>

      {submission.rtlMetrics && (
        <div className="flex flex-wrap gap-1.5 text-[10px] font-mono text-slate-400">
          <span className="px-1.5 py-0.5 rounded bg-[#161b22] border border-[#263042] inline-flex items-center gap-1">
            <Cpu className="w-2.5 h-2.5 text-cyan-300" /> {submission.rtlMetrics.flipFlopSignals} FFs
          </span>
          <span className="px-1.5 py-0.5 rounded bg-[#161b22] border border-[#263042]">
            {submission.rtlMetrics.combBlocks} Comb
          </span>
          <span className="px-1.5 py-0.5 rounded bg-[#161b22] border border-[#263042]">
            {submission.rtlMetrics.codeLines} Lines
          </span>
        </div>
      )}

      {expanded && (
        <div className="pt-2 border-t border-[#263042] space-y-2" onClick={(e) => e.stopPropagation()}>
          {submission.testResults && submission.testResults.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {submission.testResults.map((tr) => (
                <span
                  key={tr.id}
                  className={`px-1.5 py-0.5 rounded font-mono text-[10px] border ${
                    tr.passed
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                      : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                  }`}
                >
                  #{tr.id} {tr.passed ? 'PASS' : 'FAIL'}
                </span>
              ))}
            </div>
          )}

          {submission.compileOutput && (
            <pre className="p-2 rounded bg-[#0b0f16] border border-[#263042] font-mono text-[10px] text-rose-200 whitespace-pre-wrap max-h-28 overflow-y-auto">
              {submission.compileOutput}
            </pre>
          )}

          {submission.submittedCode && (
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setShowCode((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] font-mono text-cyan-300 hover:underline"
                >
                  <Code2 className="w-3 h-3" /> {showCode ? 'Hide Submitted Code' : 'View Submitted Code'}
                </button>
                {showCode && (
                  <button
                    type="button"
                    onClick={() => navigator.clipboard?.writeText(submission.submittedCode || '')}
                    className="inline-flex items-center gap-1 text-[10px] text-slate-400 hover:text-cyan-300"
                  >
                    <Copy className="w-3 h-3" /> Copy
                  </button>
                )}
              </div>
              {showCode && (
                <pre className="p-2.5 rounded bg-[#0b0f16] border border-[#263042] font-mono text-[10px] text-emerald-200 overflow-x-auto max-h-40">
                  {submission.submittedCode}
                </pre>
              )}
            </div>
          )}
        </div>
      )}

      {submission.submittedCode && (
        <div className="flex flex-wrap justify-end gap-2" onClick={(e) => e.stopPropagation()}>
          {submission.hasWaveform && onInspectWaveform && (
            <button
              type="button"
              onClick={() => onInspectWaveform(submission.id)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-emerald-500/40 text-[11px] text-emerald-300 hover:bg-emerald-500/15"
            >
              <Activity className="w-3 h-3" /> Inspect Waveform
            </button>
          )}
          <button
            type="button"
            onClick={() => onRestoreCode(submission.submittedCode || '')}
            className="px-2 py-0.5 rounded border border-cyan-500/40 text-[11px] text-cyan-300 hover:bg-cyan-500/15"
          >
            Restore Code into Editor
          </button>
        </div>
      )}
    </div>
  );
};

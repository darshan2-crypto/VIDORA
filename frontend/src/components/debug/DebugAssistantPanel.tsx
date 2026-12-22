import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Bot,
  Check,
  Copy,
  Info,
  Lightbulb,
  Lock,
  RotateCcw,
  Send,
  Settings2,
  Sparkles,
  Wrench,
  Zap,
} from 'lucide-react';
import { AiProviderConfigDrawer } from '@/components/debug/AiProviderConfigDrawer';
import { api } from '@/services/api';
import { useAiStore } from '@/stores/useAiStore';
import type { DebugAssistResponse, DiagnosticItem } from '@/types';

interface DebugAssistantPanelProps {
  diagnostics: DiagnosticItem[];
  activeFilePath?: string | null;
  activeFileContent?: string;
  contextFiles?: Array<{ path: string; content: string }>;
  compileStderr?: string;
  simStderr?: string;
  simStdout?: string;
  waveformSummary?: Record<string, unknown>;
  challengeContext?: Record<string, unknown>;
  onJumpToLine?: (file: string, line: number) => void;
  onReanalyze?: () => void;
  onSelectFilePath?: (targetPath: string) => void;
  onRunAfterFix?: () => void;
  onApplyScopedEdit?: (targetFilePath: string, newContent: string) => boolean;
}

export const DebugAssistantPanel: React.FC<DebugAssistantPanelProps> = ({
  diagnostics,
  activeFilePath = null,
  activeFileContent = '',
  contextFiles = [],
  compileStderr = '',
  simStderr = '',
  simStdout = '',
  waveformSummary,
  challengeContext,
  onJumpToLine,
  onReanalyze,
  onSelectFilePath,
  onRunAfterFix,
  onApplyScopedEdit,
}) => {
  const [question, setQuestion] = useState('');
  const [assisting, setAssisting] = useState(false);
  const [assistResult, setAssistResult] = useState<DebugAssistResponse | null>(null);
  const [assistError, setAssistError] = useState<string | null>(null);
  const [lastBackup, setLastBackup] = useState<{ path: string; content: string } | null>(null);
  const [appliedBanner, setAppliedBanner] = useState<string | null>(null);
  const [queuedAutoFixPath, setQueuedAutoFixPath] = useState<string | null>(null);

  // Shared synced AI provider config across Playground, Challenges, and Learning Hub
  const [showAiConfig, setShowAiConfig] = useState(false);
  const [chatHistory, setChatHistory] = useState<Array<{ role: 'user' | 'assistant'; content: string }>>([]);
  const { provider, model, baseUrl, apiKey } = useAiStore();

  const challengeKey = String((challengeContext as { title?: string } | undefined)?.title || '');
  useEffect(() => {
    setAssistResult(null);
    setAssistError(null);
    setLastBackup(null);
    setAppliedBanner(null);
    setChatHistory([]);
  }, [activeFilePath, challengeKey]);

  useEffect(() => {
    if (queuedAutoFixPath && activeFilePath === queuedAutoFixPath) {
      setQueuedAutoFixPath(null);
      runAssist(
        'Diagnose compiler, sign, operator, and RTL lint issues and apply a fix patch directly to this file',
        'debug',
        true,
      );
    }
  }, [activeFilePath, queuedAutoFixPath]);

  const runAssist = async (
    customPrompt?: string,
    assistMode: 'debug' | 'explain' | 'testbench' | 'waveform' | 'socratic' | 'optimize' | 'general' = 'debug',
    autoApplyPatch = false,
  ) => {
    if (!activeFilePath) {
      setAssistError('Open a Verilog/SystemVerilog code file in the editor first.');
      return;
    }
    const promptText = customPrompt ?? question;
    setAssisting(true);
    setAssistError(null);
    setAppliedBanner(null);
    try {
      const res = await api.assistDebug({
        target_file_path: activeFilePath,
        target_file_content: activeFileContent,
        context_files: contextFiles,
        compile_stderr: compileStderr,
        sim_stderr: simStderr,
        sim_stdout: simStdout,
        user_question: promptText,
        assist_mode: assistMode,
        history: chatHistory.slice(-6),
        waveform_summary: waveformSummary,
        challenge_context: challengeContext,
        provider: provider === 'auto' ? undefined : provider,
        model: model.trim() || undefined,
        base_url: baseUrl.trim() || undefined,
        api_key: apiKey.trim() || undefined,
      });
      setAssistResult(res);
      if (
        autoApplyPatch &&
        res.hasPatch &&
        res.patchedContent &&
        onApplyScopedEdit &&
        res.targetFile === activeFilePath
      ) {
        const prevContent = activeFileContent;
        const ok = onApplyScopedEdit(res.targetFile, res.patchedContent);
        if (ok) {
          setLastBackup({ path: res.targetFile, content: prevContent });
          setAppliedBanner(
            `Auto-corrected errors in '${res.targetFile}' directly in editor${res.summary ? ` (${res.summary})` : ''}. Re-run simulation to verify or Revert.`,
          );
          if (!customPrompt) setQuestion('');
        }
      }
      if (promptText.trim()) {
        setChatHistory((prev) => [
          ...prev.slice(-4),
          { role: 'user', content: promptText.trim() },
          { role: 'assistant', content: res.explanation.slice(0, 1200) },
        ]);
      }
    } catch (err) {
      setAssistError(err instanceof Error ? err.message : 'AI Debug Assist failed');
    } finally {
      setAssisting(false);
    }
  };

  const baseFileName = (p: string) => p.replace(/\\/g, '/').split('/').pop() || p;

  const combinedDiagnostics = assistResult?.diagnostics?.length ? assistResult.diagnostics : diagnostics;
  const otherFileDiag = combinedDiagnostics.find(
    (d) =>
      d.severity === 'error' &&
      d.file &&
      activeFilePath &&
      baseFileName(d.file) !== baseFileName(activeFilePath) &&
      contextFiles.some((f) => baseFileName(f.path) === baseFileName(d.file)),
  );
  const otherFileMatch = otherFileDiag
    ? contextFiles.find((f) => baseFileName(f.path) === baseFileName(otherFileDiag.file))
    : undefined;

  const handleApplyPatch = () => {
    if (!assistResult?.hasPatch || !assistResult.patchedContent || !onApplyScopedEdit || !activeFilePath) return;
    // Strict single-file scope check on client as well as server
    if (assistResult.targetFile !== activeFilePath) {
      setAssistError(`Blocked: patch target '${assistResult.targetFile}' does not match active file '${activeFilePath}'.`);
      return;
    }
    const prevContent = activeFileContent;
    const ok = onApplyScopedEdit(assistResult.targetFile, assistResult.patchedContent);
    if (ok) {
      setLastBackup({ path: assistResult.targetFile, content: prevContent });
      setAppliedBanner(`Applied scoped edit to '${assistResult.targetFile}' only. Review in editor and re-run simulation.`);
    } else {
      setAssistError(`Unable to apply edit: active editor tab does not match '${assistResult.targetFile}'.`);
    }
  };

  const handleRevert = () => {
    if (!lastBackup || !onApplyScopedEdit) return;
    const ok = onApplyScopedEdit(lastBackup.path, lastBackup.content);
    if (ok) {
      setAppliedBanner(`Reverted '${lastBackup.path}' to pre-edit contents.`);
      setLastBackup(null);
    } else {
      setAssistError(`Switch back to '${lastBackup.path}' before reverting.`);
    }
  };

  return (
    <div className="h-full overflow-y-auto p-3 bg-[#0b0f16] space-y-3 text-xs">
      {/* Header + Strict Single-File Edit Scope Badge */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#263042] pb-2">
        <div className="flex items-center gap-2 text-slate-200 font-medium">
          <Bot className="w-4 h-4 text-cyan-300" />
          <span>AI Debugging Assistant</span>
          <span className="text-[11px] font-mono text-slate-400">({diagnostics.length} diagnostic(s))</span>
          {activeFilePath && (
            <span
              title="AI assistant can read project HDL context and edit ONLY this active code file."
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-[10px] font-mono text-emerald-300"
            >
              <Lock className="w-2.5 h-2.5" /> Edit scope: {activeFilePath} only
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowAiConfig((v) => !v)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#263042] bg-[#161b22] text-[11px] text-slate-300 hover:text-cyan-300"
          >
            <Settings2 className="w-3 h-3" /> {provider === 'auto' ? 'Smart AI' : provider}
          </button>
          {onReanalyze && (
            <button
              type="button"
              onClick={onReanalyze}
              className="px-2.5 py-1 rounded border border-[#263042] bg-[#161b22] text-[11px] text-cyan-300 hover:border-cyan-500/40"
            >
              Analyze RTL
            </button>
          )}
        </div>
      </div>

      {/* Synced AI Provider Config Drawer */}
      {showAiConfig && <AiProviderConfigDrawer />}

      {/* Interactive AI Ask & Scoped Patch Bar */}
      {activeFilePath && onApplyScopedEdit && (
        <div className="space-y-2">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const trimmed = question.trim();
              const isPassiveQuestionOnly =
                trimmed.length > 0 &&
                /^\s*(?:what|why|how|explain|describe|compare|difference|tell me|can you explain)\b/i.test(trimmed) &&
                !/(?:fix|correct|repair|auto|patch|solve|debug|error|wrong|issue|mistake|broken|fail|sign|testbench|bug|syntax|timescale|vcd|dump|finish|edit|update|not\s+work)/i.test(
                  trimmed,
                );
              runAssist(undefined, 'debug', !isPassiveQuestionOnly);
            }}
            className="flex gap-1.5"
          >
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder={`Ask AI to debug or edit ${activeFilePath} only...`}
              className="flex-1 px-2.5 py-1.5 rounded bg-[#111827] border border-[#263042] text-xs text-slate-100 focus:outline-none focus:border-cyan-500"
            />
            <button
              type="submit"
              disabled={assisting}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-cyan-500 text-slate-950 font-semibold hover:bg-cyan-400 disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              {assisting ? 'Thinking...' : 'Ask AI'}
            </button>
          </form>

          <div className="flex flex-wrap gap-1.5 text-[11px]">
            <button
              type="button"
              disabled={assisting}
              onClick={() => runAssist('Diagnose compiler, sign, operator, and RTL lint issues and apply a fix patch directly to this file', 'debug', true)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-cyan-500/30 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/20"
            >
              <Sparkles className="w-3 h-3" /> Auto-Fix {activeFilePath}
            </button>
            {otherFileMatch && onSelectFilePath && (
              <button
                type="button"
                disabled={assisting}
                onClick={() => {
                  setQueuedAutoFixPath(otherFileMatch.path);
                  onSelectFilePath(otherFileMatch.path);
                }}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-amber-500/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25 disabled:opacity-50"
              >
                <Sparkles className="w-3 h-3" /> Switch &amp; Auto-Fix {otherFileMatch.path}
              </button>
            )}
            <button
              type="button"
              disabled={assisting}
              onClick={() => runAssist('Explain this Verilog module line by line', 'explain')}
              className="px-2 py-0.5 rounded border border-[#263042] bg-[#111827] text-slate-300 hover:text-cyan-300"
            >
              Explain Line-by-Line
            </button>
            <button
              type="button"
              disabled={assisting}
              onClick={() => runAssist('Analyze RTL architecture, registers, timing, and area optimizations', 'optimize')}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#263042] bg-[#111827] text-slate-300 hover:text-emerald-300"
            >
              <Zap className="w-3 h-3" /> Optimize &amp; Metrics
            </button>
            <button
              type="button"
              disabled={assisting}
              onClick={() => runAssist('Generate a self-checking testbench matching this DUT', 'testbench')}
              className="px-2 py-0.5 rounded border border-[#263042] bg-[#111827] text-slate-300 hover:text-cyan-300"
            >
              Generate Testbench
            </button>
            {waveformSummary && (
              <button
                type="button"
                disabled={assisting}
                onClick={() => runAssist('Analyze the simulated waveform transitions and signal anomalies', 'waveform')}
                className="px-2 py-0.5 rounded border border-[#263042] bg-[#111827] text-slate-300 hover:text-emerald-300"
              >
                Analyze Waveform
              </button>
            )}
            {challengeContext && (
              <button
                type="button"
                disabled={assisting}
                onClick={() => runAssist('Give me a Socratic hint for failing cases without spoiling the code', 'socratic')}
                className="px-2 py-0.5 rounded border border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20"
              >
                Socratic Hint
              </button>
            )}
            <button
              type="button"
              disabled={assisting}
              onClick={() => runAssist('Add missing timescale and VCD dumpvars or $finish if testbench', 'debug', true)}
              className="px-2 py-0.5 rounded border border-[#263042] bg-[#111827] text-slate-300 hover:text-cyan-300"
            >
              + Add Timescale / VCD / $finish
            </button>
          </div>
        </div>
      )}

      {assistError && (
        <div className="p-2 rounded border border-rose-500/40 bg-rose-500/10 text-rose-200">{assistError}</div>
      )}
      {appliedBanner && (
        <div className="p-2 rounded border border-emerald-500/40 bg-emerald-500/10 text-emerald-200 flex flex-wrap items-center justify-between gap-2">
          <span>
            {appliedBanner}
            {otherFileMatch ? ` (${otherFileMatch.path} also has errors.)` : ''}
          </span>
          <div className="flex items-center gap-1.5">
            {otherFileMatch && onSelectFilePath && (
              <button
                type="button"
                onClick={() => {
                  setQueuedAutoFixPath(otherFileMatch.path);
                  onSelectFilePath(otherFileMatch.path);
                }}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-amber-500/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25"
              >
                Fix {otherFileMatch.path} Next
              </button>
            )}
            {onRunAfterFix && (
              <button
                type="button"
                onClick={onRunAfterFix}
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-emerald-500 text-slate-950 font-semibold hover:bg-emerald-400"
              >
                Re-Run Simulation
              </button>
            )}
            {lastBackup && (
              <button
                type="button"
                onClick={handleRevert}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-emerald-400/40 text-emerald-200 hover:bg-emerald-500/20"
              >
                <RotateCcw className="w-3 h-3" /> Revert
              </button>
            )}
          </div>
        </div>
      )}

      {/* AI Response & Single-File Unified Diff Patch */}
      {assistResult && (
        <div className="p-3 rounded border border-cyan-500/40 bg-[#111827] space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-cyan-300 font-semibold">
              <Sparkles className="w-3.5 h-3.5" />
              <span>AI Assistant ({assistResult.providerUsed})</span>
            </div>
            <span className="font-mono text-[10px] text-slate-400">
              Target: {assistResult.targetFile} ({assistResult.editScope})
            </span>
          </div>

          <pre className="whitespace-pre-wrap font-sans text-xs text-slate-200 leading-relaxed">
            {assistResult.explanation}
          </pre>

          {!assistResult.hasPatch && otherFileMatch && onSelectFilePath && (
            <div className="pt-1 flex flex-wrap items-center justify-between gap-2 border-t border-cyan-500/20">
              <span className="text-[11px] text-amber-200">
                Compiler error detected inside <code>{otherFileMatch.path}</code> (AI edit scope stays locked to one file at a time).
              </span>
              <button
                type="button"
                onClick={() => {
                  setQueuedAutoFixPath(otherFileMatch.path);
                  onSelectFilePath(otherFileMatch.path);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-amber-500 text-slate-950 font-semibold hover:bg-amber-400"
              >
                <Wrench className="w-3 h-3" /> Switch &amp; Auto-Fix {otherFileMatch.path}
              </button>
            </div>
          )}

          {assistResult.generatedCodeBlock && (
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] text-emerald-300">Generated Testbench / Helper Code:</span>
                <button
                  type="button"
                  onClick={() => navigator.clipboard?.writeText(assistResult.generatedCodeBlock || '')}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#263042] text-[11px] text-slate-300 hover:text-cyan-300"
                >
                  <Copy className="w-3 h-3" /> Copy Testbench
                </button>
              </div>
              <pre className="p-2.5 rounded bg-[#0d1117] border border-[#263042] font-mono text-[11px] text-emerald-200 overflow-x-auto leading-relaxed">
                {assistResult.generatedCodeBlock}
              </pre>
            </div>
          )}

          {assistResult.hasPatch && assistResult.unifiedDiff && (
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] text-amber-300">
                  Proposed Edit ({assistResult.targetFile}):
                </span>
                {onApplyScopedEdit && (
                  appliedBanner ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-[11px] font-mono">
                      <Check className="w-3 h-3" /> Applied to Editor
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={handleApplyPatch}
                      className="inline-flex items-center gap-1 px-3 py-1 rounded bg-emerald-500 text-slate-950 font-semibold hover:bg-emerald-400"
                    >
                      <Check className="w-3.5 h-3.5" /> Apply Edit to {assistResult.targetFile}
                    </button>
                  )
                )}
              </div>
              <pre className="p-2.5 rounded bg-[#0d1117] border border-[#263042] font-mono text-[11px] overflow-x-auto leading-relaxed">
                {assistResult.unifiedDiff.split('\n').map((ln, idx) => (
                  <div
                    key={idx}
                    className={
                      ln.startsWith('+') && !ln.startsWith('+++')
                        ? 'text-emerald-300 bg-emerald-500/10'
                        : ln.startsWith('-') && !ln.startsWith('---')
                          ? 'text-rose-300 bg-rose-500/10'
                          : 'text-slate-400'
                    }
                  >
                    {ln}
                  </div>
                ))}
              </pre>
            </div>
          )}
        </div>
      )}

      {/* Diagnostics Cards */}
      {diagnostics.length === 0 ? (
        <div className="py-4 text-center text-slate-500">
          No compiler errors or RTL lint warnings detected. Suggestions and AI edits only modify the active code file when you click Apply Edit.
        </div>
      ) : (
        <div className="space-y-2">
          {diagnostics.map((d, idx) => {
            const Icon = d.severity === 'error' ? AlertCircle : d.severity === 'warning' ? AlertTriangle : Info;
            const borderClass =
              d.severity === 'error'
                ? 'border-rose-500/40 bg-rose-500/5'
                : d.severity === 'warning'
                  ? 'border-amber-500/40 bg-amber-500/5'
                  : 'border-cyan-500/30 bg-cyan-500/5';
            const badgeClass =
              d.severity === 'error'
                ? 'text-rose-300'
                : d.severity === 'warning'
                  ? 'text-amber-300'
                  : 'text-cyan-300';

            return (
              <div key={`${d.title}-${idx}`} className={`p-3 rounded border ${borderClass} space-y-1.5`}>
                <div className="flex items-center justify-between gap-2">
                  <div className={`flex items-center gap-1.5 font-semibold ${badgeClass}`}>
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{d.title}</span>
                    <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-[#0d1117] border border-[#263042]">
                      {d.source}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {d.file && activeFilePath && baseFileName(d.file) !== baseFileName(activeFilePath) && onSelectFilePath && (() => {
                      const cardMatch = contextFiles.find((f) => baseFileName(f.path) === baseFileName(d.file));
                      return cardMatch ? (
                        <button
                          type="button"
                          disabled={assisting}
                          onClick={() => {
                            setQueuedAutoFixPath(cardMatch.path);
                            onSelectFilePath(cardMatch.path);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-cyan-500/40 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25 text-[11px]"
                        >
                          <Sparkles className="w-3 h-3" /> Fix {cardMatch.path} with AI
                        </button>
                      ) : null;
                    })()}
                    {d.file && d.line && onJumpToLine && (
                      <button
                        type="button"
                        onClick={() => onJumpToLine(d.file, d.line!)}
                        className="font-mono text-[11px] text-cyan-300 hover:underline"
                      >
                        {d.file}:{d.line}
                      </button>
                    )}
                  </div>
                </div>
                <div className="font-mono text-[11px] text-slate-300 bg-[#0d1117] px-2 py-1 rounded border border-[#263042]">
                  {d.message}
                </div>
                <p className="text-slate-300 leading-relaxed">{d.explanation}</p>
                <div className="flex items-start gap-1.5 text-emerald-300 bg-emerald-500/5 border border-emerald-500/20 rounded p-2">
                  <Lightbulb className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>
                    <strong>Suggested Fix:</strong> {d.suggestion}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

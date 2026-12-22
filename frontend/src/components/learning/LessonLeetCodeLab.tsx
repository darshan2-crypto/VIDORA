import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Editor from '@monaco-editor/react';
import {
  AlignLeft,
  BookOpen,
  Bot,
  CheckCircle2,
  Code2,
  Copy,
  Cpu,
  ExternalLink,
  FileText,
  FlaskConical,
  History,
  Lightbulb,
  Pause,
  Play,
  RotateCcw,
  Send,
  Star,
  StickyNote,
  Trophy,
  XCircle,
} from 'lucide-react';
import { ChallengeNotesTab } from '@/components/leetcode/ChallengeNotesTab';
import { InteractiveSampleTestcases } from '@/components/leetcode/InteractiveSampleTestcases';
import { RtlSubmissionDetailCard } from '@/components/leetcode/RtlSubmissionDetailCard';
import type { LabTutorContext } from '@/components/learning/LessonAiTutor';
import { WaveformViewer } from '@/components/waveform/WaveformViewer';
import { api } from '@/services/api';
import { useAuthStore } from '@/stores/useAuthStore';
import type { ChallengeDetail, ChallengeEvalResult, ChallengeRunResult, ChallengeSummary, WaveformData } from '@/types';
import { registerVerilogLanguage } from '@/utils/verilogHighlight';
import {
  extractEditableSampleCases,
  formatElapsedTime,
  formatVerilogSource,
  type EditableSampleCase,
} from '@/utils/verilogFormatter';

interface LessonLeetCodeLabProps {
  challengeSlug: string;
  externalCode?: string | null;
  onExternalCodeConsumed?: () => void;
  onAccepted?: () => void;
  onLabStateChange?: (ctx: LabTutorContext) => void;
  onAskAiTutor?: (prompt: string) => void;
}

export const LessonLeetCodeLab: React.FC<LessonLeetCodeLabProps> = ({
  challengeSlug,
  externalCode = null,
  onExternalCodeConsumed,
  onAccepted,
  onLabStateChange,
  onAskAiTutor,
}) => {
  const { user } = useAuthStore();
  const [allChallenges, setAllChallenges] = useState<ChallengeSummary[]>([]);
  const [selectedSlug, setSelectedSlug] = useState(challengeSlug);
  const [challenge, setChallenge] = useState<ChallengeDetail | null>(null);
  const [code, setCode] = useState('');
  const [customTb, setCustomTb] = useState('');
  const [sampleCases, setSampleCases] = useState<EditableSampleCase[]>([]);
  const [activeSampleCaseIdx, setActiveSampleCaseIdx] = useState(0);
  const [useRawTb, setUseRawTb] = useState(false);
  const [standard, setStandard] = useState<'2005' | '2012'>('2005');
  const [problemTab, setProblemTab] = useState<'spec' | 'implementation' | 'submissions' | 'notes'>('spec');
  const [showRefSolution, setShowRefSolution] = useState(false);
  const [hintsShown, setHintsShown] = useState(0);
  const [expandedSubId, setExpandedSubId] = useState<string | null>(null);
  const [historyWaveform, setHistoryWaveform] = useState<WaveformData | null>(null);
  const [timerSec, setTimerSec] = useState(0);
  const [timerRunning, setTimerRunning] = useState(true);
  const [running, setRunning] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [runResult, setRunResult] = useState<ChallengeRunResult | null>(null);
  const [evalResult, setEvalResult] = useState<ChallengeEvalResult | null>(null);
  const [activeTab, setActiveTab] = useState<'cases' | 'testcase' | 'console' | 'waveform'>('cases');
  const [error, setError] = useState<string | null>(null);
  const submitFnRef = useRef<() => void>(() => {});
  const runFnRef = useRef<() => void>(() => {});

  const draftKey = (slug: string) => `vt_lab_draft_${slug}`;
  const updateLabCode = (nextCode: string, slugOverride?: string) => {
    setCode(nextCode);
    const s = slugOverride || challenge?.slug;
    if (s && typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(draftKey(s), nextCode);
      } catch {
        // ignore storage quota errors
      }
    }
  };

  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => setTimerSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [timerRunning]);

  useEffect(() => {
    setSelectedSlug(challengeSlug);
  }, [challengeSlug]);

  useEffect(() => {
    api.listChallenges().then((r) => setAllChallenges(r.challenges)).catch(() => {});
  }, []);

  useEffect(() => {
    if (externalCode !== null && externalCode !== undefined) {
      updateLabCode(externalCode);
      onExternalCodeConsumed?.();
    }
  }, [externalCode, onExternalCodeConsumed]);

  const loadChallenge = async (slugToLoad: string) => {
    try {
      const detail = await api.getChallenge(slugToLoad);
      setChallenge(detail);
      let initialCode = detail.starterCode;
      if (typeof window !== 'undefined') {
        const saved = window.localStorage.getItem(draftKey(detail.slug));
        if (saved && saved.trim()) initialCode = saved;
      }
      setCode(initialCode);
      setCustomTb(detail.sampleTestbench || '');
      const parsedCases = extractEditableSampleCases(detail.starterCode, detail.examples);
      setSampleCases(parsedCases);
      setActiveSampleCaseIdx(0);
      setUseRawTb(parsedCases.length === 0);
      setHintsShown(0);
      setShowRefSolution(false);
      setExpandedSubId(null);
      setHistoryWaveform(null);
      setTimerSec(0);
      setRunResult(null);
      setEvalResult(null);
      setError(null);
    } catch {
      setChallenge(null);
    }
  };

  useEffect(() => {
    loadChallenge(selectedSlug);
  }, [selectedSlug]);

  useEffect(() => {
    if (!challenge || !onLabStateChange) return;
    onLabStateChange({
      challengeSlug: challenge.slug,
      challengeTitle: challenge.title,
      code,
      compileError: evalResult?.compileOutput ?? runResult?.compileOutput ?? '',
      simOutput: evalResult?.simOutput ?? runResult?.simOutput ?? '',
      failedCases: evalResult ? evalResult.testCases.filter((t) => !t.passed).map((t) => t.name) : [],
    });
  }, [challenge, code, evalResult, runResult]);

  if (!challenge) {
    return <div className="p-6 text-xs text-slate-400">Loading LeetCode RTL Lab...</div>;
  }

  const handleRun = async () => {
    setRunning(true);
    setError(null);
    setHistoryWaveform(null);
    try {
      const usingStructured = !useRawTb && sampleCases.length > 0;
      const res = await api.runChallenge(challenge.slug, {
        code,
        standard,
        ...(usingStructured
          ? { structured_cases: sampleCases.map((c) => ({ inputs: c.inputs, expected: c.expected })) }
          : { custom_testbench: customTb }),
      });
      setRunResult(res);
      setEvalResult(null);
      if (res.caseResults && res.caseResults.length > 0) {
        setActiveTab('cases');
      } else {
        setActiveTab(res.success && res.waveform ? 'waveform' : 'console');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sample run failed');
    } finally {
      setRunning(false);
    }
  };

  const handleSubmit = async () => {
    setSubmitting(true);
    setError(null);
    setHistoryWaveform(null);
    try {
      const res = await api.submitChallenge(challenge.slug, { code, standard });
      setEvalResult(res);
      setRunResult(null);
      setActiveTab('cases');
      const refreshed = await api.getChallenge(challenge.slug);
      setChallenge(refreshed);
      if (res.status === 'passed' && onAccepted) {
        onAccepted();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Grader evaluation failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleBookmark = async () => {
    try {
      const res = await api.toggleChallengeBookmark(challenge.slug);
      setChallenge((prev) => (prev ? { ...prev, bookmarked: res.bookmarked } : prev));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to toggle bookmark');
    }
  };

  submitFnRef.current = handleSubmit;
  runFnRef.current = handleRun;

  const waveform = historyWaveform ?? evalResult?.waveform ?? runResult?.waveform ?? null;

  return (
    <div className="rounded-lg border border-amber-500/40 bg-[#0d1117] overflow-hidden">
      {/* Lab Header & Problem Switcher */}
      <div className="px-4 py-3 border-b border-[#263042] bg-[#161b22] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Trophy className="w-4 h-4 text-amber-400 shrink-0" />
          <div className="min-w-0">
            <h3 className="text-xs font-bold text-slate-100 truncate">
              Hands-On LeetCode RTL Lab: {challenge.title}
            </h3>
            <p className="text-[11px] text-slate-400 truncate">{challenge.problemStatement}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="hidden sm:flex items-center gap-1 px-2 py-0.5 rounded bg-[#0d1117] border border-[#263042] font-mono text-[11px] text-slate-300">
            <span>{formatElapsedTime(timerSec)}</span>
            <button
              type="button"
              aria-label={timerRunning ? 'Pause lab timer' : 'Resume lab timer'}
              onClick={() => setTimerRunning((r) => !r)}
              className="text-cyan-300 hover:text-white ml-0.5"
            >
              {timerRunning ? <Pause className="w-2.5 h-2.5" /> : <Play className="w-2.5 h-2.5" />}
            </button>
          </div>
          <button
            type="button"
            aria-label="Bookmark Lab Challenge"
            onClick={handleToggleBookmark}
            className={`p-1 rounded border ${
              challenge.bookmarked
                ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                : 'border-[#263042] bg-[#0d1117] text-slate-400 hover:text-amber-300'
            }`}
          >
            <Star className={`w-3.5 h-3.5 ${challenge.bookmarked ? 'fill-amber-300' : ''}`} />
          </button>
          {allChallenges.length > 0 && (
            <select
              aria-label="Switch LeetCode Lab Problem"
              value={selectedSlug}
              onChange={(e) => setSelectedSlug(e.target.value)}
              className="px-2 py-1 rounded bg-[#0d1117] border border-[#263042] text-[11px] text-slate-200 max-w-[175px]"
            >
              {allChallenges.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {c.title}
                </option>
              ))}
            </select>
          )}
          <Link
            to={`/challenges/${challenge.slug}`}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#263042] text-[11px] text-cyan-300 hover:border-cyan-500/40"
          >
            <ExternalLink className="w-3 h-3" /> Full Studio
          </Link>
        </div>
      </div>

      {/* Inner Problem / Editorial & Implementation / Submissions / Notes Tabs */}
      <div className="px-4 pt-2 border-b border-[#263042] bg-[#111827] flex items-center gap-1 text-xs overflow-x-auto">
        {(
          [
            { id: 'spec', label: 'Problem & Hints', icon: FileText },
            { id: 'implementation', label: 'LeetCode Implementation', icon: BookOpen },
            { id: 'submissions', label: `Submissions (${challenge.submissions.length})`, icon: History },
            { id: 'notes', label: 'Notes', icon: StickyNote },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setProblemTab(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-t border-b-2 text-xs font-medium ${
                problemTab === tab.id
                  ? 'border-cyan-400 text-cyan-300 bg-[#0d1117]'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5" /> {tab.label}
            </button>
          );
        })}
      </div>

      <div className="p-4 space-y-3">
        {problemTab === 'spec' && (
          <div className="space-y-3">
            {challenge.examples && challenge.examples.length > 0 && (
              <div className="grid sm:grid-cols-2 gap-2 text-[11px] font-mono">
                {challenge.examples.slice(0, 2).map((ex, i) => (
                  <div key={i} className="p-2.5 rounded border border-[#263042] bg-[#111827] space-y-0.5">
                    <div className="text-cyan-300 font-semibold">Example {i + 1}</div>
                    <div className="text-slate-300">In: {ex.input}</div>
                    <div className="text-emerald-300">Out: {ex.output}</div>
                  </div>
                ))}
              </div>
            )}

            <div className="grid sm:grid-cols-2 gap-2 text-[11px] font-mono">
              <div className="p-2 rounded bg-[#111827] border border-[#263042] text-slate-300">
                <strong className="text-cyan-300">Inputs:</strong> {challenge.inputSpec}
              </div>
              <div className="p-2 rounded bg-[#111827] border border-[#263042] text-slate-300">
                <strong className="text-emerald-300">Outputs:</strong> {challenge.outputSpec}
              </div>
            </div>

            {challenge.constraints && challenge.constraints.length > 0 && (
              <ul className="text-[11px] font-mono text-slate-400 list-disc list-inside space-y-0.5">
                {challenge.constraints.map((c, idx) => (
                  <li key={idx}>{c}</li>
                ))}
              </ul>
            )}

            {challenge.hints && challenge.hints.length > 0 && (
              <div className="space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-amber-300 font-semibold flex items-center gap-1">
                    <Lightbulb className="w-3.5 h-3.5" /> Interactive Hints ({hintsShown}/{challenge.hints.length})
                  </span>
                  {hintsShown < challenge.hints.length && (
                    <button
                      type="button"
                      onClick={() => setHintsShown((h) => h + 1)}
                      className="px-2 py-0.5 rounded border border-amber-500/40 bg-amber-500/10 text-[11px] text-amber-200 hover:bg-amber-500/20"
                    >
                      Reveal Lab Hint
                    </button>
                  )}
                </div>
                {challenge.hints.slice(0, hintsShown).map((h, i) => (
                  <div key={i} className="p-2 rounded border border-amber-500/30 bg-amber-500/5 text-[11px] text-amber-100">
                    <strong>Hint {i + 1}:</strong> {h}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {problemTab === 'implementation' && challenge.editorial && (
          <div className="space-y-3 text-xs">
            <div className="p-3 rounded border border-cyan-500/30 bg-cyan-500/5 space-y-1.5">
              <div className="font-bold text-cyan-200">{challenge.editorial.approachTitle}</div>
              <p className="text-slate-200">{challenge.editorial.overview}</p>
              <div className="font-mono text-[11px] text-emerald-300">{challenge.editorial.complexity}</div>
              <ol className="list-decimal list-inside text-slate-300 space-y-1 pt-1">
                {challenge.editorial.steps.map((s, idx) => (
                  <li key={idx}>{s}</li>
                ))}
              </ol>
            </div>
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setShowRefSolution((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded border border-[#263042] bg-[#111827] text-cyan-300 hover:border-cyan-500/40"
                >
                  <Code2 className="w-3.5 h-3.5" />
                  {showRefSolution ? 'Hide Reference Implementation' : 'Reveal Reference Implementation'}
                </button>
                {showRefSolution && (challenge.editorial.referenceSolution || challenge.editorial.referencePattern) && (
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        navigator.clipboard?.writeText(
                          challenge.editorial?.referenceSolution || challenge.editorial?.referencePattern || '',
                        )
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#263042] text-[11px] text-slate-300 hover:text-cyan-300"
                    >
                      <Copy className="w-3 h-3" /> Copy
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateLabCode(challenge.editorial?.referenceSolution || challenge.editorial?.referencePattern || '')
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-500 text-slate-950 text-[11px] font-semibold hover:bg-emerald-400"
                    >
                      Load Implementation into Editor
                    </button>
                  </div>
                )}
              </div>
              {showRefSolution && (
                <pre className="p-3 rounded border border-[#263042] bg-[#111827] font-mono text-[11px] text-emerald-200 overflow-x-auto">
                  {challenge.editorial.referenceSolution || challenge.editorial.referencePattern}
                </pre>
              )}
            </div>
          </div>
        )}

        {problemTab === 'submissions' && (
          <div className="space-y-2 text-xs max-h-64 overflow-y-auto">
            {challenge.submissions.length === 0 ? (
              <div className="text-slate-500 py-4 text-center">
                No graded submissions yet. Click &ldquo;Submit Lab&rdquo; below to test against hidden cases.
              </div>
            ) : (
              challenge.submissions.map((sub) => (
                <RtlSubmissionDetailCard
                  key={sub.id}
                  submission={sub}
                  expanded={expandedSubId === sub.id}
                  onToggleExpand={() => setExpandedSubId(expandedSubId === sub.id ? null : sub.id)}
                  onRestoreCode={(c) => updateLabCode(c)}
                  onInspectWaveform={async (subId) => {
                    try {
                      const res = await api.getChallengeSubmissionWaveform(subId);
                      setHistoryWaveform(res.waveform);
                      setActiveTab('waveform');
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Unable to load submission waveform');
                    }
                  }}
                />
              ))
            )}
          </div>
        )}

        {problemTab === 'notes' && (
          <ChallengeNotesTab
            challengeSlug={challenge.slug}
            initialNote={challenge.userNote || ''}
            onSaved={(saved) => setChallenge((prev) => (prev ? { ...prev, userNote: saved } : prev))}
          />
        )}

        {/* Toolbar + Embedded Monaco Editor */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#263042]">
          <div className="flex items-center gap-2 text-[11px] font-mono text-slate-400">
            <span>File: submission.v</span>
            <select
              aria-label="Lab HDL Standard"
              value={standard}
              onChange={(e) => setStandard(e.target.value as '2005' | '2012')}
              className="px-2 py-0.5 rounded bg-[#111827] border border-[#263042] text-cyan-300"
            >
              <option value="2005">Verilog-2005</option>
              <option value="2012">SystemVerilog (-g2012)</option>
            </select>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => updateLabCode(formatVerilogSource(code))}
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#263042] text-[11px] text-slate-300 hover:text-cyan-300"
            >
              <AlignLeft className="w-3 h-3" /> Format
            </button>
            <button
              type="button"
              onClick={() => updateLabCode(challenge.starterCode)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#263042] text-[11px] text-slate-300 hover:text-white"
            >
              <RotateCcw className="w-3 h-3" /> Reset
            </button>
            <button
              type="button"
              disabled={running || submitting}
              onClick={handleRun}
              className="inline-flex items-center gap-1 px-3 py-1 rounded border border-cyan-500/40 bg-[#1c2432] text-cyan-200 text-xs font-semibold hover:bg-cyan-500/20 disabled:opacity-50"
            >
              <Play className="w-3 h-3" /> {running ? 'Running...' : 'Run Sample'}
            </button>
            <button
              type="button"
              disabled={submitting || running}
              onClick={handleSubmit}
              className="inline-flex items-center gap-1 px-3 py-1 rounded bg-emerald-500 text-slate-950 text-xs font-semibold hover:bg-emerald-400 disabled:opacity-50"
            >
              <Send className="w-3 h-3" /> {submitting ? 'Judging...' : 'Submit Lab'}
            </button>
          </div>
        </div>

        {error && <div className="p-2 rounded border border-rose-500/40 bg-rose-500/10 text-xs text-rose-200">{error}</div>}

        <div className="h-64 min-h-[240px] rounded border border-[#263042] overflow-hidden">
          <Editor
            height="100%"
            path={`lab_${challenge.slug}.v`}
            language="verilog"
            value={code}
            keepCurrentModel
            theme={user?.settings.theme || 'verilogtutor-dark'}
            onMount={(editor, monaco) => {
              registerVerilogLanguage(monaco);
              monaco.editor.setTheme(user?.settings.theme || 'verilogtutor-dark');
              editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => submitFnRef.current());
              editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Quote, () => runFnRef.current());
            }}
            onChange={(v) => updateLabCode(v ?? '')}
            options={{
              fontSize: user?.settings.editorFontSize ?? 12,
              fontFamily: 'JetBrains Mono, monospace',
              minimap: { enabled: false },
              automaticLayout: true,
              scrollBeyondLastLine: false,
            }}
          />
        </div>

        {/* Bottom Lab Evaluation Drawer */}
        <div className="rounded border border-[#263042] bg-[#111827] overflow-hidden">
          <div className="px-3 py-2 border-b border-[#263042] bg-[#161b22] flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-1 flex-wrap">
              {(
                [
                  { id: 'cases', label: 'Test Result' },
                  { id: 'testcase', label: 'Custom TB', icon: FlaskConical },
                  { id: 'console', label: 'Console' },
                  { id: 'waveform', label: 'Waveform' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`px-2 py-0.5 rounded ${
                    activeTab === t.id ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            {evalResult ? (
              <span className={`font-mono text-[11px] font-bold ${evalResult.status === 'passed' ? 'text-emerald-300' : 'text-rose-300'}`}>
                {evalResult.status === 'passed' ? 'ACCEPTED (100%)' : `${evalResult.passedCases}/${evalResult.totalCases} Passed`}
              </span>
            ) : runResult ? (
              <span className="font-mono text-[11px] text-cyan-300">
                SAMPLE {runResult.status.toUpperCase()} ({runResult.durationMs}ms)
              </span>
            ) : null}
          </div>

          <div className="p-3">
            {activeTab === 'cases' && (
              <div className="space-y-2 text-xs">
                {evalResult ? (
                  evalResult.testCases.length === 0 ? (
                    <div className="space-y-2">
                      <pre className="text-rose-300 font-mono whitespace-pre-wrap">{evalResult.compileOutput || evalResult.simStderr}</pre>
                      {onAskAiTutor && (
                        <button
                          type="button"
                          onClick={() => onAskAiTutor('Debug the compile error in my active LeetCode Lab code and fix it.')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-amber-500/40 bg-amber-500/10 text-[11px] text-amber-200 hover:bg-amber-500/20"
                        >
                          <Bot className="w-3 h-3" /> Debug with Learning Hub AI Tutor
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {evalResult.rtlMetrics && (
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-slate-300">
                          <div className="flex flex-wrap gap-2">
                            <span className="px-2 py-0.5 rounded bg-[#0d1117] border border-[#263042] text-emerald-300">
                              Runtime: {evalResult.rtlMetrics.latencyMs} ms
                            </span>
                            <span className="px-2 py-0.5 rounded bg-[#0d1117] border border-[#263042] text-cyan-300 inline-flex items-center gap-1">
                              <Cpu className="w-2.5 h-2.5" /> {evalResult.rtlMetrics.flipFlopSignals} FFs
                            </span>
                            <span className="px-2 py-0.5 rounded bg-[#0d1117] border border-[#263042]">
                              {evalResult.rtlMetrics.combBlocks} Comb • {evalResult.rtlMetrics.codeLines} Lines
                            </span>
                          </div>
                          {onAskAiTutor && evalResult.status !== 'passed' && (
                            <button
                              type="button"
                              onClick={() => onAskAiTutor('Debug my active LeetCode Lab code and explain the failing test cases.')}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20"
                            >
                              <Bot className="w-2.5 h-2.5" /> Ask AI Tutor
                            </button>
                          )}
                        </div>
                      )}
                      <div className="grid sm:grid-cols-2 gap-1.5">
                        {evalResult.testCases.map((tc) => (
                          <div
                            key={tc.id}
                            className={`px-2.5 py-1.5 rounded border flex items-center justify-between font-mono ${
                              tc.passed ? 'border-emerald-500/30 bg-emerald-500/5 text-emerald-200' : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                            }`}
                          >
                            <span>#{tc.id} {tc.name}</span>
                            {tc.passed ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> : <XCircle className="w-3.5 h-3.5 text-rose-400" />}
                          </div>
                        ))}
                      </div>
                    </div>
                  )
                ) : runResult ? (
                  <div className="space-y-2">
                    {runResult.caseResults && runResult.caseResults.length > 0 && (
                      <div className="grid sm:grid-cols-2 gap-2">
                        {runResult.caseResults.map((cr) => (
                          <div
                            key={cr.id}
                            className={`p-2 rounded border font-mono text-[11px] space-y-0.5 ${
                              cr.status === 'fail' ? 'border-rose-500/40 bg-rose-500/10' : 'border-emerald-500/40 bg-emerald-500/10'
                            }`}
                          >
                            <div className={cr.status === 'fail' ? 'text-rose-300 font-semibold' : 'text-emerald-300 font-semibold'}>
                              Case #{cr.id}: {cr.status.toUpperCase()}
                            </div>
                            <div className="text-slate-300">In: {cr.input}</div>
                            <div className="text-cyan-200">Actual: {cr.actual}</div>
                          </div>
                        ))}
                      </div>
                    )}
                    <pre className="font-mono text-slate-200 whitespace-pre-wrap">{runResult.simOutput || runResult.compileOutput}</pre>
                  </div>
                ) : (
                  <div className="text-slate-500 text-center py-2">
                    Click <strong className="text-cyan-300">Run Sample</strong> or <strong className="text-emerald-300">Submit Lab</strong> to run Icarus Verilog tests.
                  </div>
                )}
              </div>
            )}

            {activeTab === 'testcase' && (
              <InteractiveSampleTestcases
                cases={sampleCases}
                activeCaseIdx={activeSampleCaseIdx}
                useRawTb={useRawTb}
                customTb={customTb}
                onSelectCase={(idx) => {
                  setActiveSampleCaseIdx(idx);
                  setUseRawTb(false);
                }}
                onSelectRawTb={() => setUseRawTb(true)}
                onChangeCase={(idx, updated) => setSampleCases((prev) => prev.map((c, i) => (i === idx ? updated : c)))}
                onAddCase={() => {
                  if (sampleCases.length === 0) return;
                  const template = sampleCases[sampleCases.length - 1];
                  const nextId = sampleCases.length + 1;
                  setSampleCases((prev) => [
                    ...prev,
                    { id: nextId, label: `Case ${nextId}`, inputs: { ...template.inputs }, expected: { ...template.expected } },
                  ]);
                  setActiveSampleCaseIdx(sampleCases.length);
                  setUseRawTb(false);
                }}
                onRemoveCase={(idx) => {
                  setSampleCases((prev) => prev.filter((_, i) => i !== idx));
                  setActiveSampleCaseIdx(0);
                }}
                onChangeRawTb={setCustomTb}
                onResetRawTb={() => setCustomTb(challenge.sampleTestbench || '')}
              />
            )}

            {activeTab === 'console' && (
              <pre className="font-mono text-xs text-slate-200 whitespace-pre-wrap">
                {[evalResult?.compileOutput ?? runResult?.compileOutput, evalResult?.simOutput ?? runResult?.simOutput, evalResult?.simStderr ?? runResult?.simStderr]
                  .filter(Boolean)
                  .join('\n') || 'No output yet.'}
              </pre>
            )}

            {activeTab === 'waveform' && <WaveformViewer waveform={waveform} heightClass="h-52" />}
          </div>
        </div>
      </div>
    </div>
  );
};

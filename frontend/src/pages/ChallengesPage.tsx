import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import Editor from '@monaco-editor/react';
import {
  AlignLeft,
  BookOpen,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Code2,
  Cpu,
  FileText,
  Flame,
  FlaskConical,
  History,
  Lightbulb,
  ListFilter,
  Pause,
  Play,
  RotateCcw,
  Search,
  Send,
  Shuffle,
  Sparkles,
  Star,
  StickyNote,
  Terminal,
  Trophy,
  X,
  XCircle,
} from 'lucide-react';
import { AppShell } from '@/layouts/AppShell';
import { DebugAssistantPanel } from '@/components/debug/DebugAssistantPanel';
import { ChallengeNotesTab } from '@/components/leetcode/ChallengeNotesTab';
import { InteractiveSampleTestcases } from '@/components/leetcode/InteractiveSampleTestcases';
import { RtlSubmissionDetailCard } from '@/components/leetcode/RtlSubmissionDetailCard';
import { WaveformViewer } from '@/components/waveform/WaveformViewer';
import { api } from '@/services/api';
import { useAuthStore } from '@/stores/useAuthStore';
import type {
  ChallengeDetail,
  ChallengeEvalResult,
  ChallengeRunResult,
  ChallengeSummary,
  WaveformData,
} from '@/types';
import { registerVerilogLanguage } from '@/utils/verilogHighlight';
import {
  extractEditableSampleCases,
  formatElapsedTime,
  formatVerilogSource,
  type EditableSampleCase,
} from '@/utils/verilogFormatter';

const DIFFICULTY_BADGE: Record<string, { label: string; cls: string }> = {
  beginner: { label: 'Easy', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  intermediate: { label: 'Medium', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  advanced: { label: 'Hard', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30' },
};

export const ChallengesPage: React.FC = () => {
  const { challengeId } = useParams<{ challengeId?: string }>();
  const navigate = useNavigate();
  const { user } = useAuthStore();

  const [challenges, setChallenges] = useState<ChallengeSummary[]>([]);
  const [dailySlug, setDailySlug] = useState<string>('');
  const [streakDays, setStreakDays] = useState<number>(0);
  const [active, setActive] = useState<ChallengeDetail | null>(null);
  const [code, setCode] = useState('');
  const [standard, setStandard] = useState<'2005' | '2012'>('2005');
  const [customTb, setCustomTb] = useState('');
  const [sampleCases, setSampleCases] = useState<EditableSampleCase[]>([]);
  const [activeSampleCaseIdx, setActiveSampleCaseIdx] = useState(0);
  const [useRawTb, setUseRawTb] = useState(false);
  const [showDrawer, setShowDrawer] = useState(() => (typeof window !== 'undefined' ? window.innerWidth >= 768 : true));

  // LeetCode Stopwatch Timer
  const [timerSec, setTimerSec] = useState(0);
  const [timerRunning, setTimerRunning] = useState(true);

  // Filters & Sorting (LeetCode problemset style)
  const [search, setSearch] = useState('');
  const [diffFilter, setDiffFilter] = useState<'all' | 'beginner' | 'intermediate' | 'advanced'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'passed' | 'attempted' | 'todo' | 'bookmarked'>('all');
  const [sortBy, setSortBy] = useState<'order' | 'difficulty' | 'acceptance'>('order');

  // Left Problem Tabs & Hints
  const [leftTab, setLeftTab] = useState<'description' | 'editorial' | 'submissions' | 'notes'>('description');
  const [revealedHints, setRevealedHints] = useState<number>(0);
  const [showRefPattern, setShowRefPattern] = useState(false);
  const [expandedSubId, setExpandedSubId] = useState<string | null>(null);

  // Right Bottom Tabs & Run/Submit state
  const [runningSample, setRunningSample] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [runResult, setRunResult] = useState<ChallengeRunResult | null>(null);
  const [evalResult, setEvalResult] = useState<ChallengeEvalResult | null>(null);
  const [historyWaveform, setHistoryWaveform] = useState<WaveformData | null>(null);
  const [bottomTab, setBottomTab] = useState<'cases' | 'testcase' | 'console' | 'debug' | 'waveform'>('cases');
  const [selectedCaseIdx, setSelectedCaseIdx] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const activeSlugRef = useRef<string>('');
  activeSlugRef.current = active?.slug || '';
  const submitFnRef = useRef<() => void>(() => {});
  const runFnRef = useRef<() => void>(() => {});

  const loadList = async () => {
    const res = await api.listChallenges();
    setChallenges(res.challenges);
    if (res.dailyChallengeSlug) setDailySlug(res.dailyChallengeSlug);
    if (typeof res.streakDays === 'number') setStreakDays(res.streakDays);
    return res.challenges;
  };

  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => setTimerSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [timerRunning]);

  const draftKey = (slug: string) => `vt_challenge_draft_${slug}`;

  const updateDraftCode = (nextCode: string, slugOverride?: string) => {
    setCode(nextCode);
    const s = slugOverride || active?.slug;
    if (s && typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(draftKey(s), nextCode);
      } catch {
        // ignore storage quota errors
      }
    }
  };

  useEffect(() => {
    let cancelled = false;
    const boot = async () => {
      try {
        const list = await loadList();
        const target = challengeId || list[0]?.slug;
        if (target && !cancelled) {
          const detail = await api.getChallenge(target);
          if (cancelled) return;
          setActive(detail);
          let initialCode = detail.starterCode;
          if (typeof window !== 'undefined') {
            const savedDraft = window.localStorage.getItem(draftKey(detail.slug));
            if (savedDraft && savedDraft.trim()) initialCode = savedDraft;
          }
          setCode(initialCode);
          setCustomTb(detail.sampleTestbench || '');
          const parsedCases = extractEditableSampleCases(detail.starterCode, detail.examples);
          setSampleCases(parsedCases);
          setActiveSampleCaseIdx(0);
          setUseRawTb(parsedCases.length === 0);
          setTimerSec(0);
          setEvalResult(null);
          setRunResult(null);
          setHistoryWaveform(null);
          setExpandedSubId(null);
          setRevealedHints(0);
          setShowRefPattern(false);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load coding challenges.');
        }
      }
    };
    boot();
    return () => {
      cancelled = true;
    };
  }, [challengeId]);

  const handleRunSample = async () => {
    if (!active || runningSample || submitting) return;
    const targetSlug = active.slug;
    setRunningSample(true);
    setError(null);
    setHistoryWaveform(null);
    try {
      const usingStructured = !useRawTb && sampleCases.length > 0;
      const res = await api.runChallenge(targetSlug, {
        code,
        standard,
        ...(usingStructured
          ? { structured_cases: sampleCases.map((c) => ({ inputs: c.inputs, expected: c.expected })) }
          : { custom_testbench: customTb }),
      });
      if (activeSlugRef.current !== targetSlug) return;
      setRunResult(res);
      setEvalResult(null);
      if (res.caseResults && res.caseResults.length > 0) {
        setBottomTab('cases');
      } else {
        setBottomTab(res.success && res.waveform ? 'waveform' : res.diagnostics.some((d) => d.severity === 'error') ? 'debug' : 'console');
      }
    } catch (err) {
      if (activeSlugRef.current === targetSlug) {
        setError(err instanceof Error ? err.message : 'Sample simulation failed');
      }
    } finally {
      setRunningSample(false);
    }
  };

  const handleToggleBookmark = async () => {
    if (!active) return;
    try {
      const res = await api.toggleChallengeBookmark(active.slug);
      setActive((prev) => (prev ? { ...prev, bookmarked: res.bookmarked } : prev));
      setChallenges((prev) => prev.map((c) => (c.slug === active.slug ? { ...c, bookmarked: res.bookmarked } : c)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update bookmark');
    }
  };

  const handlePickRandom = () => {
    if (challenges.length === 0) return;
    const pool = challenges.filter((c) => c.slug !== active?.slug);
    const list = pool.length > 0 ? pool : challenges;
    const pick = list[Math.floor(Math.random() * list.length)];
    if (pick) navigate(`/challenges/${pick.slug}`);
  };

  const handleSubmit = async () => {
    if (!active || submitting || runningSample) return;
    const targetSlug = active.slug;
    setSubmitting(true);
    setError(null);
    setHistoryWaveform(null);
    try {
      const res = await api.submitChallenge(targetSlug, { code, standard });
      if (activeSlugRef.current !== targetSlug) return;
      setEvalResult(res);
      setRunResult(null);
      setSelectedCaseIdx(0);
      setBottomTab(res.status === 'compile_error' ? 'debug' : 'cases');
      await loadList();
      const refreshed = await api.getChallenge(targetSlug);
      if (activeSlugRef.current === targetSlug) {
        setActive(refreshed);
      }
    } catch (err) {
      if (activeSlugRef.current === targetSlug) {
        setError(err instanceof Error ? err.message : 'Submission failed');
      }
    } finally {
      setSubmitting(false);
    }
  };

  submitFnRef.current = handleSubmit;
  runFnRef.current = handleRunSample;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        handleSubmit();
      } else if ((e.ctrlKey || e.metaKey) && e.key === "'") {
        e.preventDefault();
        handleRunSample();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, code, standard, customTb, submitting, runningSample]);

  const filteredChallenges = challenges
    .filter((c) => {
      if (diffFilter !== 'all' && c.difficulty !== diffFilter) return false;
      if (statusFilter === 'passed' && c.userStatus.status !== 'passed') return false;
      if (statusFilter === 'attempted' && (c.userStatus.status === 'unattempted' || c.userStatus.status === 'passed')) return false;
      if (statusFilter === 'todo' && c.userStatus.status !== 'unattempted') return false;
      if (statusFilter === 'bookmarked' && !c.bookmarked) return false;
      if (
        search &&
        !c.title.toLowerCase().includes(search.toLowerCase()) &&
        !c.category.toLowerCase().includes(search.toLowerCase()) &&
        !(c.tags || []).some((t) => t.toLowerCase().includes(search.toLowerCase()))
      ) {
        return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (sortBy === 'acceptance') return (b.acceptanceRate ?? -1) - (a.acceptanceRate ?? -1);
      if (sortBy === 'difficulty') {
        const rank: Record<string, number> = { beginner: 1, intermediate: 2, advanced: 3 };
        return (rank[a.difficulty] || 9) - (rank[b.difficulty] || 9);
      }
      return a.orderIndex - b.orderIndex;
    });

  const activeIdx = challenges.findIndex((c) => c.id === active?.id);
  const prevChallenge = activeIdx > 0 ? challenges[activeIdx - 1] : null;
  const nextChallenge = activeIdx >= 0 && activeIdx < challenges.length - 1 ? challenges[activeIdx + 1] : null;

  const solvedCount = challenges.filter((c) => c.userStatus.status === 'passed').length;
  const easySolved = challenges.filter((c) => c.difficulty === 'beginner' && c.userStatus.status === 'passed').length;
  const easyTotal = challenges.filter((c) => c.difficulty === 'beginner').length;
  const medSolved = challenges.filter((c) => c.difficulty === 'intermediate' && c.userStatus.status === 'passed').length;
  const medTotal = challenges.filter((c) => c.difficulty === 'intermediate').length;
  const hardSolved = challenges.filter((c) => c.difficulty === 'advanced' && c.userStatus.status === 'passed').length;
  const hardTotal = challenges.filter((c) => c.difficulty === 'advanced').length;

  const activeDiagnostics = evalResult?.diagnostics ?? runResult?.diagnostics ?? [];
  const activeCompileOut = evalResult?.compileOutput ?? runResult?.compileOutput ?? '';
  const activeSimOut = evalResult?.simOutput ?? runResult?.simOutput ?? '';
  const activeSimErr = evalResult?.simStderr ?? runResult?.simStderr ?? '';
  const activeWaveform = historyWaveform ?? evalResult?.waveform ?? runResult?.waveform ?? null;

  const diffBadge = active ? DIFFICULTY_BADGE[active.difficulty] || DIFFICULTY_BADGE.beginner : DIFFICULTY_BADGE.beginner;

  return (
    <AppShell fullHeight>
      <div className="h-full flex flex-col bg-[#0d1117]">
        {/* LeetCode-style Top Action Toolbar */}
        <div className="h-12 shrink-0 px-3 border-b border-[#263042] bg-[#161b22] flex items-center justify-between gap-2 overflow-x-auto">
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowDrawer((v) => !v)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-[#263042] bg-[#111827] text-xs font-medium text-slate-200 hover:border-cyan-500/40"
            >
              <ListFilter className="w-3.5 h-3.5 text-cyan-300" />
              <span>Problem List</span>
              <span className="font-mono text-[11px] text-emerald-300">
                {solvedCount}/{challenges.length}
              </span>
            </button>

            <div className="flex items-center rounded border border-[#263042] bg-[#0d1117]">
              <button
                type="button"
                disabled={!prevChallenge}
                onClick={() => prevChallenge && navigate(`/challenges/${prevChallenge.slug}`)}
                title="Previous Problem"
                className="p-1.5 text-slate-300 hover:text-cyan-300 disabled:opacity-30"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={!nextChallenge}
                onClick={() => nextChallenge && navigate(`/challenges/${nextChallenge.slug}`)}
                title="Next Problem"
                className="p-1.5 border-l border-[#263042] text-slate-300 hover:text-cyan-300 disabled:opacity-30"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="hidden xl:flex items-center gap-2 text-[11px] font-mono pl-2 border-l border-[#263042]">
              <span className="text-emerald-300">Easy {easySolved}/{easyTotal}</span>
              <span className="text-amber-300">Med {medSolved}/{medTotal}</span>
              <span className="text-rose-300">Hard {hardSolved}/{hardTotal}</span>
            </div>

            <button
              type="button"
              onClick={handlePickRandom}
              title="Pick Random Challenge"
              className="hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded border border-[#263042] bg-[#0d1117] text-[11px] text-slate-300 hover:text-cyan-300"
            >
              <Shuffle className="w-3 h-3" /> Pick One
            </button>

            {dailySlug && (
              <button
                type="button"
                onClick={() => navigate(`/challenges/${dailySlug}`)}
                title="Jump to Today's Daily Challenge"
                className="hidden lg:inline-flex items-center gap-1 px-2 py-1 rounded border border-amber-500/30 bg-amber-500/10 text-[11px] text-amber-200 hover:bg-amber-500/20"
              >
                <Calendar className="w-3 h-3" /> Daily
              </button>
            )}

            <span
              title="Consecutive Days With Submissions"
              className="hidden lg:inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#0d1117] border border-[#263042] font-mono text-[11px] text-amber-300"
            >
              <Flame className="w-3 h-3" /> {streakDays}d
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden md:flex items-center gap-1 px-2 py-1 rounded bg-[#0d1117] border border-[#263042] font-mono text-[11px] text-slate-300">
              <span>{formatElapsedTime(timerSec)}</span>
              <button
                type="button"
                aria-label={timerRunning ? 'Pause timer' : 'Resume timer'}
                onClick={() => setTimerRunning((r) => !r)}
                className="text-cyan-300 hover:text-white ml-1"
              >
                {timerRunning ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
              </button>
              <button
                type="button"
                aria-label="Reset timer"
                onClick={() => setTimerSec(0)}
                className="text-slate-400 hover:text-white"
              >
                <RotateCcw className="w-2.5 h-2.5" />
              </button>
            </div>

            {active && (
              <button
                type="button"
                aria-label="Toggle Bookmark"
                onClick={handleToggleBookmark}
                title={active.bookmarked ? 'Remove bookmark' : 'Bookmark problem'}
                className={`p-1.5 rounded border ${
                  active.bookmarked
                    ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                    : 'border-[#263042] bg-[#0d1117] text-slate-400 hover:text-amber-300'
                }`}
              >
                <Star className={`w-3.5 h-3.5 ${active.bookmarked ? 'fill-amber-300' : ''}`} />
              </button>
            )}

            <select
              aria-label="Challenge HDL Standard"
              value={standard}
              onChange={(e) => setStandard(e.target.value as '2005' | '2012')}
              className="px-2 py-1 rounded bg-[#0d1117] border border-[#263042] text-xs font-mono text-cyan-300"
            >
              <option value="2005">Verilog-2005</option>
              <option value="2012">SystemVerilog (-g2012)</option>
            </select>

            <button
              type="button"
              onClick={() => updateDraftCode(formatVerilogSource(code))}
              title="Format Verilog Code"
              className="hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded border border-[#263042] text-xs text-slate-300 hover:text-cyan-300"
            >
              <AlignLeft className="w-3.5 h-3.5" /> Format
            </button>

            <button
              type="button"
              onClick={() => active && updateDraftCode(active.starterCode)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#263042] text-xs text-slate-300 hover:text-white"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset Code
            </button>

            <button
              type="button"
              disabled={runningSample || submitting || !active}
              onClick={handleRunSample}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded border border-cyan-500/40 bg-[#1c2432] text-cyan-200 text-xs font-semibold hover:bg-cyan-500/20 disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" />
              {runningSample ? 'Running...' : 'Run Sample'}
            </button>

            <button
              type="button"
              disabled={submitting || runningSample || !active}
              onClick={handleSubmit}
              className="inline-flex items-center gap-1.5 px-4 py-1 rounded bg-emerald-500 text-slate-950 text-xs font-semibold hover:bg-emerald-400 disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              {submitting ? 'Judging...' : 'Submit & Evaluate'}
            </button>
          </div>
        </div>

        {/* Main LeetCode Workspace Body */}
        <div className="flex-1 min-h-0 flex overflow-hidden relative">
          {/* Problemset Filterable Sidebar */}
          {showDrawer && (
            <aside className="w-64 lg:w-72 shrink-0 border-r border-[#263042] bg-[#111827] flex flex-col z-20 max-md:absolute max-md:inset-y-0 max-md:left-0 max-md:shadow-2xl">
              <div className="p-2.5 border-b border-[#263042] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-100 flex items-center gap-1.5">
                    <Trophy className="w-3.5 h-3.5 text-amber-400" /> Challenge Bank
                  </span>
                  <button type="button" aria-label="Close problem drawer" onClick={() => setShowDrawer(false)} className="text-slate-400 hover:text-white">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search title or tag..."
                    className="w-full pl-7 pr-2 py-1 rounded bg-[#0d1117] border border-[#263042] text-xs text-slate-200 focus:outline-none focus:border-cyan-500"
                  />
                </div>
                <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                  <select
                    aria-label="Filter Difficulty"
                    value={diffFilter}
                    onChange={(e) => setDiffFilter(e.target.value as typeof diffFilter)}
                    className="px-2 py-1 rounded bg-[#0d1117] border border-[#263042] text-slate-300"
                  >
                    <option value="all">All Diff</option>
                    <option value="beginner">Easy</option>
                    <option value="intermediate">Medium</option>
                    <option value="advanced">Hard</option>
                  </select>
                  <select
                    aria-label="Filter Status"
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
                    className="px-2 py-1 rounded bg-[#0d1117] border border-[#263042] text-slate-300"
                  >
                    <option value="all">All Status</option>
                    <option value="passed">Solved</option>
                    <option value="attempted">Attempted</option>
                    <option value="todo">Todo</option>
                    <option value="bookmarked">Starred ★</option>
                  </select>
                </div>
                <select
                  aria-label="Sort Challenges"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                  className="w-full px-2 py-1 rounded bg-[#0d1117] border border-[#263042] text-[11px] text-slate-300"
                >
                  <option value="order">Sort: Curriculum Order (#)</option>
                  <option value="difficulty">Sort: Difficulty (Easy → Hard)</option>
                  <option value="acceptance">Sort: Highest Acceptance %</option>
                </select>
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-[#1c2432]">
                {filteredChallenges.map((c) => {
                  const isSelected = active?.id === c.id;
                  const passed = c.userStatus.status === 'passed';
                  const badge = DIFFICULTY_BADGE[c.difficulty] || DIFFICULTY_BADGE.beginner;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => navigate(`/challenges/${c.slug}`)}
                      className={`w-full text-left px-3 py-2.5 flex items-center justify-between gap-2 ${
                        isSelected ? 'bg-cyan-500/15 border-l-2 border-cyan-400' : 'hover:bg-[#161b22]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-200 truncate flex items-center gap-1">
                          {dailySlug === c.slug && <span className="text-[9px] px-1 rounded bg-amber-500/20 text-amber-300 font-mono">DAILY</span>}
                          <span className="truncate">{c.title}</span>
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5 text-[10px] font-mono">
                          <span className={`px-1.5 rounded border ${badge.cls}`}>{badge.label}</span>
                          <span className="text-slate-500 truncate">{c.category}</span>
                          {c.acceptanceRate !== null && c.acceptanceRate !== undefined && (
                            <span className="text-emerald-300/80 ml-auto">{c.acceptanceRate}%</span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {c.bookmarked && <Star className="w-3.5 h-3.5 text-amber-300 fill-amber-300" />}
                        {passed && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
                      </div>
                    </button>
                  );
                })}
              </div>
            </aside>
          )}

          {/* Split Screen: Problem Description Pane | Editor + Testbench Results */}
          {!active ? (
            <div className="flex-1 p-6 text-xs">
              {error ? (
                <div className="p-4 rounded border border-rose-500/40 bg-rose-500/10 text-rose-200 max-w-lg">
                  {error}
                </div>
              ) : (
                <div className="text-slate-400">Loading challenge workspace...</div>
              )}
            </div>
          ) : (
            <div className="flex-1 min-w-0 grid lg:grid-cols-12 lg:overflow-hidden overflow-y-auto">
              {/* Left Pane: Problem Description / Editorial / Submissions */}
              <section className="lg:col-span-5 border-r border-[#263042] bg-[#111827] flex flex-col min-h-0">
                <div className="h-10 shrink-0 px-3 border-b border-[#263042] bg-[#161b22] flex items-center gap-1 text-xs overflow-x-auto">
                  {(
                    [
                      { id: 'description', label: 'Description', icon: FileText },
                      { id: 'editorial', label: 'Editorial', icon: BookOpen },
                      { id: 'submissions', label: `Submissions (${active.submissions.length})`, icon: History },
                      { id: 'notes', label: 'Notes', icon: StickyNote },
                    ] as const
                  ).map((t) => {
                    const Icon = t.icon;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setLeftTab(t.id)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded font-medium ${
                          leftTab === t.id ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" /> {t.label}
                      </button>
                    );
                  })}
                </div>

                <div className="flex-1 overflow-y-auto p-4 space-y-4">
                  {leftTab === 'description' && (
                    <>
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h1 className="text-lg font-bold text-slate-100">{active.title}</h1>
                          <span className={`px-2 py-0.5 rounded border text-[11px] font-mono ${diffBadge.cls}`}>
                            {diffBadge.label}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
                          {(active.tags || [active.category]).map((tag) => (
                            <span key={tag} className="px-2 py-0.5 rounded bg-[#0d1117] border border-[#263042] text-slate-300">
                              {tag}
                            </span>
                          ))}
                          {active.acceptanceRate !== null && active.acceptanceRate !== undefined && (
                            <span className="text-slate-400 ml-auto">
                              Acceptance: <strong className="text-emerald-300">{active.acceptanceRate}%</strong> ({active.totalSubmissions} runs)
                            </span>
                          )}
                        </div>
                      </div>

                      <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">{active.problemStatement}</p>

                      {/* LeetCode Examples */}
                      {active.examples && active.examples.length > 0 && (
                        <div className="space-y-2.5">
                          {active.examples.map((ex, i) => (
                            <div key={i} className="p-3 rounded border border-[#263042] bg-[#0d1117] text-xs space-y-1">
                              <div className="font-mono text-[11px] font-semibold text-cyan-300">Example {i + 1}:</div>
                              <div className="font-mono text-slate-200">
                                <span className="text-slate-500">Input: </span>{ex.input}
                              </div>
                              <div className="font-mono text-emerald-300">
                                <span className="text-slate-500">Output: </span>{ex.output}
                              </div>
                              <div className="text-slate-400">{ex.explanation}</div>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Port Specs */}
                      <div className="grid sm:grid-cols-2 gap-2.5 text-xs font-mono">
                        <div className="p-2.5 rounded bg-[#0d1117] border border-[#263042]">
                          <div className="text-[10px] text-cyan-300 mb-1">INPUTS</div>
                          <div className="text-slate-300">{active.inputSpec}</div>
                        </div>
                        <div className="p-2.5 rounded bg-[#0d1117] border border-[#263042]">
                          <div className="text-[10px] text-emerald-300 mb-1">OUTPUTS</div>
                          <div className="text-slate-300">{active.outputSpec}</div>
                        </div>
                      </div>

                      <div className="p-2.5 rounded bg-[#0d1117] border border-[#263042] text-xs">
                        <div className="text-[10px] font-mono text-amber-300 mb-1">SPECIFICATION &amp; GRADING</div>
                        <p className="text-slate-300">{active.expectedBehavior}</p>
                        <p className="text-[11px] text-slate-500 mt-1">{active.evaluationCriteria}</p>
                      </div>

                      {/* Constraints */}
                      {active.constraints && active.constraints.length > 0 && (
                        <div className="space-y-1.5">
                          <h2 className="text-xs font-semibold text-slate-200">Constraints</h2>
                          <ul className="space-y-1 text-xs text-slate-300 font-mono list-disc list-inside">
                            {active.constraints.map((c, idx) => (
                              <li key={idx}>{c}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {/* Progressive Hints */}
                      {active.hints && active.hints.length > 0 && (
                        <div className="space-y-2 pt-1">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold text-amber-300 flex items-center gap-1">
                              <Lightbulb className="w-3.5 h-3.5" /> Hints ({revealedHints}/{active.hints.length})
                            </span>
                            {revealedHints < active.hints.length && (
                              <button
                                type="button"
                                onClick={() => setRevealedHints((h) => h + 1)}
                                className="px-2.5 py-0.5 rounded border border-amber-500/40 bg-amber-500/10 text-[11px] text-amber-200 hover:bg-amber-500/20"
                              >
                                Reveal Hint {revealedHints + 1}
                              </button>
                            )}
                          </div>
                          {active.hints.slice(0, revealedHints).map((hint, idx) => (
                            <div key={idx} className="p-2.5 rounded border border-amber-500/30 bg-amber-500/5 text-xs text-amber-100">
                              <strong>Hint {idx + 1}:</strong> {hint}
                            </div>
                          ))}
                        </div>
                      )}

                      {active.relatedProblems && active.relatedProblems.length > 0 && (
                        <div className="pt-2 border-t border-[#1c2432] space-y-1.5">
                          <div className="text-[11px] font-semibold text-slate-400">Similar Problems</div>
                          <div className="flex flex-wrap gap-1.5">
                            {active.relatedProblems.map((rp) => (
                              <Link
                                key={rp.slug}
                                to={`/challenges/${rp.slug}`}
                                className="px-2 py-1 rounded border border-[#263042] bg-[#0d1117] text-[11px] text-slate-200 hover:border-cyan-500/40 hover:text-cyan-300"
                              >
                                {rp.title}
                              </Link>
                            ))}
                          </div>
                        </div>
                      )}

                      {active.relatedLessonSlug && (
                        <div className="pt-2 border-t border-[#1c2432]">
                          <Link
                            to={`/learn/${active.relatedLessonSlug}`}
                            className="inline-flex items-center gap-1.5 text-xs text-cyan-300 hover:underline"
                          >
                            <BookOpen className="w-3.5 h-3.5" /> Review matching lesson in Learning Hub →
                          </Link>
                        </div>
                      )}
                    </>
                  )}

                  {leftTab === 'editorial' && active.editorial && (
                    <div className="space-y-4 text-xs">
                      <div className="p-3.5 rounded border border-cyan-500/30 bg-cyan-500/5 space-y-2">
                        <h2 className="text-sm font-bold text-cyan-200">{active.editorial.approachTitle}</h2>
                        <p className="text-slate-200 leading-relaxed">{active.editorial.overview}</p>
                        <div className="font-mono text-[11px] text-emerald-300">
                          Hardware Complexity: {active.editorial.complexity}
                        </div>
                      </div>
                      <div className="space-y-1.5">
                        <h3 className="font-semibold text-slate-200">Step-by-Step Architecture</h3>
                        <ol className="list-decimal list-inside space-y-1.5 text-slate-300">
                          {active.editorial.steps.map((st, idx) => (
                            <li key={idx}>{st}</li>
                          ))}
                        </ol>
                      </div>
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => setShowRefPattern((v) => !v)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#263042] bg-[#0d1117] text-xs text-cyan-300 hover:border-cyan-500/40"
                          >
                            <Code2 className="w-3.5 h-3.5" />
                            {showRefPattern ? 'Hide Reference Implementation' : 'Reveal Reference Implementation'}
                            {showRefPattern ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                          </button>
                          {showRefPattern && (
                            <button
                              type="button"
                              onClick={() =>
                                updateDraftCode(active.editorial?.referenceSolution || active.editorial?.referencePattern || '')
                              }
                              className="px-2.5 py-1 rounded bg-emerald-500 text-slate-950 text-[11px] font-semibold hover:bg-emerald-400"
                            >
                              Load Implementation into Editor
                            </button>
                          )}
                        </div>
                        {showRefPattern && (
                          <pre className="p-3 rounded border border-[#263042] bg-[#0d1117] font-mono text-xs text-emerald-200 overflow-x-auto">
                            {active.editorial.referenceSolution || active.editorial.referencePattern}
                          </pre>
                        )}
                      </div>
                    </div>
                  )}

                  {leftTab === 'submissions' && (
                    <div className="space-y-2.5 text-xs">
                      {active.submissions.length === 0 ? (
                        <div className="py-8 text-center text-slate-500">
                          No graded submissions yet. Click &ldquo;Submit &amp; Evaluate&rdquo; to test against hidden grader cases.
                        </div>
                      ) : (
                        active.submissions.map((sub) => (
                          <RtlSubmissionDetailCard
                            key={sub.id}
                            submission={sub}
                            expanded={expandedSubId === sub.id}
                            onToggleExpand={() => setExpandedSubId(expandedSubId === sub.id ? null : sub.id)}
                            onRestoreCode={(c) => updateDraftCode(c)}
                            onInspectWaveform={async (subId) => {
                              try {
                                const res = await api.getChallengeSubmissionWaveform(subId);
                                setHistoryWaveform(res.waveform);
                                setBottomTab('waveform');
                              } catch (err) {
                                setError(err instanceof Error ? err.message : 'Unable to load submission waveform');
                              }
                            }}
                          />
                        ))
                      )}
                    </div>
                  )}

                  {leftTab === 'notes' && (
                    <ChallengeNotesTab
                      challengeSlug={active.slug}
                      initialNote={active.userNote || ''}
                      onSaved={(saved) => setActive((prev) => (prev ? { ...prev, userNote: saved } : prev))}
                    />
                  )}
                </div>
              </section>

              {/* Right Pane: Monaco Editor Top + Testcase/Console/Waveform/AI Drawer Bottom */}
              <section className="lg:col-span-7 flex flex-col min-h-0 overflow-hidden">
                {error && (
                  <div className="px-3 py-2 border-b border-rose-500/40 bg-rose-500/10 text-xs text-rose-200">{error}</div>
                )}

                <div className="flex-1 min-h-[240px] border-b border-[#263042]">
                  <Editor
                    height="100%"
                    path={`challenge_${active.slug}.v`}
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
                    onChange={(v) => updateDraftCode(v ?? '')}
                    options={{
                      fontSize: user?.settings.editorFontSize ?? 13,
                      fontFamily: 'JetBrains Mono, monospace',
                      minimap: { enabled: false },
                      automaticLayout: true,
                      scrollBeyondLastLine: false,
                    }}
                  />
                </div>

                {/* Bottom Interactive Execution Drawer */}
                <div className="h-[44%] min-h-[220px] flex flex-col bg-[#111827]">
                  <div className="h-9 shrink-0 px-3 border-b border-[#263042] bg-[#161b22] flex items-center justify-between gap-2 overflow-x-auto text-xs">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setBottomTab('cases')}
                        className={`px-2.5 py-1 rounded ${bottomTab === 'cases' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400'}`}
                      >
                        Test Result
                      </button>
                      <button
                        type="button"
                        onClick={() => setBottomTab('testcase')}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded ${bottomTab === 'testcase' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400'}`}
                      >
                        <FlaskConical className="w-3 h-3" /> Testcase / TB
                      </button>
                      <button
                        type="button"
                        onClick={() => setBottomTab('console')}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded ${bottomTab === 'console' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400'}`}
                      >
                        <Terminal className="w-3 h-3" /> Console
                      </button>
                      <button
                        type="button"
                        onClick={() => setBottomTab('debug')}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded ${bottomTab === 'debug' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400'}`}
                      >
                        <Sparkles className="w-3 h-3" /> AI Debug Coach
                      </button>
                      <button
                        type="button"
                        onClick={() => setBottomTab('waveform')}
                        className={`px-2.5 py-1 rounded ${bottomTab === 'waveform' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400'}`}
                      >
                        Waveform
                      </button>
                    </div>

                    {(evalResult || runResult) && (
                      <div className="font-mono text-[11px] shrink-0">
                        {evalResult ? (
                          <span className={evalResult.status === 'passed' ? 'text-emerald-300' : 'text-rose-300'}>
                            {evalResult.status === 'passed' ? 'ACCEPTED' : evalResult.status.toUpperCase()} ({evalResult.passedCases}/{evalResult.totalCases}) • {evalResult.durationMs}ms
                          </span>
                        ) : runResult ? (
                          <span className={runResult.success ? 'text-cyan-300' : 'text-rose-300'}>
                            SAMPLE {runResult.status.toUpperCase()} • {runResult.durationMs}ms
                          </span>
                        ) : null}
                      </div>
                    )}
                  </div>

                  <div className="flex-1 min-h-0 overflow-y-auto p-3">
                    {bottomTab === 'cases' && (
                      <div className="space-y-3 text-xs">
                        {evalResult ? (
                          <>
                            <div className="flex flex-wrap items-center gap-3">
                              <span
                                className={`px-2.5 py-1 rounded font-mono font-bold uppercase ${
                                  evalResult.status === 'passed'
                                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                                    : 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                                }`}
                              >
                                {evalResult.status === 'passed' ? 'Accepted' : evalResult.status}
                              </span>
                              <span className="font-mono text-slate-200">
                                Score: <strong>{evalResult.score}%</strong> ({evalResult.passedCases}/{evalResult.totalCases} test cases)
                              </span>
                              <span className="font-mono text-[11px] text-slate-500">
                                {evalResult.durationMs} ms ({evalResult.backendMode})
                              </span>
                            </div>

                            {evalResult.rtlMetrics && (
                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono">
                                <div className="p-2 rounded border border-[#263042] bg-[#0d1117]">
                                  <div className="text-[10px] text-slate-500">RUNTIME</div>
                                  <div className="text-emerald-300 font-semibold">{evalResult.rtlMetrics.latencyMs} ms</div>
                                </div>
                                <div className="p-2 rounded border border-[#263042] bg-[#0d1117]">
                                  <div className="text-[10px] text-slate-500 flex items-center gap-1"><Cpu className="w-3 h-3 text-cyan-300" /> FLIP-FLOPS</div>
                                  <div className="text-cyan-300 font-semibold">{evalResult.rtlMetrics.flipFlopSignals} reg(s)</div>
                                </div>
                                <div className="p-2 rounded border border-[#263042] bg-[#0d1117]">
                                  <div className="text-[10px] text-slate-500">COMB LOGIC</div>
                                  <div className="text-slate-200 font-semibold">{evalResult.rtlMetrics.combBlocks} block(s)</div>
                                </div>
                                <div className="p-2 rounded border border-[#263042] bg-[#0d1117]">
                                  <div className="text-[10px] text-slate-500">RTL LINES</div>
                                  <div className="text-slate-200 font-semibold">{evalResult.rtlMetrics.codeLines} lines</div>
                                </div>
                              </div>
                            )}

                            {evalResult.testCases.length === 0 ? (
                              <div className="p-3 rounded border border-rose-500/40 bg-rose-500/10 font-mono text-rose-200 whitespace-pre-wrap">
                                {evalResult.compileOutput || evalResult.simStderr || 'No test cases executed.'}
                              </div>
                            ) : (
                              <div className="space-y-2">
                                <div className="flex flex-wrap gap-1.5">
                                  {evalResult.testCases.map((tc, i) => (
                                    <button
                                      key={tc.id}
                                      type="button"
                                      onClick={() => setSelectedCaseIdx(i)}
                                      className={`px-2.5 py-1 rounded border font-mono flex items-center gap-1.5 ${
                                        selectedCaseIdx === i ? 'ring-1 ring-cyan-400 ' : ''
                                      }${
                                        tc.passed
                                          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                                          : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                                      }`}
                                    >
                                      {tc.passed ? (
                                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                                      ) : (
                                        <XCircle className="w-3.5 h-3.5 text-rose-400" />
                                      )}
                                      Case #{tc.id}: {tc.name}
                                    </button>
                                  ))}
                                </div>
                                {evalResult.testCases[selectedCaseIdx] && (
                                  <div className="p-2.5 rounded border border-[#263042] bg-[#0d1117] font-mono text-[11px] space-y-1">
                                    <div className={evalResult.testCases[selectedCaseIdx].passed ? 'text-emerald-300 font-semibold' : 'text-rose-300 font-semibold'}>
                                      Case #{evalResult.testCases[selectedCaseIdx].id} ({evalResult.testCases[selectedCaseIdx].name}):{' '}
                                      {evalResult.testCases[selectedCaseIdx].passed ? 'PASSED' : 'FAILED'}
                                    </div>
                                    {!evalResult.testCases[selectedCaseIdx].passed && (evalResult.simOutput || evalResult.compileOutput || evalResult.simStderr) && (
                                      <pre className="text-slate-300 whitespace-pre-wrap max-h-24 overflow-y-auto pt-1 border-t border-[#1c2432]">
                                        {[evalResult.simOutput, evalResult.simStderr, evalResult.compileOutput].filter(Boolean).join('\n')}
                                      </pre>
                                    )}
                                  </div>
                                )}
                              </div>
                            )}
                          </>
                        ) : runResult ? (
                          <div className="space-y-2">
                            <div className="font-mono text-cyan-300">
                              Sample Run ({runResult.usingCustomTestbench ? 'Custom Testbench' : 'Built-in Sample'}):{' '}
                              {runResult.success ? 'COMPLETED' : runResult.status.toUpperCase()}
                            </div>
                            {runResult.caseResults && runResult.caseResults.length > 0 && (
                              <div className="grid sm:grid-cols-2 gap-2">
                                {runResult.caseResults.map((cr) => (
                                  <div
                                    key={cr.id}
                                    className={`p-2.5 rounded border font-mono text-[11px] space-y-1 ${
                                      cr.status === 'fail'
                                        ? 'border-rose-500/40 bg-rose-500/10'
                                        : 'border-emerald-500/40 bg-emerald-500/10'
                                    }`}
                                  >
                                    <div className={cr.status === 'fail' ? 'text-rose-300 font-semibold' : 'text-emerald-300 font-semibold'}>
                                      Case #{cr.id}: {cr.status.toUpperCase()}
                                    </div>
                                    <div className="text-slate-300">Input: {cr.input}</div>
                                    <div className="text-cyan-200">Actual: {cr.actual}</div>
                                    {cr.expected && <div className="text-slate-400">Expected: {cr.expected}</div>}
                                  </div>
                                ))}
                              </div>
                            )}
                            <pre className="p-3 rounded bg-[#0d1117] border border-[#263042] font-mono text-xs text-slate-200 whitespace-pre-wrap">
                              {[runResult.compileOutput, runResult.simOutput, runResult.simStderr].filter(Boolean).join('\n') || 'Completed with no stdout.'}
                            </pre>
                          </div>
                        ) : (
                          <div className="py-6 text-center text-slate-500">
                            Click <strong className="text-cyan-300">Run Sample</strong> to verify custom inputs/waveforms or{' '}
                            <strong className="text-emerald-300">Submit &amp; Evaluate</strong> to run the full hidden testbench.
                          </div>
                        )}
                      </div>
                    )}

                    {bottomTab === 'testcase' && (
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
                            {
                              id: nextId,
                              label: `Case ${nextId}`,
                              inputs: { ...template.inputs },
                              expected: { ...template.expected },
                            },
                          ]);
                          setActiveSampleCaseIdx(sampleCases.length);
                          setUseRawTb(false);
                        }}
                        onRemoveCase={(idx) => {
                          setSampleCases((prev) => prev.filter((_, i) => i !== idx));
                          setActiveSampleCaseIdx(0);
                        }}
                        onChangeRawTb={setCustomTb}
                        onResetRawTb={() => setCustomTb(active.sampleTestbench || '')}
                      />
                    )}

                    {bottomTab === 'console' && (
                      <pre className="p-3 rounded bg-[#0d1117] border border-[#263042] font-mono text-xs text-slate-200 whitespace-pre-wrap">
                        {[activeCompileOut, activeSimOut, activeSimErr].filter(Boolean).join('\n') || 'No console output yet.'}
                      </pre>
                    )}

                    {bottomTab === 'debug' && (
                      <DebugAssistantPanel
                        diagnostics={activeDiagnostics}
                        activeFilePath="submission.v"
                        activeFileContent={code}
                        compileStderr={activeCompileOut}
                        simStderr={activeSimErr}
                        simStdout={activeSimOut}
                        waveformSummary={
                          activeWaveform
                            ? {
                                timescale: activeWaveform.timescale,
                                endTime: activeWaveform.endTime,
                                signals: activeWaveform.signals.map((s) => ({
                                  name: s.name,
                                  fullName: s.fullName,
                                  width: s.width,
                                  transitionCount: s.transitions.length,
                                  lastValue: s.transitions[s.transitions.length - 1]?.value ?? '',
                                })),
                              }
                            : undefined
                        }
                        challengeContext={{
                          title: active.title,
                          problemStatement: active.problemStatement,
                          inputSpec: active.inputSpec,
                          outputSpec: active.outputSpec,
                          failedCases: evalResult ? evalResult.testCases.filter((t) => !t.passed).map((t) => t.name) : [],
                        }}
                        onApplyScopedEdit={(targetPath, newContent) => {
                          if (targetPath !== 'submission.v') return false;
                          updateDraftCode(newContent);
                          return true;
                        }}
                      />
                    )}

                    {bottomTab === 'waveform' && <WaveformViewer waveform={activeWaveform} heightClass="h-full" />}
                  </div>
                </div>
              </section>
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
};

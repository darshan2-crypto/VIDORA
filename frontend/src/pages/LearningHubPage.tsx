import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  Award,
  BookOpen,
  Briefcase,
  CheckCircle2,
  Clock,
  Code2,
  Copy,
  Layers,
  Play,
  Search,
  Sparkles,
  StickyNote,
  Target,
  Trophy,
} from 'lucide-react';
import { AppShell } from '@/layouts/AppShell';
import { LessonAiTutor, type LabTutorContext } from '@/components/learning/LessonAiTutor';
import { LessonLeetCodeLab } from '@/components/learning/LessonLeetCodeLab';
import { StudyNotesPanel } from '@/components/learning/StudyNotesPanel';
import { api } from '@/services/api';
import { useAuthStore } from '@/stores/useAuthStore';
import type { LessonDetail, LessonSummary } from '@/types';
import { createNoteEntry, parseNotesPayload, serializeNotesPayload } from '@/utils/notesStorage';

const LessonDiagram: React.FC<{ diagramType: string }> = ({ diagramType }) => {
  if (diagramType === 'dff_timing' || diagramType === 'register_en' || diagramType === 'comb_vs_seq') {
    return (
      <div className="p-4 rounded border border-[#263042] bg-[#0b0f16] flex flex-col items-center">
        <svg viewBox="0 0 520 130" className="w-full max-w-lg h-32">
          <rect x="25" y="25" width="110" height="75" rx="6" fill="#111827" stroke="#38bdf8" strokeWidth="1.5" />
          <text x="80" y="57" textAnchor="middle" fill="#e2e8f0" fontSize="11" fontFamily="JetBrains Mono">Combinational</text>
          <text x="80" y="75" textAnchor="middle" fill="#94a3b8" fontSize="9" fontFamily="JetBrains Mono">Next-State / Logic</text>
          <line x1="135" y1="55" x2="210" y2="55" stroke="#22d3ee" strokeWidth="1.5" />
          <polygon points="210,50 220,55 210,60" fill="#22d3ee" />
          <rect x="220" y="20" width="115" height="90" rx="6" fill="#161b22" stroke="#10b981" strokeWidth="1.8" />
          <text x="278" y="45" textAnchor="middle" fill="#34d399" fontSize="11" fontFamily="JetBrains Mono">Flip-Flop / Reg</text>
          <text x="234" y="60" fill="#cbd5e1" fontSize="10" fontFamily="JetBrains Mono">D</text>
          <text x="315" y="60" fill="#cbd5e1" fontSize="10" fontFamily="JetBrains Mono">Q</text>
          <polyline points="220,82 232,89 220,96" fill="none" stroke="#f59e0b" strokeWidth="1.6" />
          <text x="240" y="92" fill="#f59e0b" fontSize="9" fontFamily="JetBrains Mono">posedge clk</text>
          <line x1="335" y1="55" x2="405" y2="55" stroke="#34d399" strokeWidth="1.5" />
          <polygon points="405,50 415,55 405,60" fill="#34d399" />
          <rect x="415" y="30" width="85" height="55" rx="6" fill="#111827" stroke="#f59e0b" strokeWidth="1.5" />
          <text x="457" y="62" textAnchor="middle" fill="#fcd34d" fontSize="11" fontFamily="JetBrains Mono">Q Out</text>
        </svg>
      </div>
    );
  }
  if (diagramType === 'fifo_ring' || diagramType === 'dual_port_ram') {
    return (
      <div className="p-4 rounded border border-[#263042] bg-[#0b0f16] flex flex-col items-center">
        <svg viewBox="0 0 520 130" className="w-full max-w-lg h-32">
          <rect x="20" y="30" width="110" height="68" rx="6" fill="#111827" stroke="#22d3ee" strokeWidth="1.5" />
          <text x="75" y="57" textAnchor="middle" fill="#e2e8f0" fontSize="10" fontFamily="JetBrains Mono">Write Port</text>
          <text x="75" y="75" textAnchor="middle" fill="#38bdf8" fontSize="9" fontFamily="JetBrains Mono">wr_en, din, wr_ptr</text>
          <line x1="130" y1="64" x2="180" y2="64" stroke="#22d3ee" strokeWidth="1.5" />
          <rect x="180" y="18" width="160" height="92" rx="6" fill="#161b22" stroke="#10b981" strokeWidth="1.5" />
          <text x="260" y="42" textAnchor="middle" fill="#34d399" fontSize="11" fontFamily="JetBrains Mono">Memory Array</text>
          <line x1="195" y1="54" x2="325" y2="54" stroke="#263042" />
          <line x1="195" y1="72" x2="325" y2="72" stroke="#263042" />
          <line x1="195" y1="90" x2="325" y2="90" stroke="#263042" />
          <text x="260" y="104" textAnchor="middle" fill="#fbbf24" fontSize="9" fontFamily="JetBrains Mono">full / empty flags</text>
          <line x1="340" y1="64" x2="390" y2="64" stroke="#34d399" strokeWidth="1.5" />
          <rect x="390" y="30" width="110" height="68" rx="6" fill="#111827" stroke="#f59e0b" strokeWidth="1.5" />
          <text x="445" y="57" textAnchor="middle" fill="#fcd34d" fontSize="10" fontFamily="JetBrains Mono">Read Port</text>
          <text x="445" y="75" textAnchor="middle" fill="#94a3b8" fontSize="9" fontFamily="JetBrains Mono">rd_en, dout, rd_ptr</text>
        </svg>
      </div>
    );
  }
  if (diagramType === 'fsm_moore_mealy') {
    return (
      <div className="p-4 rounded border border-[#263042] bg-[#0b0f16] flex flex-col items-center">
        <svg viewBox="0 0 520 130" className="w-full max-w-lg h-32">
          <rect x="25" y="32" width="115" height="62" rx="6" fill="#111827" stroke="#38bdf8" strokeWidth="1.5" />
          <text x="82" y="58" textAnchor="middle" fill="#e2e8f0" fontSize="10" fontFamily="JetBrains Mono">Next-State</text>
          <text x="82" y="74" textAnchor="middle" fill="#94a3b8" fontSize="9" fontFamily="JetBrains Mono">always @(*)</text>
          <line x1="140" y1="63" x2="195" y2="63" stroke="#22d3ee" strokeWidth="1.5" />
          <rect x="195" y="32" width="120" height="62" rx="6" fill="#161b22" stroke="#10b981" strokeWidth="1.5" />
          <text x="255" y="58" textAnchor="middle" fill="#34d399" fontSize="10" fontFamily="JetBrains Mono">State Reg</text>
          <text x="255" y="74" textAnchor="middle" fill="#f59e0b" fontSize="9" fontFamily="JetBrains Mono">always @(posedge)</text>
          <line x1="315" y1="63" x2="375" y2="63" stroke="#34d399" strokeWidth="1.5" />
          <rect x="375" y="32" width="120" height="62" rx="6" fill="#111827" stroke="#a855f7" strokeWidth="1.5" />
          <text x="435" y="58" textAnchor="middle" fill="#e9d5ff" fontSize="10" fontFamily="JetBrains Mono">Output Logic</text>
          <text x="435" y="74" textAnchor="middle" fill="#94a3b8" fontSize="9" fontFamily="JetBrains Mono">Moore / Mealy</text>
          <path d="M 335 63 L 335 112 L 82 112 L 82 94" fill="none" stroke="#64748b" strokeWidth="1.2" strokeDasharray="3 2" />
        </svg>
      </div>
    );
  }
  if (diagramType === 'shift_chain' || diagramType === 'counter_loop') {
    return (
      <div className="p-4 rounded border border-[#263042] bg-[#0b0f16] flex flex-col items-center">
        <svg viewBox="0 0 520 120" className="w-full max-w-lg h-28">
          {[0, 1, 2, 3].map((i) => (
            <g key={i}>
              <rect x={60 + i * 105} y="30" width="75" height="58" rx="5" fill="#161b22" stroke="#22d3ee" strokeWidth="1.5" />
              <text x={97 + i * 105} y="56" textAnchor="middle" fill="#e2e8f0" fontSize="11" fontFamily="JetBrains Mono">FF[{3 - i}]</text>
              <text x={97 + i * 105} y="73" textAnchor="middle" fill="#34d399" fontSize="9" fontFamily="JetBrains Mono">q[{3 - i}]</text>
              {i < 3 && <line x1={135 + i * 105} y1="59" x2={165 + i * 105} y2="59" stroke="#f59e0b" strokeWidth="1.5" />}
            </g>
          ))}
        </svg>
      </div>
    );
  }
  if (diagramType === 'hdl_flow' || diagramType === 'testbench_loop') {
    return (
      <div className="p-4 rounded border border-[#263042] bg-[#0b0f16] flex flex-col items-center">
        <svg viewBox="0 0 520 120" className="w-full max-w-lg h-28">
          <rect x="20" y="28" width="110" height="62" rx="6" fill="#111827" stroke="#38bdf8" strokeWidth="1.5" />
          <text x="75" y="55" textAnchor="middle" fill="#e2e8f0" fontSize="10" fontFamily="JetBrains Mono">
            {diagramType === 'testbench_loop' ? 'Testbench' : 'Verilog RTL'}
          </text>
          <text x="75" y="72" textAnchor="middle" fill="#94a3b8" fontSize="9" fontFamily="JetBrains Mono">
            {diagramType === 'testbench_loop' ? 'initial Stimulus' : 'iverilog -g2005'}
          </text>
          <line x1="130" y1="59" x2="195" y2="59" stroke="#22d3ee" strokeWidth="1.5" />
          <polygon points="195,54 205,59 195,64" fill="#22d3ee" />
          <rect x="205" y="24" width="120" height="70" rx="6" fill="#161b22" stroke="#10b981" strokeWidth="1.5" />
          <text x="265" y="54" textAnchor="middle" fill="#34d399" fontSize="10" fontFamily="JetBrains Mono">
            {diagramType === 'testbench_loop' ? 'DUT Instance' : 'VVP Simulator'}
          </text>
          <text x="265" y="72" textAnchor="middle" fill="#f59e0b" fontSize="9" fontFamily="JetBrains Mono">
            {diagramType === 'testbench_loop' ? 'Response Check' : 'Event Scheduler'}
          </text>
          <line x1="325" y1="59" x2="390" y2="59" stroke="#34d399" strokeWidth="1.5" />
          <polygon points="390,54 400,59 390,64" fill="#34d399" />
          <rect x="400" y="28" width="100" height="62" rx="6" fill="#111827" stroke="#f59e0b" strokeWidth="1.5" />
          <text x="450" y="55" textAnchor="middle" fill="#fcd34d" fontSize="10" fontFamily="JetBrains Mono">Waveforms</text>
          <text x="450" y="72" textAnchor="middle" fill="#94a3b8" fontSize="9" fontFamily="JetBrains Mono">VCD + $display</text>
        </svg>
      </div>
    );
  }
  if (diagramType === 'module_ports' || diagramType === 'wire_vs_reg' || diagramType === 'sv_vs_v2005') {
    return (
      <div className="p-4 rounded border border-[#263042] bg-[#0b0f16] flex flex-col items-center">
        <svg viewBox="0 0 520 120" className="w-full max-w-lg h-28">
          <rect x="20" y="24" width="120" height="72" rx="6" fill="#111827" stroke="#38bdf8" strokeWidth="1.5" />
          <text x="80" y="52" textAnchor="middle" fill="#e2e8f0" fontSize="10" fontFamily="JetBrains Mono">
            {diagramType === 'wire_vs_reg' ? 'assign Net' : diagramType === 'sv_vs_v2005' ? 'always_comb / logic' : 'input ports'}
          </text>
          <text x="80" y="72" textAnchor="middle" fill="#38bdf8" fontSize="9" fontFamily="JetBrains Mono">
            {diagramType === 'wire_vs_reg' ? 'wire (continuous)' : diagramType === 'sv_vs_v2005' ? 'IEEE 1800-2012' : 'wire / bus [N-1:0]'}
          </text>
          <line x1="140" y1="60" x2="200" y2="60" stroke="#22d3ee" strokeWidth="1.5" />
          <rect x="200" y="20" width="130" height="80" rx="6" fill="#161b22" stroke="#10b981" strokeWidth="1.5" />
          <text x="265" y="52" textAnchor="middle" fill="#34d399" fontSize="10" fontFamily="JetBrains Mono">Module Boundary</text>
          <text x="265" y="72" textAnchor="middle" fill="#94a3b8" fontSize="9" fontFamily="JetBrains Mono">
            {diagramType === 'wire_vs_reg' ? 'always -> reg LHS' : diagramType === 'sv_vs_v2005' ? 'Single-Driver Safe' : 'Named .port(sig)'}
          </text>
          <line x1="330" y1="60" x2="390" y2="60" stroke="#34d399" strokeWidth="1.5" />
          <rect x="390" y="24" width="110" height="72" rx="6" fill="#111827" stroke="#f59e0b" strokeWidth="1.5" />
          <text x="445" y="52" textAnchor="middle" fill="#fcd34d" fontSize="10" fontFamily="JetBrains Mono">output ports</text>
          <text x="445" y="72" textAnchor="middle" fill="#94a3b8" fontSize="9" fontFamily="JetBrains Mono">wire or reg</text>
        </svg>
      </div>
    );
  }
  if (diagramType === 'operators_map' || diagramType === 'mux_comb' || diagramType === 'scoreboard_flow') {
    return (
      <div className="p-4 rounded border border-[#263042] bg-[#0b0f16] flex flex-col items-center">
        <svg viewBox="0 0 520 120" className="w-full max-w-lg h-28">
          <rect x="20" y="24" width="120" height="72" rx="6" fill="#111827" stroke="#22d3ee" strokeWidth="1.5" />
          <text x="80" y="54" textAnchor="middle" fill="#e2e8f0" fontSize="10" fontFamily="JetBrains Mono">
            {diagramType === 'scoreboard_flow' ? 'Stimulus Drive' : diagramType === 'mux_comb' ? 'Data & Select' : 'Bitwise / Concat'}
          </text>
          <text x="80" y="72" textAnchor="middle" fill="#94a3b8" fontSize="9" fontFamily="JetBrains Mono">
            {diagramType === 'scoreboard_flow' ? 'dut inputs' : diagramType === 'mux_comb' ? 'd0..d3, sel' : '& | ^ {a, b}'}
          </text>
          <line x1="140" y1="60" x2="205" y2="60" stroke="#22d3ee" strokeWidth="1.5" />
          <rect x="205" y="24" width="120" height="72" rx="6" fill="#161b22" stroke="#a855f7" strokeWidth="1.5" />
          <text x="265" y="54" textAnchor="middle" fill="#e9d5ff" fontSize="10" fontFamily="JetBrains Mono">
            {diagramType === 'scoreboard_flow' ? 'Golden Ref Model' : diagramType === 'mux_comb' ? 'always @(*)' : 'Reduction & Shift'}
          </text>
          <text x="265" y="72" textAnchor="middle" fill="#94a3b8" fontSize="9" fontFamily="JetBrains Mono">
            {diagramType === 'scoreboard_flow' ? '=== Exact Compare' : diagramType === 'mux_comb' ? 'Default Prevents Latch' : '&bus ^bus >>>'}
          </text>
          <line x1="325" y1="60" x2="390" y2="60" stroke="#34d399" strokeWidth="1.5" />
          <rect x="390" y="24" width="110" height="72" rx="6" fill="#111827" stroke="#10b981" strokeWidth="1.5" />
          <text x="445" y="54" textAnchor="middle" fill="#34d399" fontSize="10" fontFamily="JetBrains Mono">
            {diagramType === 'scoreboard_flow' ? 'PASS / errors==0' : 'Comb Output'}
          </text>
          <text x="445" y="72" textAnchor="middle" fill="#94a3b8" fontSize="9" fontFamily="JetBrains Mono">Zero-Latch Logic</text>
        </svg>
      </div>
    );
  }
  return (
    <div className="p-4 rounded border border-[#263042] bg-[#0b0f16] flex flex-col items-center">
      <svg viewBox="0 0 520 120" className="w-full max-w-lg h-28">
        <rect x="20" y="30" width="115" height="60" rx="6" fill="#111827" stroke="#38bdf8" strokeWidth="1.5" />
        <text x="77" y="57" textAnchor="middle" fill="#e2e8f0" fontSize="11" fontFamily="JetBrains Mono">Inputs / DUT</text>
        <text x="77" y="74" textAnchor="middle" fill="#94a3b8" fontSize="9" fontFamily="JetBrains Mono">stimulus vectors</text>
        <line x1="135" y1="60" x2="195" y2="60" stroke="#22d3ee" strokeWidth="1.5" />
        <polygon points="195,55 205,60 195,65" fill="#22d3ee" />
        <rect x="205" y="20" width="140" height="80" rx="6" fill="#161b22" stroke="#10b981" strokeWidth="1.5" />
        <text x="275" y="52" textAnchor="middle" fill="#34d399" fontSize="11" fontFamily="JetBrains Mono">RTL Module</text>
        <text x="275" y="72" textAnchor="middle" fill="#94a3b8" fontSize="9" fontFamily="JetBrains Mono">{diagramType}</text>
        <line x1="345" y1="60" x2="395" y2="60" stroke="#34d399" strokeWidth="1.5" />
        <polygon points="395,55 405,60 395,65" fill="#34d399" />
        <rect x="405" y="30" width="95" height="60" rx="6" fill="#111827" stroke="#f59e0b" strokeWidth="1.5" />
        <text x="452" y="57" textAnchor="middle" fill="#fcd34d" fontSize="11" fontFamily="JetBrains Mono">Outputs</text>
        <text x="452" y="74" textAnchor="middle" fill="#94a3b8" fontSize="9" fontFamily="JetBrains Mono">VCD / Check</text>
      </svg>
    </div>
  );
};

export const LearningHubPage: React.FC = () => {
  const { lessonId } = useParams<{ lessonId?: string }>();
  const navigate = useNavigate();
  const { user } = useAuthStore();

  const [lessons, setLessons] = useState<LessonSummary[]>([]);
  const [activeLesson, setActiveLesson] = useState<LessonDetail | null>(null);
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [selectedOpt, setSelectedOpt] = useState<number | null>(null);
  const [quizFeedback, setQuizFeedback] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [notesSaving, setNotesSaving] = useState(false);
  const [notesBanner, setNotesBanner] = useState<string | null>(null);
  const [launching, setLaunching] = useState(false);
  const [lessonTab, setLessonTab] = useState<'learn' | 'lab' | 'quiz' | 'notes'>('learn');
  const [labContext, setLabContext] = useState<LabTutorContext | null>(null);
  const [externalLabCode, setExternalLabCode] = useState<string | null>(null);
  const [tutorTrigger, setTutorTrigger] = useState<{ id: number; text: string } | null>(null);
  const [trainingVersion, setTrainingVersion] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadLessons = async (preserveInputs = false) => {
    setErrorMsg(null);
    try {
      const res = await api.listLessons();
      setLessons(res.lessons);
      const targetSlug = lessonId || res.lessons[0]?.slug;
      if (targetSlug) {
        const detail = await api.getLesson(targetSlug);
        setActiveLesson(detail);
        if (!preserveInputs) {
          setNotes(detail.progress.notes || '');
          setNotesBanner(null);
          setSelectedOpt(null);
          setQuizFeedback(null);
          setLabContext(null);
          setExternalLabCode(null);
          if (!detail.content.related_challenge_slug && lessonTab === 'lab') {
            setLessonTab('learn');
          }
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load learning module.');
    }
  };

  useEffect(() => {
    loadLessons(false);
  }, [lessonId, user?.id]);

  const handleCheckExercise = async () => {
    if (!activeLesson || selectedOpt === null) return;
    const correct = selectedOpt === activeLesson.content.exercise.correct_index;
    const score = correct ? 100 : 50;
    setQuizFeedback(
      correct
        ? `Correct! ${activeLesson.content.exercise.explanation}`
        : `Not quite. ${activeLesson.content.exercise.explanation}`,
    );
    try {
      await api.updateLessonProgress(activeLesson.id, {
        status: correct ? 'completed' : 'in_progress',
        quiz_score: score,
      });
      await loadLessons(true);
    } catch {
      // ignore if unauthenticated
    }
  };

  const handleMarkComplete = async () => {
    if (!activeLesson) return;
    setErrorMsg(null);
    try {
      await api.updateLessonProgress(activeLesson.id, {
        status: 'completed',
        quiz_score: activeLesson.progress.quizScore ?? 100,
      });
      await loadLessons(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update lesson progress.');
    }
  };

  const handleLabAccepted = async () => {
    if (!activeLesson) return;
    try {
      await api.updateLessonProgress(activeLesson.id, {
        status: 'completed',
        quiz_score: activeLesson.progress.quizScore ?? undefined,
      });
      await loadLessons(true);
    } catch {
      // ignore if unauthenticated
    }
  };

  const handlePersistNotes = async (serialized: string) => {
    if (!activeLesson) return;
    setErrorMsg(null);
    const nextStatus: 'in_progress' | 'completed' =
      activeLesson.progress.status === 'completed' ? 'completed' : 'in_progress';
    setNotesSaving(true);
    try {
      await api.updateLessonProgress(activeLesson.id, {
        status: nextStatus,
        notes: serialized,
      });
      setNotes(serialized);
      setActiveLesson((prev) =>
        prev
          ? {
              ...prev,
              progress: { ...prev.progress, status: nextStatus, notes: serialized },
            }
          : prev,
      );
      setLessons((prev) =>
        prev.map((l) => (l.id === activeLesson.id ? { ...l, status: nextStatus } : l)),
      );
      setNotesBanner('Study notes saved to your learning profile.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save study notes.');
    } finally {
      setNotesSaving(false);
    }
  };

  const handleAddNoteFromTutor = async (item: { title: string; body: string; code?: string }) => {
    const current = parseNotesPayload(notes);
    const created = createNoteEntry({
      title: item.title,
      tag: 'AI Reply',
      body: item.body,
      code: item.code,
    });
    const serialized = serializeNotesPayload({
      scratchpad: current.scratchpad,
      items: [created, ...current.items],
    });
    await handlePersistNotes(serialized);
  };

  const handleOpenInPlayground = async () => {
    if (!activeLesson) return;
    setLaunching(true);
    setErrorMsg(null);
    try {
      const proj = await api.createProject({
        name: `Lesson ${activeLesson.orderIndex}: ${activeLesson.title}`,
        project_type: 'learning',
        template: activeLesson.content.playground_template || 'basic_module',
      });
      navigate(`/playground/${proj.id}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create playground project.');
    } finally {
      setLaunching(false);
    }
  };

  const categories = ['all', ...Array.from(new Set(lessons.map((l) => l.category)))];
  const filteredLessons = lessons.filter((l) => {
    if (catFilter !== 'all' && l.category !== catFilter) return false;
    if (search && !l.title.toLowerCase().includes(search.toLowerCase()) && !l.summary.toLowerCase().includes(search.toLowerCase())) {
      return false;
    }
    return true;
  });

  const completedCount = lessons.filter((l) => l.progress.status === 'completed').length;
  const pct = lessons.length > 0 ? Math.round((completedCount / lessons.length) * 100) : 0;

  return (
    <AppShell>
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-5 grid lg:grid-cols-12 gap-5 items-start">
        {/* Left: Curriculum Navigation */}
        <aside className={`${lessonTab === 'lab' ? 'lg:col-span-2' : 'lg:col-span-3'} rounded-lg border border-[#263042] bg-[#111827] overflow-hidden lg:sticky lg:top-16 transition-all`}>
          <div className="p-3.5 border-b border-[#263042] space-y-2.5">
            <div className="flex items-center justify-between">
              <h1 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-cyan-300" /> Verilog Learning Path
              </h1>
              <span className="text-[11px] font-mono text-cyan-300">
                {completedCount}/{lessons.length}
              </span>
            </div>
            <div className="h-1.5 rounded bg-[#0d1117] overflow-hidden">
              <div className="h-full bg-emerald-400 transition-all" style={{ width: `${pct}%` }} />
            </div>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter modules..."
                className="w-full pl-7 pr-2 py-1 rounded bg-[#0d1117] border border-[#263042] text-xs text-slate-200 focus:outline-none focus:border-cyan-500"
              />
            </div>
            <select
              aria-label="Filter lessons by category"
              value={catFilter}
              onChange={(e) => setCatFilter(e.target.value)}
              className="w-full px-2 py-1 rounded bg-[#0d1117] border border-[#263042] text-[11px] text-slate-300"
            >
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat === 'all' ? 'All Categories' : cat}
                </option>
              ))}
            </select>
          </div>

          <div className="max-h-[65vh] overflow-y-auto divide-y divide-[#1c2432]">
            {filteredLessons.map((l) => {
              const active = activeLesson?.id === l.id;
              const done = l.progress.status === 'completed';
              return (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => navigate(`/learn/${l.slug}`)}
                  className={`w-full text-left px-3.5 py-2.5 flex items-start justify-between gap-2 transition-colors ${
                    active ? 'bg-cyan-500/15 border-l-2 border-cyan-400' : 'hover:bg-[#161b22]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-200 truncate">
                      {l.orderIndex}. {l.title}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono">
                      {l.category} • {l.difficulty} • {l.estimatedMinutes}m
                    </div>
                  </div>
                  {done && <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />}
                </button>
              );
            })}
          </div>
        </aside>

        {/* Center: Detailed Lesson Content */}
        <section className={lessonTab === 'lab' ? 'lg:col-span-6 space-y-5' : 'lg:col-span-5 space-y-5'}>
          {!activeLesson ? (
            <div className="p-8 rounded-lg border border-[#263042] bg-[#111827] text-xs text-slate-400">
              Loading curriculum module...
            </div>
          ) : (
            <div className="rounded-lg border border-[#263042] bg-[#111827] p-5 space-y-5">
              {/* Lesson Header */}
              <div className="space-y-3 border-b border-[#263042] pb-4">
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-cyan-300">
                  <span>MODULE {activeLesson.orderIndex}</span>
                  <span>•</span>
                  <span className="uppercase">{activeLesson.category}</span>
                  <span>•</span>
                  <span className="uppercase">{activeLesson.difficulty}</span>
                  <span>•</span>
                  <span className="inline-flex items-center gap-1 text-slate-400">
                    <Clock className="w-3 h-3" /> {activeLesson.estimatedMinutes} min
                  </span>
                </div>
                <h2 className="text-xl font-bold text-slate-100">{activeLesson.title}</h2>
                <p className="text-xs text-slate-300 leading-relaxed">{activeLesson.summary}</p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={launching}
                    onClick={handleOpenInPlayground}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400"
                  >
                    <Play className="w-3.5 h-3.5" /> Open in Playground
                  </button>
                  {activeLesson.content.related_challenge_slug && (
                    <Link
                      to={`/challenges/${activeLesson.content.related_challenge_slug}`}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-amber-500/40 bg-amber-500/10 text-amber-200 text-xs font-semibold hover:bg-amber-500/20"
                    >
                      <Trophy className="w-3.5 h-3.5" /> Solve Challenge
                    </Link>
                  )}
                  <button
                    type="button"
                    onClick={handleMarkComplete}
                    className={`inline-flex items-center gap-1 px-3 py-1.5 rounded border text-xs font-medium ${
                      activeLesson.progress.status === 'completed'
                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                        : 'border-[#263042] text-slate-200 hover:border-emerald-500/40'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {activeLesson.progress.status === 'completed' ? 'Completed' : 'Mark Complete'}
                  </button>
                </div>
              </div>

              {/* Top Lesson Mode Switcher: Concepts vs Integrated LeetCode Lab vs Quiz */}
              <div className="flex flex-wrap items-center gap-1.5 border-b border-[#263042] pb-3">
                <button
                  type="button"
                  onClick={() => setLessonTab('learn')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold ${
                    lessonTab === 'learn'
                      ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                      : 'bg-[#0d1117] text-slate-400 border border-[#263042] hover:text-slate-200'
                  }`}
                >
                  <BookOpen className="w-3.5 h-3.5" /> Learn &amp; Deep Dive
                </button>
                {activeLesson.content.related_challenge_slug && (
                  <button
                    type="button"
                    onClick={() => setLessonTab('lab')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold ${
                      lessonTab === 'lab'
                        ? 'bg-amber-500/20 text-amber-200 border border-amber-500/40'
                        : 'bg-[#0d1117] text-slate-400 border border-[#263042] hover:text-amber-200'
                    }`}
                  >
                    <Trophy className="w-3.5 h-3.5" /> LeetCode RTL Lab
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setLessonTab('quiz')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold ${
                    lessonTab === 'quiz'
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                      : 'bg-[#0d1117] text-slate-400 border border-[#263042] hover:text-slate-200'
                  }`}
                >
                  <Target className="w-3.5 h-3.5" /> Practice Check
                </button>
                <button
                  type="button"
                  onClick={() => setLessonTab('notes')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold ${
                    lessonTab === 'notes'
                      ? 'bg-cyan-500/20 text-amber-200 border border-amber-500/40'
                      : 'bg-[#0d1117] text-slate-400 border border-[#263042] hover:text-amber-200'
                  }`}
                >
                  <StickyNote className="w-3.5 h-3.5" /> Study Notes (
                  {parseNotesPayload(notes).items.length})
                </button>
              </div>

              {lessonTab === 'learn' && (
                <>
              {/* Quick Embedded LeetCode Lab Banner right at top of Lesson */}
              {activeLesson.content.related_challenge_slug && (
                <div className="p-3 rounded border border-amber-500/30 bg-amber-500/5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 text-amber-200">
                    <Trophy className="w-4 h-4 text-amber-400 shrink-0" />
                    <span>Ready to code? Practice this concept in the integrated LeetCode RTL Lab &amp; Grader.</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setLessonTab('lab')}
                    className="px-3 py-1 rounded bg-amber-500 text-slate-950 font-semibold hover:bg-amber-400"
                  >
                    Open Hands-On LeetCode RTL Lab
                  </button>
                </div>
              )}

              {/* Learning Objectives */}
              {activeLesson.content.learning_objectives && activeLesson.content.learning_objectives.length > 0 && (
                <div className="p-3.5 rounded border border-emerald-500/30 bg-emerald-500/5 space-y-1.5">
                  <h3 className="text-xs font-mono uppercase text-emerald-300 flex items-center gap-1.5">
                    <Target className="w-3.5 h-3.5" /> Learning Objectives
                  </h3>
                  <ul className="space-y-1 text-xs text-slate-200">
                    {activeLesson.content.learning_objectives.map((obj, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <Award className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                        <span>{obj}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Topic Explanation */}
              <div className="space-y-2.5">
                <h3 className="text-sm font-semibold text-slate-100">Core Concepts</h3>
                {activeLesson.content.explanation.map((para, i) => (
                  <p key={i} className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                    {para}
                  </p>
                ))}
              </div>

              {/* Engineering Deep Dives */}
              {activeLesson.content.deep_dive_sections && activeLesson.content.deep_dive_sections.length > 0 && (
                <div className="space-y-3">
                  <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-1.5">
                    <Layers className="w-4 h-4 text-cyan-300" /> Engineering Deep Dive
                  </h3>
                  {activeLesson.content.deep_dive_sections.map((sec, i) => (
                    <div key={i} className="p-3.5 rounded border border-[#263042] bg-[#0d1117] space-y-2">
                      <h4 className="text-xs font-bold text-cyan-200">{sec.title}</h4>
                      <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-line">{sec.body}</p>
                      {sec.key_takeaway && (
                        <div className="px-2.5 py-1.5 rounded bg-cyan-500/10 border border-cyan-500/30 text-[11px] text-cyan-200 font-medium">
                          <Sparkles className="w-3 h-3 inline mr-1" />
                          Key Takeaway: {sec.key_takeaway}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Architecture Diagram */}
              <div>
                <h3 className="text-sm font-semibold text-slate-100 mb-2">Conceptual Signal Flow</h3>
                <LessonDiagram diagramType={activeLesson.content.diagram_type} />
              </div>

              {/* Syntax Notes */}
              <div className="p-4 rounded border border-[#263042] bg-[#0d1117] space-y-2">
                <h3 className="text-xs font-mono uppercase text-cyan-300">Syntax &amp; Engineering Rules</h3>
                <ul className="space-y-1 text-xs text-slate-300 font-mono">
                  {activeLesson.content.syntax_notes.map((n, i) => (
                    <li key={i}>• {n}</li>
                  ))}
                </ul>
              </div>

              {/* Verified Code Example */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-1.5">
                    <Code2 className="w-4 h-4 text-cyan-300" /> Verified HDL Example
                  </h3>
                  <button
                    type="button"
                    onClick={() => navigator.clipboard?.writeText(activeLesson.content.code_example)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#263042] text-[11px] text-slate-300 hover:text-cyan-300"
                  >
                    <Copy className="w-3 h-3" /> Copy
                  </button>
                </div>
                <p className="text-[11px] font-mono text-slate-400">
                  Expected: {activeLesson.content.expected_behavior}
                </p>
                <pre className="p-4 rounded border border-[#263042] bg-[#0d1117] font-mono text-xs text-emerald-200 overflow-x-auto leading-relaxed">
                  {activeLesson.content.code_example}
                </pre>
              </div>

              {/* Common Pitfalls */}
              {activeLesson.content.common_pitfalls && activeLesson.content.common_pitfalls.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-amber-400" /> Common RTL Pitfalls &amp; Fixes
                  </h3>
                  <div className="space-y-2">
                    {activeLesson.content.common_pitfalls.map((p, idx) => (
                      <div key={idx} className="p-3 rounded border border-amber-500/30 bg-amber-500/5 text-xs space-y-1">
                        <div className="font-semibold text-amber-200">Mistake: {p.mistake}</div>
                        <div className="text-slate-300">Impact: {p.consequence}</div>
                        <div className="text-emerald-300 font-mono text-[11px]">Fix: {p.fix}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* VLSI Interview Notes */}
              {activeLesson.content.interview_notes && activeLesson.content.interview_notes.length > 0 && (
                <div className="p-3.5 rounded border border-purple-500/30 bg-purple-500/5 space-y-1.5">
                  <h3 className="text-xs font-mono uppercase text-purple-300 flex items-center gap-1.5">
                    <Briefcase className="w-3.5 h-3.5" /> VLSI Interview Focus
                  </h3>
                  <ul className="space-y-1 text-xs text-slate-200">
                    {activeLesson.content.interview_notes.map((item, idx) => (
                      <li key={idx}>• {item}</li>
                    ))}
                  </ul>
                </div>
              )}
                </>
              )}

              {errorMsg ? (
                <div className="p-4 rounded border border-rose-500/40 bg-rose-500/10 text-xs text-rose-200 flex items-center justify-between">
                  <span>{errorMsg}</span>
                  <button type="button" onClick={() => loadLessons(false)} className="px-2.5 py-1 rounded bg-rose-500/20 text-rose-100 hover:bg-rose-500/30">
                    Retry
                  </button>
                </div>
              ) : null}

              {lessonTab === 'lab' && activeLesson.content.related_challenge_slug && (
                <LessonLeetCodeLab
                  key={`${activeLesson.slug}:${activeLesson.content.related_challenge_slug}`}
                  challengeSlug={activeLesson.content.related_challenge_slug}
                  externalCode={externalLabCode}
                  onExternalCodeConsumed={() => setExternalLabCode(null)}
                  onAccepted={handleLabAccepted}
                  onLabStateChange={setLabContext}
                  onAskAiTutor={(prompt) => setTutorTrigger({ id: Date.now(), text: prompt })}
                />
              )}

              {lessonTab === 'quiz' && (
                <>
              {/* Practice Exercise */}
              <div className="p-4 rounded border border-cyan-500/30 bg-cyan-500/5 space-y-3">
                <h3 className="text-sm font-semibold text-cyan-200">Practice Check</h3>
                <p className="text-xs text-slate-200">{activeLesson.content.exercise.prompt}</p>
                <div className="space-y-1.5">
                  {activeLesson.content.exercise.options.map((opt, idx) => (
                    <label
                      key={idx}
                      className={`flex items-center gap-2 p-2 rounded border text-xs cursor-pointer ${
                        selectedOpt === idx
                          ? 'border-cyan-400 bg-cyan-500/15 text-slate-100'
                          : 'border-[#263042] bg-[#0d1117] text-slate-300'
                      }`}
                    >
                      <input
                        type="radio"
                        name="lesson-quiz"
                        checked={selectedOpt === idx}
                        onChange={() => setSelectedOpt(idx)}
                      />
                      <span>{opt}</span>
                    </label>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={selectedOpt === null}
                    onClick={handleCheckExercise}
                    className="px-3.5 py-1.5 rounded bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400 disabled:opacity-50"
                  >
                    Check Answer
                  </button>
                  {quizFeedback && <span className="text-xs text-slate-200">{quizFeedback}</span>}
                </div>
              </div>

              {/* Quick Link to Detailed Study Notes */}
              <div className="p-3 rounded border border-cyan-500/30 bg-cyan-500/5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-200">
                  {activeLesson.content.detailed_notes
                    ? `Full detailed notes available: ${activeLesson.content.detailed_notes.title} (cheat tables, checklist, template & PDF export).`
                    : 'Capture structured notes, code snippets, or train AI from your study notes.'}
                </span>
                <button
                  type="button"
                  onClick={() => setLessonTab('notes')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20 font-semibold shrink-0"
                >
                  <StickyNote className="w-3.5 h-3.5" /> Open Detailed Study Notes
                </button>
              </div>
                </>
              )}

              {lessonTab === 'notes' && (
                <StudyNotesPanel
                  lessonTitle={activeLesson.title}
                  rawNotes={notes}
                  builtInGuide={activeLesson.content.detailed_notes}
                  saving={notesSaving}
                  savedBanner={notesBanner}
                  onPersistNotes={handlePersistNotes}
                  onTrainAiFromNote={async (entry) => {
                    await api.addAiTraining({
                      topic: entry.title,
                      answer: entry.body || entry.title,
                      code_snippet: entry.code || '',
                    });
                    setTrainingVersion((v) => v + 1);
                  }}
                />
              )}
            </div>
          )}
        </section>

        {/* Right: Docked Interactive AI Doubt Tutor */}
        <aside className="lg:col-span-4 lg:sticky lg:top-16">
          {activeLesson && (
            <LessonAiTutor
              lesson={activeLesson}
              labContext={labContext}
              externalPrompt={tutorTrigger}
              trainingVersion={trainingVersion}
              onApplyLabCode={(newCode) => {
                setExternalLabCode(newCode);
                setLessonTab('lab');
              }}
              onSaveToNotes={handleAddNoteFromTutor}
            />
          )}
        </aside>
      </div>
    </AppShell>
  );
};

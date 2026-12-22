import React, { useEffect, useRef, useState } from 'react';
import {
  BookmarkPlus,
  Bot,
  Brain,
  Check,
  Copy,
  Send,
  Settings2,
  Sparkles,
  Trash2,
  User,
  Wrench,
} from 'lucide-react';
import { AiProviderConfigDrawer } from '@/components/debug/AiProviderConfigDrawer';
import { api } from '@/services/api';
import { useAiStore } from '@/stores/useAiStore';
import { useAuthStore } from '@/stores/useAuthStore';
import type { AiTrainingItem, LessonDetail } from '@/types';

export interface LabTutorContext {
  challengeSlug: string;
  challengeTitle: string;
  code: string;
  compileError: string;
  simOutput: string;
  failedCases: string[];
}

interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
  codeSnippet?: string;
  proposedLabCode?: string | null;
  providerUsed?: string;
  followUps?: string[];
}

interface LessonAiTutorProps {
  lesson: LessonDetail;
  labContext?: LabTutorContext | null;
  externalPrompt?: { id: number; text: string } | null;
  trainingVersion?: number;
  onApplyLabCode?: (newCode: string) => void;
  onSaveToNotes?: (note: { title: string; body: string; code?: string }) => Promise<void>;
}

const LEARNING_LABELS: Record<string, string> = {
  builtin: 'Offline AI',
  gemini: 'Gemini',
  deepseek: 'DeepSeek',
  openai: 'ChatGPT',
};

export const LessonAiTutor: React.FC<LessonAiTutorProps> = ({
  lesson,
  labContext = null,
  externalPrompt = null,
  trainingVersion = 0,
  onApplyLabCode,
  onSaveToNotes,
}) => {
  const [messages, setMessages] = useState<ChatTurn[]>([]);
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [appliedNote, setAppliedNote] = useState<string | null>(null);
  const [showConfig, setShowConfig] = useState(false);
  const [showTrainer, setShowTrainer] = useState(false);
  const [trainedItems, setTrainedItems] = useState<AiTrainingItem[]>([]);
  const [trainTopic, setTrainTopic] = useState('');
  const [trainAnswer, setTrainAnswer] = useState('');
  const [trainCode, setTrainCode] = useState('');
  const [trainingBusy, setTrainingBusy] = useState(false);
  const [savedMsgIdx, setSavedMsgIdx] = useState<number | null>(null);
  const { learningProvider, learningModel, learningApiKey } = useAiStore();
  const { user } = useAuthStore();
  const activeLessonIdRef = useRef(lesson.id);
  activeLessonIdRef.current = lesson.id;
  const lastExternalIdRef = useRef<number>(0);

  const fetchTrainingItems = async () => {
    try {
      const res = await api.listAiTraining();
      setTrainedItems(res.items || []);
    } catch {
      // Guest / unauthenticated mode: ignore gracefully
    }
  };

  useEffect(() => {
    fetchTrainingItems();
  }, [trainingVersion, user?.id]);

  useEffect(() => {
    setMessages([
      {
        role: 'assistant',
        content: `I'm your AI Assistant for Module ${lesson.orderIndex}: "${lesson.title}". Ask anything—Verilog/RTL concepts, line-by-line explanations, debugging your LeetCode Lab code, or even general factual questions!`,
        followUps: lesson.content.suggested_questions || [
          'Walk me through the code example line by line',
          'What are common pitfalls in this topic?',
          'Give me a hint for the Practice Check',
        ],
      },
    ]);
    setError(null);
    setAppliedNote(null);
    setSavedMsgIdx(null);
    setQuestion('');
  }, [lesson.id]);

  const askTutor = async (qOverride?: string) => {
    const q = (qOverride ?? question).trim();
    if (!q || asking) return;
    const reqLessonId = lesson.id;
    setError(null);
    setAppliedNote(null);
    const nextHistory = [...messages, { role: 'user' as const, content: q }];
    setMessages(nextHistory);
    if (!qOverride) setQuestion('');
    setAsking(true);
    try {
      const res = await api.assistLessonDoubt(lesson.slug, {
        question: q,
        history: nextHistory.slice(-6).map((m) => ({ role: m.role, content: m.content })),
        lab_code: labContext?.code || '',
        lab_challenge_title: labContext?.challengeTitle || '',
        lab_compile_error: labContext?.compileError || '',
        lab_sim_output: labContext?.simOutput || '',
        lab_failed_cases: labContext?.failedCases || [],
        provider: learningProvider,
        model: learningModel || undefined,
        api_key: learningApiKey || undefined,
      });
      if (reqLessonId !== activeLessonIdRef.current) return;
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: res.answer,
          codeSnippet: res.codeSnippet,
          proposedLabCode: res.proposedLabCode,
          providerUsed: res.providerUsed,
          followUps: res.followUpQuestions,
        },
      ]);
    } catch (err) {
      if (reqLessonId !== activeLessonIdRef.current) return;
      if (!qOverride) setQuestion((cur) => cur || q);
      setError(err instanceof Error ? err.message : 'Tutor request failed. Your prompt was kept so you can retry or switch to Offline AI.');
    } finally {
      if (reqLessonId === activeLessonIdRef.current) setAsking(false);
    }
  };

  const handleTrainSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trainTopic.trim() || !trainAnswer.trim() || trainingBusy) return;
    setTrainingBusy(true);
    setError(null);
    try {
      const res = await api.addAiTraining({
        topic: trainTopic.trim(),
        answer: trainAnswer.trim(),
        code_snippet: trainCode.trim(),
      });
      setTrainedItems(res.items || []);
      setAppliedNote(`Trained AI on "${res.item.topic}". Both Offline AI and cloud providers will now use this rule.`);
      setTrainTopic('');
      setTrainAnswer('');
      setTrainCode('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save custom AI training rule.');
    } finally {
      setTrainingBusy(false);
    }
  };

  const handleDeleteTraining = async (itemId: string) => {
    try {
      const res = await api.deleteAiTraining(itemId);
      setTrainedItems(res.items || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove trained rule.');
    }
  };

  useEffect(() => {
    if (externalPrompt && externalPrompt.id !== lastExternalIdRef.current && externalPrompt.text.trim()) {
      lastExternalIdRef.current = externalPrompt.id;
      askTutor(externalPrompt.text);
    }
  }, [externalPrompt]);

  const suggested = lesson.content.suggested_questions || [
    'Walk me through the code example',
    'Explain common pitfalls here',
    'Give me a quiz hint',
  ];

  return (
    <div className="rounded-lg border border-[#263042] bg-[#111827] flex flex-col overflow-hidden">
      <div className="px-4 py-3 border-b border-[#263042] bg-[#161b22] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Bot className="w-4 h-4 text-cyan-400 shrink-0" />
          <div className="min-w-0">
            <h3 className="text-xs font-bold text-slate-100 truncate">AI Doubt-Clearing Tutor</h3>
            <p className="text-[10px] font-mono text-slate-400 truncate">
              Module {lesson.orderIndex} {labContext ? `• Lab: ${labContext.challengeSlug}` : `• ${lesson.category}`}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => {
              setShowTrainer((v) => !v);
              setShowConfig(false);
            }}
            title="Train AI with custom Q&A rules and RTL snippets"
            className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[10px] ${
              showTrainer
                ? 'border-purple-500/50 bg-purple-500/15 text-purple-200'
                : 'border-[#263042] text-slate-300 hover:text-purple-200'
            }`}
          >
            <Brain className="w-3 h-3" /> Train AI{trainedItems.length > 0 ? ` (${trainedItems.length})` : ''}
          </button>
          <button
            type="button"
            onClick={() => {
              setShowConfig((v) => !v);
              setShowTrainer(false);
            }}
            title="Select Learning Hub AI: Gemini, DeepSeek, ChatGPT, or Offline AI"
            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#263042] text-[10px] text-slate-300 hover:text-cyan-300"
          >
            <Settings2 className="w-3 h-3" /> {LEARNING_LABELS[learningProvider] || 'Offline AI'}
          </button>
          <button
            type="button"
            onClick={() =>
              setMessages([
                {
                  role: 'assistant',
                  content: `Reset chat for Module ${lesson.orderIndex}: "${lesson.title}". Ask anything!`,
                  followUps: suggested,
                },
              ])
            }
            title="Clear chat"
            className="p-1 rounded border border-[#263042] text-slate-400 hover:text-rose-300"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      </div>

      {showConfig && (
        <div className="p-2 border-b border-[#263042] bg-[#0d1117]">
          <AiProviderConfigDrawer mode="learning" />
        </div>
      )}

      {showTrainer && (
        <div className="p-3 border-b border-[#263042] bg-[#0d1117] space-y-2.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-purple-200 flex items-center gap-1.5">
              <Brain className="w-3.5 h-3.5 text-purple-300" /> Train AI Knowledge Base
            </span>
            <span className="text-[10px] font-mono text-slate-400">Used by Offline AI &amp; Cloud LLMs</span>
          </div>
          <form onSubmit={handleTrainSubmit} className="space-y-1.5">
            <input
              type="text"
              value={trainTopic}
              onChange={(e) => setTrainTopic(e.target.value)}
              placeholder="Topic / question trigger (e.g. grey code counter)"
              className="w-full px-2.5 py-1.5 rounded bg-[#111827] border border-[#263042] text-[11px] text-slate-100 focus:outline-none focus:border-purple-400"
            />
            <textarea
              value={trainAnswer}
              onChange={(e) => setTrainAnswer(e.target.value)}
              rows={2}
              placeholder="Exact answer or engineering rule to teach the AI..."
              className="w-full px-2.5 py-1.5 rounded bg-[#111827] border border-[#263042] text-[11px] text-slate-200 focus:outline-none focus:border-purple-400"
            />
            <input
              type="text"
              value={trainCode}
              onChange={(e) => setTrainCode(e.target.value)}
              placeholder="Optional Verilog snippet (e.g. assign gray = bin ^ (bin >> 1);)"
              className="w-full px-2.5 py-1 rounded bg-[#0b0f16] border border-[#263042] font-mono text-[10px] text-emerald-200 focus:outline-none focus:border-purple-400"
            />
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={trainingBusy || !trainTopic.trim() || !trainAnswer.trim()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-purple-500 text-slate-950 text-[11px] font-semibold hover:bg-purple-400 disabled:opacity-50"
              >
                <Check className="w-3 h-3" /> {trainingBusy ? 'Training...' : 'Save Training Rule'}
              </button>
            </div>
          </form>

          {trainedItems.length > 0 && (
            <div className="space-y-1 max-h-32 overflow-y-auto pt-1 border-t border-[#1c2432]">
              {trainedItems.map((it) => (
                <div key={it.id} className="flex items-start justify-between gap-2 p-1.5 rounded bg-[#111827] border border-[#263042]">
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold text-purple-200 truncate">{it.topic}</div>
                    <div className="text-[10px] text-slate-400 truncate">{it.answer}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteTraining(it.id)}
                    title="Delete trained rule"
                    className="p-0.5 text-slate-400 hover:text-rose-300 shrink-0"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Quick Starters + Connected Lab Action */}
      <div className="px-3 py-2 border-b border-[#1c2432] bg-[#0b0f16] flex flex-wrap gap-1.5">
        {labContext && labContext.code && (
          <button
            type="button"
            disabled={asking}
            onClick={() => askTutor('Debug my active LeetCode Lab code and explain any errors or failing cases')}
            className="text-left px-2 py-1 rounded border border-amber-500/40 bg-amber-500/10 text-[10px] text-amber-200 hover:bg-amber-500/20 disabled:opacity-50"
          >
            <Wrench className="w-2.5 h-2.5 inline mr-1" /> Debug My Lab Code
          </button>
        )}
        {suggested.slice(0, 2).map((q, idx) => (
          <button
            key={idx}
            type="button"
            disabled={asking}
            onClick={() => askTutor(q)}
            className="text-left px-2 py-1 rounded border border-cyan-500/30 bg-cyan-500/10 text-[10px] text-cyan-200 hover:bg-cyan-500/20 disabled:opacity-50"
          >
            <Sparkles className="w-2.5 h-2.5 inline mr-1" />
            {q}
          </button>
        ))}
      </div>

      {appliedNote && (
        <div className="px-3 py-1.5 bg-emerald-500/15 border-b border-emerald-500/30 text-[11px] text-emerald-300">
          {appliedNote}
        </div>
      )}

      {/* Chat Thread */}
      <div className="p-3 space-y-3 max-h-[440px] overflow-y-auto text-xs bg-[#0d1117]">
        {messages.map((m, idx) => (
          <div
            key={idx}
            className={`p-2.5 rounded-lg border ${
              m.role === 'user'
                ? 'ml-6 border-cyan-500/30 bg-cyan-500/10 text-slate-100'
                : 'mr-2 border-[#263042] bg-[#111827] text-slate-200'
            }`}
          >
            <div className="flex items-center justify-between gap-2 mb-1 text-[10px] font-mono text-slate-400">
              <span className="flex items-center gap-1 font-semibold text-cyan-300">
                {m.role === 'user' ? <User className="w-3 h-3" /> : <Bot className="w-3 h-3" />}
                {m.role === 'user' ? 'You' : 'AI Assistant'}
              </span>
              {m.providerUsed && <span>{m.providerUsed}</span>}
            </div>
            <div className="whitespace-pre-wrap leading-relaxed text-[11px] sm:text-xs">{m.content}</div>
            {m.codeSnippet && (
              <div className="mt-2 relative">
                <button
                  type="button"
                  onClick={() => navigator.clipboard?.writeText(m.codeSnippet || '')}
                  title="Copy snippet"
                  className="absolute right-1.5 top-1.5 p-1 rounded bg-[#161b22] border border-[#263042] text-slate-400 hover:text-cyan-300"
                >
                  <Copy className="w-3 h-3" />
                </button>
                <pre className="p-2.5 pr-8 rounded bg-[#0b0f16] border border-[#263042] font-mono text-[11px] text-emerald-200 overflow-x-auto">
                  {m.codeSnippet}
                </pre>
              </div>
            )}
            {m.role === 'assistant' && idx > 0 && (
              <div className="mt-2 flex flex-wrap items-center justify-end gap-1.5">
                {onSaveToNotes && (
                  <button
                    type="button"
                    onClick={async () => {
                      await onSaveToNotes({
                        title: `AI Note — ${lesson.title}`,
                        body: m.content,
                        code: m.codeSnippet,
                      });
                      setSavedMsgIdx(idx);
                    }}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-amber-500/40 bg-amber-500/10 text-[10px] text-amber-200 hover:bg-amber-500/20"
                  >
                    <BookmarkPlus className="w-3 h-3" />
                    {savedMsgIdx === idx ? 'Saved to Notes!' : '+ Save to Notes'}
                  </button>
                )}
                {m.proposedLabCode && onApplyLabCode && (
                  <button
                    type="button"
                    onClick={() => {
                      onApplyLabCode(m.proposedLabCode || '');
                      setAppliedNote(`Applied scoped fix to LeetCode Lab editor (${labContext?.challengeSlug || 'submission.v'}).`);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-500 text-slate-950 text-[11px] font-semibold hover:bg-emerald-400"
                  >
                    <Check className="w-3 h-3" /> Apply Fix to Lab Editor
                  </button>
                )}
              </div>
            )}
            {m.role === 'assistant' && idx > 0 && m.followUps && m.followUps.length > 0 && (
              <div className="mt-2 pt-2 border-t border-[#1c2432] flex flex-wrap gap-1">
                {m.followUps.slice(0, 3).map((fq, fIdx) => (
                  <button
                    key={fIdx}
                    type="button"
                    disabled={asking}
                    onClick={() => askTutor(fq)}
                    className="text-left px-2 py-0.5 rounded border border-cyan-500/30 bg-cyan-500/5 text-[10px] text-cyan-200 hover:bg-cyan-500/15 disabled:opacity-50"
                  >
                    {fq}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
        {asking && (
          <div className="p-2.5 rounded border border-[#263042] bg-[#111827] text-[11px] text-cyan-300 font-mono">
            AI Assistant is thinking...
          </div>
        )}
        {error && (
          <div className="p-2 rounded border border-rose-500/40 bg-rose-500/10 text-[11px] text-rose-200">{error}</div>
        )}
      </div>

      {/* Input Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          askTutor();
        }}
        className="p-2.5 border-t border-[#263042] bg-[#161b22] flex gap-1.5"
      >
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask any Verilog, LeetCode Lab, or general question..."
          className="flex-1 px-2.5 py-1.5 rounded bg-[#0d1117] border border-[#263042] text-xs text-slate-100 focus:outline-none focus:border-cyan-500"
        />
        <button
          type="submit"
          disabled={asking || !question.trim()}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400 disabled:opacity-50"
        >
          <Send className="w-3.5 h-3.5" /> Ask
        </button>
      </form>
    </div>
  );
};

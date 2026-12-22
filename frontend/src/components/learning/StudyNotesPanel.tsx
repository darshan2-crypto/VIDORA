import React, { useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Edit3,
  FilePlus2,
  FileUp,
  Plus,
  Save,
  Search,
  StickyNote,
  Trash2,
  X,
} from 'lucide-react';
import { PdfAttachmentList, triggerBlobDownload, usePdfPreview } from '@/components/learning/NotePdfControls';
import { api } from '@/services/api';
import type { LessonDetailedNotes } from '@/types';
import {
  createNoteEntry,
  parseNotesPayload,
  serializeNotesPayload,
  type NoteAttachment,
  type NoteEntry,
} from '@/utils/notesStorage';

interface StudyNotesPanelProps {
  lessonTitle: string;
  rawNotes: string;
  builtInGuide?: LessonDetailedNotes;
  saving?: boolean;
  savedBanner?: string | null;
  onPersistNotes: (serialized: string) => Promise<void>;
  onTrainAiFromNote?: (entry: NoteEntry) => Promise<void>;
}

const NOTE_TAGS = ['Concept', 'RTL Pattern', 'Bug Fix', 'Formula', 'Interview', 'AI Reply'];

export const StudyNotesPanel: React.FC<StudyNotesPanelProps> = ({
  lessonTitle,
  rawNotes,
  builtInGuide,
  saving = false,
  savedBanner = null,
  onPersistNotes,
  onTrainAiFromNote,
}) => {
  const parsed = useMemo(() => parseNotesPayload(rawNotes), [rawNotes]);
  const [scratchpad, setScratchpad] = useState(parsed.scratchpad);
  const [dirtyScratch, setDirtyScratch] = useState(false);

  const [showGuide, setShowGuide] = useState(true);
  const [guideSaved, setGuideSaved] = useState(false);
  const [guideCopied, setGuideCopied] = useState(false);

  const [showComposer, setShowComposer] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteTag, setNoteTag] = useState('Concept');
  const [noteBody, setNoteBody] = useState('');
  const [noteCode, setNoteCode] = useState('');
  const [noteAttachments, setNoteAttachments] = useState<NoteAttachment[]>([]);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfErr, setPdfErr] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [trainedNoteId, setTrainedNoteId] = useState<string | null>(null);
  const [localMsg, setLocalMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const composerSessionRef = useRef(0);
  const { previewModal, openPreview, downloadAttachment, busyId, pdfActionErr } = usePdfPreview();

  // Sync scratchpad when backend notes payload updates
  React.useEffect(() => {
    setScratchpad(parsed.scratchpad);
    setDirtyScratch(false);
  }, [parsed.scratchpad]);

  // Reset composer state cleanly only when switching lessons
  React.useEffect(() => {
    composerSessionRef.current += 1;
    setShowComposer(false);
    setEditingId(null);
    setNoteAttachments([]);
    setPdfErr(null);
    setLocalMsg(null);
    setGuideSaved(false);
    setGuideCopied(false);
  }, [lessonTitle]);

  const guideAsNoteEntry = useMemo(() => {
    if (!builtInGuide) return null;
    const bulletBlock = builtInGuide.summary_bullets.map((b) => `- ${b}`).join('\n');
    const tableBlock =
      builtInGuide.table_headers.length > 0 && builtInGuide.table_rows.length > 0
        ? [
            builtInGuide.table_headers.join(' | '),
            ...builtInGuide.table_rows.map((r) => r.join(' | ')),
          ].join('\n')
        : '';
    const checkBlock = builtInGuide.design_checklist.map((c) => `[ ] ${c}`).join('\n');
    const fullBody = [
      bulletBlock,
      tableBlock ? `\nReference Comparison:\n${tableBlock}` : '',
      checkBlock ? `\nVerification & Signoff Checklist:\n${checkBlock}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    return createNoteEntry({
      title: builtInGuide.title || `${lessonTitle} Detailed Guide`,
      tag: 'Concept',
      body: fullBody,
      code: builtInGuide.annotated_template || '',
    });
  }, [builtInGuide, lessonTitle]);

  const handleSaveGuideToNotes = async () => {
    if (!guideAsNoteEntry) return;
    const alreadySaved = parsed.items.some((it) => it.title === guideAsNoteEntry.title);
    if (alreadySaved) {
      setGuideSaved(true);
      setLocalMsg('Detailed study guide is already saved in your notes.');
      return;
    }
    const nextItems = [guideAsNoteEntry, ...parsed.items];
    await onPersistNotes(serializeNotesPayload({ scratchpad, items: nextItems }));
    setDirtyScratch(false);
    setGuideSaved(true);
    setLocalMsg('Saved detailed module study guide to your Study Notes.');
  };

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return parsed.items;
    return parsed.items.filter(
      (n) =>
        n.title.toLowerCase().includes(q) ||
        n.tag.toLowerCase().includes(q) ||
        n.body.toLowerCase().includes(q) ||
        (n.code || '').toLowerCase().includes(q),
    );
  }, [parsed.items, searchQuery]);

  const openNewComposer = () => {
    composerSessionRef.current += 1;
    setEditingId(null);
    setNoteTitle('');
    setNoteTag('Concept');
    setNoteBody('');
    setNoteCode('');
    setNoteAttachments([]);
    setPdfErr(null);
    setShowComposer(true);
    setLocalMsg(null);
  };

  const openEditComposer = (entry: NoteEntry) => {
    composerSessionRef.current += 1;
    setEditingId(entry.id);
    setNoteTitle(entry.title);
    setNoteTag(entry.tag || 'Concept');
    setNoteBody(entry.body);
    setNoteCode(entry.code || '');
    setNoteAttachments(entry.attachments || []);
    setPdfErr(null);
    setShowComposer(true);
    setLocalMsg(null);
  };

  const handleUploadPdf = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    composerSessionRef.current += 1;
    setPdfBusy(true);
    setPdfErr(null);
    try {
      const uploaded = await api.uploadNotePdf(file);
      const nextAtt: NoteAttachment = {
        id: uploaded.id,
        filename: uploaded.filename,
        sizeBytes: uploaded.sizeBytes,
        pageCount: uploaded.pageCount,
      };
      setNoteAttachments((prev) => [...prev, nextAtt]);
      setShowComposer(true);
      if (!noteTitle.trim()) {
        setNoteTitle(uploaded.filename.replace(/\.pdf$/i, ''));
      }
      if (!noteBody.trim()) {
        setNoteBody(
          uploaded.extractedText?.trim()
            ? uploaded.extractedText.trim()
            : `Attached PDF reference: ${uploaded.filename} (${uploaded.pageCount} page(s)).`,
        );
      }
      setLocalMsg(`Uploaded PDF "${uploaded.filename}" (${uploaded.pageCount} page(s)). Save note to keep it attached.`);
    } catch (err) {
      setPdfErr(err instanceof Error ? err.message : 'PDF upload failed.');
    } finally {
      setPdfBusy(false);
    }
  };

  const handleExportPdf = async () => {
    setPdfBusy(true);
    setPdfErr(null);
    try {
      const exportItems = [...parsed.items];
      if (guideAsNoteEntry && !exportItems.some((it) => it.title === guideAsNoteEntry.title)) {
        exportItems.unshift(guideAsNoteEntry);
      }
      const blob = await api.exportNotesPdfBlob({
        title: lessonTitle,
        notes: exportItems,
        scratchpad,
      });
      const safeName = `${lessonTitle.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_notes.pdf`;
      triggerBlobDownload(blob, safeName);
      setLocalMsg('Exported Study Notes PDF.');
    } catch (err) {
      setPdfErr(err instanceof Error ? err.message : 'Unable to export PDF.');
    } finally {
      setPdfBusy(false);
    }
  };

  const handleSaveEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteTitle.trim() && !noteBody.trim() && noteAttachments.length === 0) return;
    let nextItems: NoteEntry[];
    if (editingId) {
      nextItems = parsed.items.map((item) =>
        item.id === editingId
          ? {
              ...item,
              title: noteTitle.trim() || 'Study Note',
              tag: noteTag,
              body: noteBody.trim(),
              code: noteCode.trim() || undefined,
              attachments: noteAttachments.length > 0 ? noteAttachments : undefined,
            }
          : item,
      );
    } else {
      const created = createNoteEntry({
        title: noteTitle || noteAttachments[0]?.filename.replace(/\.pdf$/i, '') || `${lessonTitle} Note`,
        tag: noteTag,
        body: noteBody,
        code: noteCode,
        attachments: noteAttachments,
      });
      nextItems = [created, ...parsed.items];
    }
    const saveSession = composerSessionRef.current;
    const wasEditing = Boolean(editingId);
    const serialized = serializeNotesPayload({ scratchpad, items: nextItems });
    await onPersistNotes(serialized);
    setDirtyScratch(false);
    if (composerSessionRef.current === saveSession) {
      setShowComposer(false);
      setEditingId(null);
      setNoteTitle('');
      setNoteTag('Concept');
      setNoteBody('');
      setNoteCode('');
      setNoteAttachments([]);
      setLocalMsg(wasEditing ? 'Updated study note.' : 'Added study note.');
    }
  };

  const handleDeleteEntry = async (id: string) => {
    const target = parsed.items.find((item) => item.id === id);
    const nextItems = parsed.items.filter((item) => item.id !== id);
    await onPersistNotes(serializeNotesPayload({ scratchpad, items: nextItems }));
    if (target?.attachments?.length) {
      await Promise.allSettled(target.attachments.map((att) => api.deleteNotePdf(att.id)));
    }
    setLocalMsg('Deleted study note.');
  };

  const handleSaveScratchpad = async () => {
    await onPersistNotes(serializeNotesPayload({ scratchpad, items: parsed.items }));
    setDirtyScratch(false);
    setLocalMsg('Saved quick scratchpad.');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#263042]">
        <div>
          <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2">
            <StickyNote className="w-4 h-4 text-amber-300" />
            Study Notes — {lessonTitle}
            <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-[#0d1117] border border-[#263042] text-slate-300">
              {parsed.items.length} notes
            </span>
          </h3>
          <p className="text-xs text-slate-400">
            Add structured notes, RTL code snippets, or save AI explanations for revision.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf,.pdf"
            aria-label="Upload PDF to Study Notes"
            onChange={handleUploadPdf}
            className="hidden"
          />
          <button
            type="button"
            disabled={pdfBusy}
            onClick={handleExportPdf}
            title="Download all notes in this module as a PDF"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[#263042] bg-[#0d1117] text-xs text-slate-200 hover:border-cyan-500/40 disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5 text-cyan-300" /> Export PDF
          </button>
          <button
            type="button"
            disabled={pdfBusy}
            onClick={() => fileInputRef.current?.click()}
            title="Upload a PDF handout or datasheet into a new Study Note"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-rose-500/40 bg-rose-500/10 text-xs font-semibold text-rose-200 hover:bg-rose-500/20 disabled:opacity-50"
          >
            <FilePlus2 className="w-3.5 h-3.5" /> {pdfBusy ? 'Processing PDF...' : '+ Add PDF'}
          </button>
          <button
            type="button"
            onClick={openNewComposer}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400"
          >
            <Plus className="w-3.5 h-3.5" /> Add Note
          </button>
        </div>
      </div>

      {(pdfErr || pdfActionErr) && (
        <div className="px-3 py-2 rounded border border-rose-500/40 bg-rose-500/10 text-xs text-rose-200">
          {pdfErr || pdfActionErr}
        </div>
      )}

      {(savedBanner || localMsg) && (
        <div className="px-3 py-2 rounded border border-emerald-500/30 bg-emerald-500/10 text-xs text-emerald-200 flex items-center gap-1.5">
          <Check className="w-3.5 h-3.5" /> {localMsg || savedBanner}
        </div>
      )}

      {showComposer && (
        <form
          onSubmit={handleSaveEntry}
          className="p-3.5 rounded-lg border border-cyan-500/40 bg-[#0d1117] space-y-2.5"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-cyan-300">
              {editingId ? 'Edit Study Note' : 'New Study Note'}
            </span>
            <button
              type="button"
              onClick={() => setShowComposer(false)}
              className="text-slate-400 hover:text-slate-200"
              aria-label="Close note composer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid sm:grid-cols-3 gap-2">
            <input
              type="text"
              value={noteTitle}
              onChange={(e) => setNoteTitle(e.target.value)}
              placeholder="Note title (e.g. Always use <= in posedge clk)"
              className="sm:col-span-2 px-2.5 py-1.5 rounded bg-[#111827] border border-[#263042] text-xs text-slate-100 focus:outline-none focus:border-cyan-500"
            />
            <select
              value={noteTag}
              onChange={(e) => setNoteTag(e.target.value)}
              aria-label="Note tag"
              className="px-2.5 py-1.5 rounded bg-[#111827] border border-[#263042] text-xs text-slate-200 focus:outline-none focus:border-cyan-500"
            >
              {NOTE_TAGS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
          <textarea
            value={noteBody}
            onChange={(e) => setNoteBody(e.target.value)}
            rows={3}
            placeholder="Write your takeaway, equation, edge case, or timing rule..."
            className="w-full px-2.5 py-2 rounded bg-[#111827] border border-[#263042] text-xs text-slate-200 focus:outline-none focus:border-cyan-500"
          />
          <textarea
            value={noteCode}
            onChange={(e) => setNoteCode(e.target.value)}
            rows={2}
            placeholder="Optional Verilog snippet..."
            className="w-full px-2.5 py-1.5 rounded bg-[#0b0f16] border border-[#263042] font-mono text-[11px] text-emerald-200 focus:outline-none focus:border-cyan-500"
          />
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              disabled={pdfBusy}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-rose-500/40 bg-rose-500/10 text-[11px] text-rose-200 hover:bg-rose-500/20 disabled:opacity-50"
            >
              <FileUp className="w-3.5 h-3.5" /> {pdfBusy ? 'Uploading...' : 'Attach PDF (.pdf)'}
            </button>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowComposer(false)}
                className="px-3 py-1 rounded border border-[#263042] text-xs text-slate-300 hover:bg-[#161b22]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || (!noteTitle.trim() && !noteBody.trim() && noteAttachments.length === 0)}
                className="inline-flex items-center gap-1 px-3 py-1 rounded bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400 disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" /> {saving ? 'Saving...' : editingId ? 'Update Note' : 'Save Note'}
              </button>
            </div>
          </div>
          {noteAttachments.length > 0 && (
            <PdfAttachmentList
              attachments={noteAttachments}
              busyId={busyId}
              onPreview={openPreview}
              onDownload={downloadAttachment}
              onRemove={(attId) => {
                setNoteAttachments((prev) => prev.filter((a) => a.id !== attId));
                const savedElsewhere = parsed.items.some((n) => n.attachments?.some((a) => a.id === attId));
                if (!savedElsewhere) {
                  void api.deleteNotePdf(attId).catch(() => {});
                }
              }}
            />
          )}
        </form>
      )}

      {builtInGuide && (
        <div className="rounded-lg border border-cyan-500/35 bg-[#0d1117] overflow-hidden">
          <div className="px-3.5 py-2.5 bg-cyan-500/10 border-b border-cyan-500/20 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowGuide((v) => !v)}
              className="flex items-center gap-2 text-left text-xs font-bold text-cyan-200 hover:text-cyan-100"
            >
              {showGuide ? <ChevronDown className="w-4 h-4 shrink-0" /> : <ChevronRight className="w-4 h-4 shrink-0" />}
              <BookOpen className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
              <span>Detailed Reference Study Notes: {builtInGuide.title}</span>
            </button>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleSaveGuideToNotes}
                disabled={saving}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-500/15 border border-emerald-500/40 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-50"
              >
                <Check className="w-3 h-3" /> {guideSaved ? 'Saved to Notes' : 'Save Guide to My Notes'}
              </button>
            </div>
          </div>

          {showGuide && (
            <div className="p-3.5 space-y-3.5 text-xs">
              {builtInGuide.summary_bullets.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-mono uppercase tracking-wider text-cyan-300">
                    Core Theory &amp; Engineering Rules
                  </div>
                  <ul className="space-y-1 text-slate-200 leading-relaxed">
                    {builtInGuide.summary_bullets.map((bullet, bi) => (
                      <li key={bi} className="flex items-start gap-2">
                        <span className="text-cyan-400 font-bold mt-0.5">•</span>
                        <span>{bullet}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {builtInGuide.table_headers.length > 0 && builtInGuide.table_rows.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-mono uppercase tracking-wider text-emerald-300">
                    Quick Reference Matrix
                  </div>
                  <div className="overflow-x-auto rounded border border-[#263042]">
                    <table className="w-full text-left border-collapse text-[11px]">
                      <thead>
                        <tr className="bg-[#111827] border-b border-[#263042] text-slate-200">
                          {builtInGuide.table_headers.map((hdr, hi) => (
                            <th key={hi} className="px-2.5 py-1.5 font-semibold whitespace-nowrap">
                              {hdr}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1f2937] text-slate-300">
                        {builtInGuide.table_rows.map((row, ri) => (
                          <tr key={ri} className="hover:bg-[#111827]/70">
                            {row.map((cell, ci) => (
                              <td key={ci} className="px-2.5 py-1.5 align-top font-mono text-[11px]">
                                {cell}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {builtInGuide.design_checklist.length > 0 && (
                <div className="p-2.5 rounded border border-amber-500/30 bg-amber-500/5 space-y-1">
                  <div className="text-[11px] font-mono uppercase tracking-wider text-amber-300">
                    Design &amp; Signoff Checklist
                  </div>
                  <ul className="space-y-1 text-slate-200">
                    {builtInGuide.design_checklist.map((chk, ci) => (
                      <li key={ci} className="flex items-start gap-2">
                        <Check className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                        <span>{chk}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {builtInGuide.annotated_template && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono uppercase tracking-wider text-emerald-300">
                      Annotated Reference Template
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(builtInGuide.annotated_template);
                        setGuideCopied(true);
                        setTimeout(() => setGuideCopied(false), 1800);
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#263042] text-[11px] text-slate-300 hover:text-cyan-300"
                    >
                      <Copy className="w-3 h-3" /> {guideCopied ? 'Copied' : 'Copy Template'}
                    </button>
                  </div>
                  <pre className="p-2.5 rounded bg-[#111827] border border-[#263042] font-mono text-[11px] text-emerald-200 overflow-x-auto leading-relaxed">
                    {builtInGuide.annotated_template}
                  </pre>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {parsed.items.length > 0 && (
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2.5" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter your saved study notes..."
            className="w-full pl-8 pr-3 py-1.5 rounded bg-[#0d1117] border border-[#263042] text-xs text-slate-200 focus:outline-none focus:border-cyan-500"
          />
        </div>
      )}

      {filteredItems.length === 0 ? (
        <div className="p-4 rounded border border-dashed border-[#263042] bg-[#0d1117] text-center text-xs text-slate-400">
          {parsed.items.length === 0
            ? 'No personal saved notes yet. Review the Detailed Reference Study Notes above, click "Save Guide to My Notes", "+ Add Note", or attach a PDF.'
            : 'No notes match your search filter.'}
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredItems.map((entry) => (
            <div
              key={entry.id}
              className="p-3.5 rounded-lg border border-[#263042] bg-[#0d1117] space-y-2"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-slate-100">{entry.title}</span>
                    <span className="px-1.5 py-0.5 rounded bg-amber-500/10 border border-amber-500/30 text-[10px] font-mono text-amber-200">
                      {entry.tag}
                    </span>
                  </div>
                  <div className="text-[10px] font-mono text-slate-500">
                    {new Date(entry.createdAt).toLocaleString()}
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  {onTrainAiFromNote && (
                    <button
                      type="button"
                      onClick={async () => {
                        await onTrainAiFromNote(entry);
                        setTrainedNoteId(entry.id);
                      }}
                      title="Teach this note to VIDORA AI"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded border border-purple-500/40 bg-purple-500/10 text-[10px] text-purple-200 hover:bg-purple-500/20"
                    >
                      <Brain className="w-3 h-3" />
                      {trainedNoteId === entry.id ? 'Trained!' : 'Train AI'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => navigator.clipboard?.writeText(`${entry.title}\n${entry.body}${entry.code ? `\n${entry.code}` : ''}`)}
                    title="Copy note"
                    className="p-1 rounded border border-[#263042] text-slate-400 hover:text-cyan-300"
                  >
                    <Copy className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditComposer(entry)}
                    title="Edit note"
                    className="p-1 rounded border border-[#263042] text-slate-400 hover:text-cyan-300"
                  >
                    <Edit3 className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteEntry(entry.id)}
                    title="Delete note"
                    className="p-1 rounded border border-[#263042] text-slate-400 hover:text-rose-300"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
              {entry.body && (
                <div className="text-xs text-slate-200 whitespace-pre-wrap leading-relaxed">
                  {entry.body}
                </div>
              )}
              {entry.code && (
                <pre className="p-2.5 rounded bg-[#0b0f16] border border-[#263042] font-mono text-[11px] text-emerald-200 overflow-x-auto">
                  {entry.code}
                </pre>
              )}
              {entry.attachments && entry.attachments.length > 0 && (
                <PdfAttachmentList
                  attachments={entry.attachments}
                  busyId={busyId}
                  onPreview={openPreview}
                  onDownload={downloadAttachment}
                />
              )}
            </div>
          ))}
        </div>
      )}

      {/* Quick Freeform Scratchpad */}
      <div className="p-3.5 rounded-lg border border-[#263042] bg-[#0d1117] space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-mono uppercase text-slate-300">Quick Revision Scratchpad</span>
          <button
            type="button"
            disabled={saving}
            onClick={handleSaveScratchpad}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#263042] text-[11px] text-cyan-300 hover:bg-[#161b22] disabled:opacity-50"
          >
            <Save className="w-3 h-3" /> {saving ? 'Saving...' : dirtyScratch ? 'Save Scratchpad*' : 'Save Scratchpad'}
          </button>
        </div>
        <textarea
          aria-label="Quick Revision Scratchpad"
          value={scratchpad}
          onChange={(e) => {
            setScratchpad(e.target.value);
            setDirtyScratch(true);
            setLocalMsg(null);
          }}
          rows={3}
          placeholder="Write your own takeaways, formulas, or revision notes for this module..."
          className="w-full px-2.5 py-2 rounded bg-[#111827] border border-[#263042] text-xs text-slate-200 focus:outline-none focus:border-cyan-500"
        />
      </div>
      {previewModal}
    </div>
  );
};

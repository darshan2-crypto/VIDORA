import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, Download, FilePlus2, FileUp, Plus, Save, StickyNote, Trash2, X } from 'lucide-react';
import { PdfAttachmentList, triggerBlobDownload, usePdfPreview } from '@/components/learning/NotePdfControls';
import { api } from '@/services/api';
import {
  createNoteEntry,
  parseNotesPayload,
  serializeNotesPayload,
  type NoteAttachment,
  type NoteEntry,
} from '@/utils/notesStorage';

interface ChallengeNotesTabProps {
  challengeSlug: string;
  initialNote: string;
  onSaved?: (note: string) => void;
}

export const ChallengeNotesTab: React.FC<ChallengeNotesTabProps> = ({
  challengeSlug,
  initialNote,
  onSaved,
}) => {
  const initialParsed = parseNotesPayload(initialNote);
  const [scratchpad, setScratchpad] = useState(initialParsed.scratchpad);
  const [items, setItems] = useState<NoteEntry[]>(initialParsed.items);
  const [showAdd, setShowAdd] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newBody, setNewBody] = useState('');
  const [newAttachments, setNewAttachments] = useState<NoteAttachment[]>([]);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const prevSlugRef = useRef(challengeSlug);
  const lastLoadedRawRef = useRef(initialNote);
  const pdfInputRef = useRef<HTMLInputElement>(null);
  const { previewModal, openPreview, downloadAttachment, busyId, pdfActionErr } = usePdfPreview();

  useEffect(() => {
    const slugChanged = prevSlugRef.current !== challengeSlug;
    const remoteChanged = lastLoadedRawRef.current !== initialNote;
    if (slugChanged || (remoteChanged && !saving)) {
      prevSlugRef.current = challengeSlug;
      lastLoadedRawRef.current = initialNote;
      const parsed = parseNotesPayload(initialNote);
      setScratchpad(parsed.scratchpad);
      setItems(parsed.items);
      if (slugChanged) {
        setNewAttachments([]);
        setShowAdd(false);
        setSavedAt(null);
        setError(null);
      }
    }
  }, [challengeSlug, initialNote, saving]);

  const persistAll = async (nextScratch: string, nextItems: NoteEntry[]) => {
    setSaving(true);
    setError(null);
    try {
      const serialized = serializeNotesPayload({ scratchpad: nextScratch, items: nextItems });
      await api.saveChallengeNote(challengeSlug, serialized);
      lastLoadedRawRef.current = serialized;
      setSavedAt(new Date().toLocaleTimeString());
      onSaved?.(serialized);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save note.');
    } finally {
      setSaving(false);
    }
  };

  const handleUploadPdf = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPdfBusy(true);
    setError(null);
    try {
      const uploaded = await api.uploadNotePdf(file);
      setNewAttachments((prev) => [
        ...prev,
        {
          id: uploaded.id,
          filename: uploaded.filename,
          sizeBytes: uploaded.sizeBytes,
          pageCount: uploaded.pageCount,
        },
      ]);
      setShowAdd(true);
      if (!newTitle.trim()) setNewTitle(uploaded.filename.replace(/\.pdf$/i, ''));
      if (!newBody.trim() && uploaded.extractedText?.trim()) setNewBody(uploaded.extractedText.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PDF upload failed.');
    } finally {
      setPdfBusy(false);
    }
  };

  const handleExportPdf = async () => {
    setPdfBusy(true);
    setError(null);
    try {
      const blob = await api.exportNotesPdfBlob({
        title: challengeSlug,
        notes: items,
        scratchpad,
      });
      triggerBlobDownload(blob, `${challengeSlug}_notes.pdf`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to export PDF.');
    } finally {
      setPdfBusy(false);
    }
  };

  const handleAddEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() && !newBody.trim() && newAttachments.length === 0) return;
    const entry = createNoteEntry({
      title: newTitle || newAttachments[0]?.filename.replace(/\.pdf$/i, '') || 'Problem Note',
      tag: 'RTL Edge Case',
      body: newBody,
      attachments: newAttachments,
    });
    const nextItems = [entry, ...items];
    setItems(nextItems);
    setNewTitle('');
    setNewBody('');
    setNewAttachments([]);
    setShowAdd(false);
    await persistAll(scratchpad, nextItems);
  };

  const handleDeleteEntry = async (id: string) => {
    const target = items.find((n) => n.id === id);
    const nextItems = items.filter((n) => n.id !== id);
    setItems(nextItems);
    await persistAll(scratchpad, nextItems);
    if (target?.attachments?.length) {
      await Promise.allSettled(target.attachments.map((att) => api.deleteNotePdf(att.id)));
    }
  };

  return (
    <div className="space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold text-slate-200 flex items-center gap-1.5">
          <StickyNote className="w-3.5 h-3.5 text-amber-300" /> Personal Problem Notes
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          <input
            ref={pdfInputRef}
            type="file"
            accept="application/pdf,.pdf"
            aria-label="Upload PDF to Challenge Notes"
            onChange={handleUploadPdf}
            className="hidden"
          />
          {savedAt && (
            <span className="text-[11px] text-emerald-300 flex items-center gap-1 font-mono">
              <Check className="w-3 h-3" /> Saved {savedAt}
            </span>
          )}
          <button
            type="button"
            disabled={pdfBusy}
            onClick={handleExportPdf}
            title="Export notes to PDF"
            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#263042] text-slate-300 hover:border-cyan-500/40 disabled:opacity-50"
          >
            <Download className="w-3 h-3 text-cyan-300" /> Export PDF
          </button>
          <button
            type="button"
            disabled={pdfBusy}
            onClick={() => pdfInputRef.current?.click()}
            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-rose-500/40 bg-rose-500/10 text-rose-200 font-semibold hover:bg-rose-500/20 disabled:opacity-50"
          >
            <FilePlus2 className="w-3 h-3" /> + Add PDF
          </button>
          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-amber-500/40 bg-amber-500/10 text-amber-200 font-semibold hover:bg-amber-500/20"
          >
            <Plus className="w-3 h-3" /> Add Note
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => persistAll(scratchpad, items)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-cyan-500 text-slate-950 font-semibold hover:bg-cyan-400 disabled:opacity-50"
          >
            <Save className="w-3 h-3" /> {saving ? 'Saving...' : 'Save Note'}
          </button>
        </div>
      </div>

      {(error || pdfActionErr) && (
        <div className="p-2 rounded border border-rose-500/40 bg-rose-500/10 text-rose-200">
          {error || pdfActionErr}
        </div>
      )}

      {showAdd && (
        <form onSubmit={handleAddEntry} className="p-2.5 rounded border border-amber-500/40 bg-[#0d1117] space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-amber-200">Add Structured Note</span>
            <button type="button" onClick={() => setShowAdd(false)} className="text-slate-400 hover:text-slate-200">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <input
            type="text"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Note title (e.g. Async reset corner case)"
            className="w-full px-2.5 py-1 rounded bg-[#111827] border border-[#263042] text-xs text-slate-100 focus:outline-none focus:border-cyan-500"
          />
          <textarea
            value={newBody}
            onChange={(e) => setNewBody(e.target.value)}
            rows={2}
            placeholder="Describe key RTL trick, FSM transitions, or bug fix..."
            className="w-full px-2.5 py-1.5 rounded bg-[#111827] border border-[#263042] text-xs text-slate-200 focus:outline-none focus:border-cyan-500"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              disabled={pdfBusy}
              onClick={() => pdfInputRef.current?.click()}
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-rose-500/40 bg-rose-500/10 text-[11px] text-rose-200 hover:bg-rose-500/20 disabled:opacity-50"
            >
              <FileUp className="w-3 h-3" /> {pdfBusy ? 'Uploading...' : 'Attach PDF'}
            </button>
            <button
              type="submit"
              disabled={saving || (!newTitle.trim() && !newBody.trim() && newAttachments.length === 0)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-amber-400 text-slate-950 font-semibold hover:bg-amber-300 disabled:opacity-50"
            >
              <Check className="w-3 h-3" /> Save Added Note
            </button>
          </div>
          {newAttachments.length > 0 && (
            <PdfAttachmentList
              attachments={newAttachments}
              busyId={busyId}
              onPreview={openPreview}
              onDownload={downloadAttachment}
              onRemove={(attId) => setNewAttachments((prev) => prev.filter((a) => a.id !== attId))}
            />
          )}
        </form>
      )}

      {items.length > 0 && (
        <div className="space-y-1.5">
          {items.map((item) => (
            <div key={item.id} className="p-2.5 rounded border border-[#263042] bg-[#0d1117] space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-amber-200">{item.title}</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => navigator.clipboard?.writeText(`${item.title}\n${item.body}`)}
                    title="Copy note"
                    className="p-0.5 text-slate-400 hover:text-cyan-300"
                  >
                    <Copy className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteEntry(item.id)}
                    title="Delete note"
                    className="p-0.5 text-slate-400 hover:text-rose-300"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
              {item.body && <div className="text-slate-300 whitespace-pre-wrap">{item.body}</div>}
              {item.attachments && item.attachments.length > 0 && (
                <PdfAttachmentList
                  attachments={item.attachments}
                  busyId={busyId}
                  onPreview={openPreview}
                  onDownload={downloadAttachment}
                />
              )}
            </div>
          ))}
        </div>
      )}

      <textarea
        aria-label="Personal Problem Notes"
        value={scratchpad}
        onChange={(e) => setScratchpad(e.target.value)}
        rows={6}
        placeholder="Jot down state diagrams, Boolean equations, edge cases, or interview takeaways for this problem..."
        className="w-full p-3 rounded bg-[#0d1117] border border-[#263042] text-xs text-slate-200 focus:outline-none focus:border-cyan-500 leading-relaxed"
      />
      {previewModal}
    </div>
  );
};

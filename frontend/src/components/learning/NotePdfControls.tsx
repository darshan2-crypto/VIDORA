import React, { useEffect, useState } from 'react';
import { Download, ExternalLink, Eye, FileText, X } from 'lucide-react';
import { api } from '@/services/api';
import type { NoteAttachment } from '@/utils/notesStorage';

export function formatPdfBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function usePdfPreview() {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewTitle, setPreviewTitle] = useState<string>('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pdfActionErr, setPdfActionErr] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const openPreview = async (att: NoteAttachment) => {
    setBusyId(att.id);
    setPdfActionErr(null);
    try {
      const blob = await api.fetchNotePdfBlob(att.id);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      const url = URL.createObjectURL(blob);
      setPreviewTitle(att.filename);
      setPreviewUrl(url);
    } catch (err) {
      setPdfActionErr(err instanceof Error ? err.message : 'Unable to preview PDF attachment.');
    } finally {
      setBusyId(null);
    }
  };

  const downloadAttachment = async (att: NoteAttachment) => {
    setBusyId(att.id);
    setPdfActionErr(null);
    try {
      const blob = await api.fetchNotePdfBlob(att.id);
      triggerBlobDownload(blob, att.filename);
    } catch (err) {
      setPdfActionErr(err instanceof Error ? err.message : 'Unable to download PDF attachment.');
    } finally {
      setBusyId(null);
    }
  };

  const closePreview = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setPreviewTitle('');
  };

  const previewModal = previewUrl ? (
    <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
      <div className="w-full max-w-4xl h-[85vh] rounded-lg border border-[#263042] bg-[#0d1117] flex flex-col overflow-hidden">
        <div className="px-4 py-2.5 border-b border-[#263042] bg-[#161b22] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-100 truncate">
            <FileText className="w-4 h-4 text-rose-300 shrink-0" />
            <span className="truncate">{previewTitle}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => window.open(previewUrl, '_blank', 'noopener,noreferrer')}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#263042] text-xs text-cyan-300 hover:text-cyan-200"
            >
              <ExternalLink className="w-3.5 h-3.5" /> Open Tab
            </button>
            <button
              type="button"
              onClick={async () => {
                const res = await fetch(previewUrl);
                const blob = await res.blob();
                triggerBlobDownload(blob, previewTitle || 'study_note.pdf');
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#263042] text-xs text-emerald-300 hover:text-emerald-200"
            >
              <Download className="w-3.5 h-3.5" /> Download
            </button>
            <button
              type="button"
              onClick={closePreview}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#263042] text-xs text-slate-300 hover:text-white"
            >
              <X className="w-3.5 h-3.5" /> Close Preview
            </button>
          </div>
        </div>
        <iframe
          src={previewUrl}
          title={`PDF Preview - ${previewTitle}`}
          className="w-full flex-1 bg-white"
        />
      </div>
    </div>
  ) : null;

  return { previewModal, openPreview, downloadAttachment, busyId, pdfActionErr };
}

interface PdfAttachmentListProps {
  attachments: NoteAttachment[];
  busyId?: string | null;
  onPreview: (att: NoteAttachment) => void;
  onDownload: (att: NoteAttachment) => void;
  onRemove?: (id: string) => void;
}

export const PdfAttachmentList: React.FC<PdfAttachmentListProps> = ({
  attachments,
  busyId = null,
  onPreview,
  onDownload,
  onRemove,
}) => {
  if (!attachments || attachments.length === 0) return null;

  return (
    <div className="flex flex-wrap gap-1.5">
      {attachments.map((att) => (
        <div
          key={att.id}
          className="inline-flex items-center gap-2 px-2.5 py-1 rounded border border-cyan-500/30 bg-[#111827] text-[11px] text-slate-200"
        >
          <FileText className="w-3.5 h-3.5 text-rose-300 shrink-0" />
          <span className="font-mono text-cyan-200 max-w-[180px] truncate">{att.filename}</span>
          <span className="text-[10px] text-slate-400">
            ({formatPdfBytes(att.sizeBytes)}
            {att.pageCount ? ` • ${att.pageCount}p` : ''})
          </span>
          <button
            type="button"
            disabled={busyId === att.id}
            onClick={() => onPreview(att)}
            title="Preview PDF"
            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-[#263042] text-[10px] text-cyan-300 hover:bg-[#161b22] disabled:opacity-50"
          >
            <Eye className="w-3 h-3" /> Preview
          </button>
          <button
            type="button"
            disabled={busyId === att.id}
            onClick={() => onDownload(att)}
            title="Download PDF"
            className="p-0.5 text-slate-300 hover:text-emerald-300 disabled:opacity-50"
          >
            <Download className="w-3 h-3" />
          </button>
          {onRemove && (
            <button
              type="button"
              onClick={() => onRemove(att.id)}
              title="Remove PDF attachment"
              className="p-0.5 text-slate-400 hover:text-rose-300"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      ))}
    </div>
  );
};

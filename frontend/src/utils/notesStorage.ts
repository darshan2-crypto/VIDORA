export interface NoteAttachment {
  id: string;
  filename: string;
  sizeBytes: number;
  pageCount?: number;
}

export interface NoteEntry {
  id: string;
  title: string;
  tag: string;
  body: string;
  code?: string;
  attachments?: NoteAttachment[];
  createdAt: string;
}

export interface ParsedNotesPayload {
  scratchpad: string;
  items: NoteEntry[];
}

export function parseNotesPayload(raw: string | null | undefined): ParsedNotesPayload {
  const txt = (raw || '').trim();
  if (!txt) {
    return { scratchpad: '', items: [] };
  }
  if (txt.startsWith('{')) {
    try {
      const parsed = JSON.parse(txt) as { v?: number; scratchpad?: unknown; items?: unknown };
      if (parsed && parsed.v === 2 && Array.isArray(parsed.items)) {
        const items: NoteEntry[] = parsed.items
          .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
          .map((x) => {
            const rawAtts = Array.isArray(x.attachments) ? x.attachments : [];
            const attachments: NoteAttachment[] = rawAtts
              .filter((a): a is Record<string, unknown> => Boolean(a && typeof a === 'object' && a.id))
              .map((a) => ({
                id: String(a.id),
                filename: String(a.filename || 'attachment.pdf'),
                sizeBytes: Number(a.sizeBytes || 0),
                pageCount: a.pageCount ? Number(a.pageCount) : undefined,
              }));
            return {
              id: String(x.id || `note_${Math.random().toString(36).slice(2, 9)}`),
              title: String(x.title || 'Untitled Note'),
              tag: String(x.tag || 'General'),
              body: String(x.body || ''),
              code: x.code ? String(x.code) : undefined,
              attachments: attachments.length > 0 ? attachments : undefined,
              createdAt: String(x.createdAt || new Date().toISOString()),
            };
          });
        return {
          scratchpad: typeof parsed.scratchpad === 'string' ? parsed.scratchpad : '',
          items,
        };
      }
    } catch {
      // Fall back to treating legacy text as scratchpad
    }
  }
  return { scratchpad: raw || '', items: [] };
}

export function serializeNotesPayload(payload: ParsedNotesPayload): string {
  const scratchpad = payload.scratchpad || '';
  const items = payload.items || [];
  if (items.length === 0) {
    return scratchpad;
  }
  return JSON.stringify({ v: 2, scratchpad, items });
}

export function createNoteEntry(params: {
  title: string;
  tag?: string;
  body: string;
  code?: string;
  attachments?: NoteAttachment[];
}): NoteEntry {
  return {
    id: `note_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    title: params.title.trim() || 'Study Note',
    tag: (params.tag || 'Concept').trim(),
    body: params.body.trim(),
    code: params.code?.trim() || undefined,
    attachments: params.attachments && params.attachments.length > 0 ? params.attachments : undefined,
    createdAt: new Date().toISOString(),
  };
}

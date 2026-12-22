export interface EditableSampleCase {
  id: number;
  label: string;
  inputs: Record<string, string>;
  expected: Record<string, string>;
}

function parseKvAssignments(str: string): Record<string, string> | null {
  const res: Record<string, string> = {};
  const parts = str.split(',').map((s) => s.trim()).filter(Boolean);
  if (parts.length === 0) return null;
  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) return null;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (!/^[a-zA-Z_]\w*$/.test(key) || !/^(?:\d+'[bdhoBDHO][0-9a-fA-FxXzZ_]+|\d+)$/.test(val)) {
      return null;
    }
    res[key] = val;
  }
  return Object.keys(res).length > 0 ? res : null;
}

export function extractEditableSampleCases(
  starterCode: string,
  examples?: Array<{ input: string; output: string }>,
): EditableSampleCase[] {
  // Combinational single-vector cases only (modules without clock input)
  if (!examples || examples.length === 0 || /\bclk\b|\bclock\b/i.test(starterCode)) {
    return [];
  }
  const cases: EditableSampleCase[] = [];
  examples.forEach((ex, i) => {
    const inputs = parseKvAssignments(ex.input);
    const expected = parseKvAssignments(ex.output);
    if (inputs) {
      cases.push({
        id: i + 1,
        label: `Case ${i + 1}`,
        inputs,
        expected: expected || {},
      });
    }
  });
  return cases;
}

export function formatVerilogSource(code: string): string {
  const lines = code.split(/\r?\n/);
  const out: string[] = [];
  let indent = 0;

  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed) {
      out.push('');
      continue;
    }
    const codeOnly = trimmed.replace(/\/\/.*$/, '').trim();
    if (/^(endmodule|endcase|end)\b/.test(codeOnly) || /^\)\s*;/.test(codeOnly)) {
      indent = Math.max(0, indent - 1);
    }
    out.push(`${'    '.repeat(indent)}${trimmed}`);
    const begins = (codeOnly.match(/\b(begin|case|casex|casez)\b/g) || []).length;
    const ends = (codeOnly.match(/\b(end|endcase)\b/g) || []).length;
    if (/^module\b/.test(codeOnly) && !/\bendmodule\b/.test(codeOnly)) {
      indent += 1;
    } else if (begins > ends && !/^end\b/.test(codeOnly)) {
      indent += begins - ends;
    }
  }
  return `${out.join('\n').trimEnd()}\n`;
}

export function formatElapsedTime(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

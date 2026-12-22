import type { WaveformData, WaveformSignal, WaveformTransition } from '@/types';

function normalizeVector(raw: string, width: number): string {
  let val = raw.trim().toLowerCase();
  if (width <= 1) {
    if (val === '0' || val === '1' || val === 'x' || val === 'z') return val;
    return val.slice(-1) || 'x';
  }
  if (val.length < width) {
    const pad = val[0] === 'x' || val[0] === 'z' ? val[0] : '0';
    val = pad.repeat(width - val.length) + val;
  } else if (val.length > width) {
    val = val.slice(-width);
  }
  return val;
}

export function parseVcdClient(vcdText: string, maxTransitionsPerSignal = 50000): WaveformData {
  let timescale = '1ns';
  let date = '';
  let version = '';
  const scopeStack: string[] = [];
  const signalsById = new Map<string, WaveformSignal>();
  const orderedSignals: WaveformSignal[] = [];

  let currentTime = 0;
  let endTime = 0;
  let truncated = false;
  let inHeader = true;

  const lines = vcdText.split(/\r?\n/);
  let idx = 0;

  const readBlock = (start: number): [string, number] => {
    const buf: string[] = [];
    let i = start;
    while (i < lines.length) {
      buf.push(lines[i]);
      if (lines[i].includes('$end')) return [buf.join(' '), i + 1];
      i++;
    }
    return [buf.join(' '), i];
  };

  while (idx < lines.length && inHeader) {
    const line = lines[idx].trim();
    if (!line) {
      idx++;
      continue;
    }
    if (line.startsWith('$timescale')) {
      const [block, next] = readBlock(idx);
      idx = next;
      const m = block.match(/\$timescale\s+(.*?)\s+\$end/);
      if (m) timescale = m[1].replace(/\s+/g, '');
    } else if (line.startsWith('$date')) {
      const [block, next] = readBlock(idx);
      idx = next;
      const m = block.match(/\$date\s+(.*?)\s+\$end/);
      if (m) date = m[1].trim();
    } else if (line.startsWith('$version')) {
      const [block, next] = readBlock(idx);
      idx = next;
      const m = block.match(/\$version\s+(.*?)\s+\$end/);
      if (m) version = m[1].trim();
    } else if (line.startsWith('$scope')) {
      const [block, next] = readBlock(idx);
      idx = next;
      const m = block.match(/\$scope\s+\S+\s+(\S+)\s+\$end/);
      if (m) scopeStack.push(m[1]);
    } else if (line.startsWith('$upscope')) {
      const [, next] = readBlock(idx);
      idx = next;
      scopeStack.pop();
    } else if (line.startsWith('$var')) {
      const [block, next] = readBlock(idx);
      idx = next;
      const m = block.match(/\$var\s+(\S+)\s+(\d+)\s+(\S+)\s+(.+?)\s+\$end/);
      if (m) {
        const varType = m[1];
        const width = Math.max(1, parseInt(m[2], 10));
        const vcdId = m[3];
        let name = m[4].trim();
        let msb: number | null = null;
        let lsb: number | null = null;
        const rangeM = name.match(/\[(\d+):(\d+)\]$/);
        if (rangeM) {
          msb = parseInt(rangeM[1], 10);
          lsb = parseInt(rangeM[2], 10);
          name = name.slice(0, rangeM.index).trim();
        } else {
          const bitM = name.match(/\[(\d+)\]$/);
          if (bitM) {
            msb = parseInt(bitM[1], 10);
            lsb = msb;
            name = name.slice(0, bitM.index).trim();
          }
        }
        const scope = scopeStack.join('.');
        const fullName = scope ? `${scope}.${name}` : name;
        if (!signalsById.has(vcdId)) {
          const sig: WaveformSignal = {
            id: `${fullName}__${vcdId}`,
            vcdId,
            name,
            scope,
            fullName,
            width,
            type: varType,
            msb,
            lsb,
            transitions: [],
          };
          signalsById.set(vcdId, sig);
          orderedSignals.push(sig);
        }
      }
    } else if (line.startsWith('$enddefinitions')) {
      const [, next] = readBlock(idx);
      idx = next;
      inHeader = false;
    } else if (line.startsWith('$comment')) {
      const [, next] = readBlock(idx);
      idx = next;
    } else {
      idx++;
    }
  }

  const pushTransition = (sig: WaveformSignal, time: number, value: string) => {
    const tr: WaveformTransition[] = sig.transitions;
    if (tr.length >= maxTransitionsPerSignal) {
      truncated = true;
      return;
    }
    const last = tr[tr.length - 1];
    if (last && last.time === time) {
      last.value = value;
    } else if (!last || last.value !== value) {
      tr.push({ time, value });
    }
  };

  while (idx < lines.length) {
    const raw = lines[idx++].trim();
    if (!raw) continue;
    if (raw.startsWith('#')) {
      const t = parseInt(raw.slice(1).trim(), 10);
      if (!Number.isNaN(t)) {
        currentTime = t;
        if (t > endTime) endTime = t;
      }
      continue;
    }
    if (raw.startsWith('$')) {
      if (raw.startsWith('$comment')) {
        while (idx < lines.length && !lines[idx].includes('$end')) idx++;
        idx++;
      }
      continue;
    }
    const ch = raw[0];
    if (ch === '0' || ch === '1' || ch === 'x' || ch === 'X' || ch === 'z' || ch === 'Z') {
      const sig = signalsById.get(raw.slice(1).trim());
      if (sig) pushTransition(sig, currentTime, ch.toLowerCase());
    } else if (ch === 'b' || ch === 'B') {
      const parts = raw.slice(1).trim().split(/\s+/);
      if (parts.length >= 2) {
        const sig = signalsById.get(parts[1]);
        if (sig) pushTransition(sig, currentTime, normalizeVector(parts[0], sig.width));
      }
    } else if (ch === 'r' || ch === 'R') {
      const parts = raw.slice(1).trim().split(/\s+/);
      if (parts.length >= 2) {
        const sig = signalsById.get(parts[1]);
        if (sig) pushTransition(sig, currentTime, parts[0]);
      }
    }
  }

  return {
    timescale,
    date,
    version,
    startTime: 0,
    endTime,
    truncated,
    signals: orderedSignals,
  };
}

export function valueAtTime(transitions: WaveformTransition[], time: number): string {
  if (!transitions.length) return 'x';
  let lo = 0;
  let hi = transitions.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (transitions[mid].time <= time) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans >= 0 ? transitions[ans].value : 'x';
}

export function formatBusValue(binVal: string, radix: 'bin' | 'hex' | 'dec'): string {
  const clean = binVal.toLowerCase();
  if (radix === 'bin') return clean;
  if (clean.includes('x') || clean.includes('z')) {
    if (clean.split('').every((c) => c === 'x')) return 'X';
    if (clean.split('').every((c) => c === 'z')) return 'Z';
    return clean;
  }
  const num = parseInt(clean, 2);
  if (Number.isNaN(num)) return clean;
  if (radix === 'hex') return `0x${num.toString(16).toUpperCase()}`;
  return num.toString(10);
}

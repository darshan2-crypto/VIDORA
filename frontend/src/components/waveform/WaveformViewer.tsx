import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  Maximize2,
  Search,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { formatBusValue, valueAtTime } from '@/engines/waveform/vcdParser';
import { api } from '@/services/api';
import type { WaveformData, WaveformSignal } from '@/types';

interface WaveformViewerProps {
  waveform: WaveformData | null;
  simulationId?: string | null;
  heightClass?: string;
}

type Radix = 'hex' | 'bin' | 'dec';

interface DisplayRow {
  rowKey: string;
  signal: WaveformSignal;
  isBitSlice: boolean;
  bitIndex?: number;
  label: string;
}

export const WaveformViewer: React.FC<WaveformViewerProps> = ({
  waveform,
  simulationId = null,
  heightClass = 'h-72',
}) => {
  const [zoom, setZoom] = useState(1);
  const [radix, setRadix] = useState<Radix>('hex');
  const [search, setSearch] = useState('');
  const [hiddenIds, setHiddenIds] = useState<Record<string, boolean>>({});
  const [expandedBuses, setExpandedBuses] = useState<Record<string, boolean>>({});
  const [selectedRowKey, setSelectedRowKey] = useState<string | null>(null);
  const [cursorTime, setCursorTime] = useState<number>(0);
  const [scrubbing, setScrubbing] = useState(false);
  const [downloadErr, setDownloadErr] = useState<string | null>(null);
  const leftTableRef = useRef<HTMLDivElement>(null);
  const timelineRef = useRef<HTMLDivElement>(null);
  const syncingScrollRef = useRef(false);

  const signals = waveform?.signals ?? [];
  const endTime = Math.max(1, waveform?.endTime ?? 10);
  const baseWidthPx = 720;
  const canvasWidth = Math.max(480, Math.round(baseWidthPx * zoom));

  useEffect(() => {
    setCursorTime(0);
    setDownloadErr(null);
  }, [waveform]);

  const handleLeftScroll = () => {
    if (syncingScrollRef.current || !leftTableRef.current || !timelineRef.current) return;
    syncingScrollRef.current = true;
    timelineRef.current.scrollTop = leftTableRef.current.scrollTop;
    requestAnimationFrame(() => {
      syncingScrollRef.current = false;
    });
  };

  const handleTimelineScroll = () => {
    if (syncingScrollRef.current || !leftTableRef.current || !timelineRef.current) return;
    syncingScrollRef.current = true;
    leftTableRef.current.scrollTop = timelineRef.current.scrollTop;
    requestAnimationFrame(() => {
      syncingScrollRef.current = false;
    });
  };

  const visibleSignals = useMemo(() => {
    const q = search.trim().toLowerCase();
    return signals.filter((s) => {
      if (hiddenIds[s.id]) return false;
      if (q && !s.fullName.toLowerCase().includes(q) && !s.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [signals, hiddenIds, search]);

  const rows: DisplayRow[] = useMemo(() => {
    const list: DisplayRow[] = [];
    for (const s of visibleSignals) {
      const msb = s.msb ?? s.width - 1;
      const lsb = s.lsb ?? 0;
      list.push({
        rowKey: s.id,
        signal: s,
        isBitSlice: false,
        label: s.width > 1 ? `${s.name}[${msb}:${lsb}]` : s.name,
      });
      if (s.width > 1 && expandedBuses[s.id]) {
        const descending = msb >= lsb;
        for (let offset = 0; offset < s.width; offset++) {
          const bitNum = descending ? msb - offset : msb + offset;
          const bitTransitions = s.transitions.map((tr) => {
            const rawLower = tr.value.toLowerCase();
            const padChar = rawLower.startsWith('x') ? 'x' : rawLower.startsWith('z') ? 'z' : '0';
            const norm = rawLower.padStart(s.width, padChar);
            return { time: tr.time, value: norm[offset] || 'x' };
          });
          list.push({
            rowKey: `${s.id}__bit_${bitNum}`,
            signal: { ...s, id: `${s.id}__bit_${bitNum}`, width: 1, transitions: bitTransitions },
            isBitSlice: true,
            bitIndex: bitNum,
            label: `${s.name}[${bitNum}]`,
          });
        }
      }
    }
    return list;
  }, [visibleSignals, expandedBuses]);

  const xOfTime = (t: number) => (t / endTime) * canvasWidth;

  const updateCursorFromClientX = (svgEl: SVGSVGElement, clientX: number) => {
    const rect = svgEl.getBoundingClientRect();
    const px = Math.max(0, Math.min(canvasWidth, clientX - rect.left));
    const t = Math.round((px / canvasWidth) * endTime);
    setCursorTime(t);
  };

  const handleTimelineMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    setScrubbing(true);
    updateCursorFromClientX(e.currentTarget, e.clientX);
  };

  const handleTimelineMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!scrubbing) return;
    updateCursorFromClientX(e.currentTarget, e.clientX);
  };

  const exportJson = () => {
    if (!waveform) return;
    const blob = new Blob([JSON.stringify(waveform, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'waveform.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportCsv = () => {
    if (!waveform) return;
    const times = Array.from(
      new Set(waveform.signals.flatMap((s) => s.transitions.map((tr) => tr.time))),
    ).sort((a, b) => a - b);
    const header = ['time', ...waveform.signals.map((s) => s.fullName)].join(',');
    const body = times.map((t) =>
      [t, ...waveform.signals.map((s) => valueAtTime(s.transitions, t))].join(','),
    );
    const blob = new Blob([[header, ...body].join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'waveform.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!waveform || waveform.signals.length === 0) {
    return (
      <div className={`${heightClass} flex flex-col items-center justify-center bg-[#0b0f16] text-slate-400 text-xs p-4 border-t border-[#263042]`}>
        <p className="font-medium text-slate-300 mb-1">No Waveform Data Loaded</p>
        <p className="text-slate-500 text-center max-w-md">
          Run an HDL simulation (with <code className="text-cyan-300">$dumpfile</code> / <code className="text-cyan-300">$dumpvars</code>) or run the Visual Circuit Simulator to inspect live digital signal waveforms.
        </p>
      </div>
    );
  }

  const rowHeight = 32;
  const headerHeight = 26;
  const svgHeight = Math.max(120, rows.length * rowHeight + headerHeight);
  const tickCount = Math.min(12, Math.max(4, Math.floor(canvasWidth / 90)));
  const tickStep = Math.max(1, Math.round(endTime / tickCount));

  return (
    <div className={`flex flex-col bg-[#0b0f16] border-t border-[#263042] ${heightClass}`}>
      {/* Waveform Toolbar */}
      <div className="min-h-9 shrink-0 px-2.5 py-1.5 border-b border-[#263042] bg-[#111827] flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter signals..."
              aria-label="Filter signals"
              className="pl-7 pr-2 py-1 w-36 bg-[#0d1117] border border-[#263042] rounded text-xs text-slate-200 focus:outline-none focus:border-cyan-500"
            />
          </div>
          <span className="font-mono text-[11px] text-slate-400">
            Scale: <span className="text-cyan-300">{waveform.timescale}</span> | Cursor:{' '}
            <span className="text-amber-300">{cursorTime}</span> / {endTime}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="flex items-center rounded border border-[#263042] overflow-hidden">
            {(['hex', 'bin', 'dec'] as Radix[]).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRadix(r)}
                className={`px-2 py-0.5 uppercase text-[11px] font-mono ${
                  radix === r ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {r}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.5, Number((z / 1.4).toFixed(2))))}
            title="Zoom Out"
            className="p-1 rounded border border-[#263042] text-slate-300 hover:text-cyan-300"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            title="Fit Waveform"
            className="p-1 rounded border border-[#263042] text-slate-300 hover:text-cyan-300"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(8, Number((z * 1.4).toFixed(2))))}
            title="Zoom In"
            className="p-1 rounded border border-[#263042] text-slate-300 hover:text-cyan-300"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>

          {Object.values(hiddenIds).some(Boolean) && (
            <button
              type="button"
              onClick={() => setHiddenIds({})}
              className="px-2 py-0.5 rounded border border-[#263042] text-[11px] text-cyan-300 hover:bg-[#1c2432]"
            >
              Show All
            </button>
          )}

          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#263042] text-[11px] text-slate-300 hover:text-cyan-300"
          >
            <Download className="w-3 h-3" /> CSV
          </button>
          <button
            type="button"
            onClick={exportJson}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#263042] text-[11px] text-slate-300 hover:text-cyan-300"
          >
            <Download className="w-3 h-3" /> JSON
          </button>
          {simulationId && (
            <button
              type="button"
              onClick={async () => {
                setDownloadErr(null);
                try {
                  await api.downloadSimulationVcd(simulationId);
                } catch (err) {
                  setDownloadErr(err instanceof Error ? err.message : 'VCD download failed');
                }
              }}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-cyan-500/40 text-[11px] text-cyan-300 hover:bg-cyan-500/15"
            >
              <Download className="w-3 h-3" /> VCD
            </button>
          )}
        </div>
      </div>

      {downloadErr && (
        <div className="px-2.5 py-1 bg-rose-500/10 border-b border-rose-500/30 text-[11px] text-rose-200">
          {downloadErr}
        </div>
      )}

      {/* Main Split: Signal List + Cursor Values | SVG Waveform Canvas */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Left Signal Hierarchy & Value Table */}
        <div
          ref={leftTableRef}
          onScroll={handleLeftScroll}
          className="w-56 sm:w-72 shrink-0 border-r border-[#263042] bg-[#111827] overflow-y-auto select-none"
        >
          <div
            style={{ height: headerHeight }}
            className="px-2.5 border-b border-[#263042] flex items-center justify-between text-[11px] font-mono text-slate-400 sticky top-0 bg-[#111827] z-10"
          >
            <span>Signal</span>
            <span>@ {cursorTime}</span>
          </div>

          {rows.map((row) => {
            const valAtCursor = valueAtTime(row.signal.transitions, cursorTime);
            const formattedVal =
              row.signal.width > 1 ? formatBusValue(valAtCursor, radix) : valAtCursor.toUpperCase();
            const isSelected = selectedRowKey === row.rowKey;
            return (
              <div
                key={row.rowKey}
                role="button"
                tabIndex={0}
                onClick={() => setSelectedRowKey(row.rowKey)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelectedRowKey(row.rowKey);
                  }
                }}
                style={{ height: rowHeight }}
                className={`px-2 border-b border-[#1c2432] flex items-center justify-between gap-1.5 text-xs cursor-pointer ${
                  isSelected ? 'bg-cyan-500/15' : 'hover:bg-[#161b22]'
                }`}
              >
                <div className={`flex items-center gap-1 min-w-0 ${row.isBitSlice ? 'pl-5' : ''}`}>
                  {!row.isBitSlice && row.signal.width > 1 ? (
                    <button
                      type="button"
                      aria-label={`Toggle bus ${row.signal.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setExpandedBuses((prev) => ({ ...prev, [row.signal.id]: !prev[row.signal.id] }));
                      }}
                      className="text-slate-400 hover:text-cyan-300"
                    >
                      {expandedBuses[row.signal.id] ? (
                        <ChevronDown className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5" />
                      )}
                    </button>
                  ) : (
                    <span className="w-3.5" />
                  )}

                  <span className="truncate font-mono text-[11px] text-slate-200" title={row.signal.fullName}>
                    {row.label}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <span
                    className={`font-mono text-[11px] px-1.5 py-0.2 rounded ${
                      valAtCursor.includes('x')
                        ? 'text-rose-300 bg-rose-500/10'
                        : valAtCursor.includes('z')
                          ? 'text-amber-300 bg-amber-500/10'
                          : 'text-emerald-300 bg-emerald-500/10'
                    }`}
                  >
                    {formattedVal}
                  </span>
                  {!row.isBitSlice && (
                    <button
                      type="button"
                      title="Hide signal"
                      onClick={(e) => {
                        e.stopPropagation();
                        setHiddenIds((prev) => ({ ...prev, [row.signal.id]: true }));
                      }}
                      className="text-slate-500 hover:text-slate-200"
                    >
                      <EyeOff className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Right Scrollable Waveform Timeline */}
        <div ref={timelineRef} onScroll={handleTimelineScroll} className="flex-1 overflow-auto bg-[#0b0f16] relative">
          <svg
            width={canvasWidth}
            height={svgHeight}
            onMouseDown={handleTimelineMouseDown}
            onMouseMove={handleTimelineMouseMove}
            onMouseUp={() => setScrubbing(false)}
            onMouseLeave={() => setScrubbing(false)}
            className="block cursor-crosshair select-none"
          >
            {/* Time ruler header */}
            <rect x={0} y={0} width={canvasWidth} height={headerHeight} fill="#111827" />
            <line x1={0} y1={headerHeight} x2={canvasWidth} y2={headerHeight} stroke="#263042" strokeWidth={1} />
            {Array.from({ length: Math.floor(endTime / tickStep) + 1 }).map((_, idx) => {
              const t = idx * tickStep;
              const x = xOfTime(t);
              return (
                <g key={t}>
                  <line x1={x} y1={headerHeight - 6} x2={x} y2={svgHeight} stroke="#1c2432" strokeWidth={1} />
                  <text x={x + 3} y={16} fill="#94a3b8" fontSize={10} fontFamily="JetBrains Mono, monospace">
                    {t}
                  </text>
                </g>
              );
            })}

            {/* Signal waveform tracks */}
            {rows.map((row, rowIdx) => {
              const yTop = headerHeight + rowIdx * rowHeight;
              const yHigh = yTop + 6;
              const yMid = yTop + rowHeight / 2;
              const yLow = yTop + rowHeight - 6;
              const trs = row.signal.transitions;
              const isSelected = selectedRowKey === row.rowKey;

              return (
                <g key={row.rowKey}>
                  <rect
                    x={0}
                    y={yTop}
                    width={canvasWidth}
                    height={rowHeight}
                    fill={isSelected ? 'rgba(34,211,238,0.06)' : 'transparent'}
                  />
                  <line x1={0} y1={yTop + rowHeight} x2={canvasWidth} y2={yTop + rowHeight} stroke="#161b22" />

                  {trs.map((seg, i) => {
                    const t0 = seg.time;
                    const t1 = i + 1 < trs.length ? trs[i + 1].time : endTime;
                    const x0 = xOfTime(t0);
                    const x1 = Math.max(x0 + 1, xOfTime(t1));
                    const val = seg.value.toLowerCase();

                    if (row.signal.width === 1) {
                      const y = val === '1' ? yHigh : val === '0' ? yLow : yMid;
                      const stroke =
                        val === '1' ? '#34d399' : val === '0' ? '#22d3ee' : val === 'z' ? '#f59e0b' : '#f43f5e';
                      const prevVal = i > 0 ? trs[i - 1].value.toLowerCase() : null;
                      const prevY =
                        prevVal === '1' ? yHigh : prevVal === '0' ? yLow : prevVal !== null ? yMid : null;
                      return (
                        <g key={`${row.rowKey}-${i}`}>
                          {prevY !== null && prevY !== y && (
                            <line x1={x0} y1={prevY} x2={x0} y2={y} stroke={stroke} strokeWidth={1.5} />
                          )}
                          <line x1={x0} y1={y} x2={x1} y2={y} stroke={stroke} strokeWidth={1.75} />
                        </g>
                      );
                    }

                    // Multi-bit Bus Trapezoid
                    const segW = x1 - x0;
                    const edge = Math.min(4, segW / 4);
                    const points = `${x0},${yMid} ${x0 + edge},${yHigh} ${x1 - edge},${yHigh} ${x1},${yMid} ${x1 - edge},${yLow} ${x0 + edge},${yLow}`;
                    const hasX = val.includes('x');
                    const hasZ = val.includes('z');
                    const stroke = hasX ? '#f43f5e' : hasZ ? '#f59e0b' : '#38bdf8';
                    const fill = hasX
                      ? 'rgba(244,63,94,0.12)'
                      : hasZ
                        ? 'rgba(245,158,11,0.12)'
                        : 'rgba(56,189,248,0.10)';
                    const labelText = formatBusValue(val, radix);
                    return (
                      <g key={`${row.rowKey}-${i}`}>
                        <polygon points={points} fill={fill} stroke={stroke} strokeWidth={1.25} />
                        {segW > 28 && (
                          <text
                            x={x0 + segW / 2}
                            y={yMid + 3.5}
                            textAnchor="middle"
                            fill="#e2e8f0"
                            fontSize={10}
                            fontFamily="JetBrains Mono, monospace"
                          >
                            {labelText}
                          </text>
                        )}
                      </g>
                    );
                  })}
                </g>
              );
            })}

            {/* Time Cursor Line */}
            <line
              x1={xOfTime(cursorTime)}
              y1={0}
              x2={xOfTime(cursorTime)}
              y2={svgHeight}
              stroke="#f59e0b"
              strokeWidth={1.5}
              strokeDasharray="4 2"
            />
          </svg>
        </div>
      </div>

      {/* Hidden signals indicator */}
      {Object.values(hiddenIds).filter(Boolean).length > 0 && (
        <div className="px-2.5 py-1 border-t border-[#263042] bg-[#111827] flex items-center justify-between text-[11px] text-slate-400">
          <span>{Object.values(hiddenIds).filter(Boolean).length} signal(s) hidden</span>
          <button
            type="button"
            onClick={() => setHiddenIds({})}
            className="inline-flex items-center gap-1 text-cyan-300 hover:underline"
          >
            <Eye className="w-3 h-3" /> Restore all
          </button>
        </div>
      )}
    </div>
  );
};

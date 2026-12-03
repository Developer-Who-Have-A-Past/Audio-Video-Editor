'use client';

import { useEffect, useRef, type RefObject } from 'react';
import { editPoints, layout, speedOf, totalDuration, trimClip, updateText, type Project } from '@editor/core';
import type { Imported } from './media.ts';
import type { Selection } from './types.ts';
import { clamp, timecode } from './types.ts';
import { Icon } from './Icon.tsx';

interface Props {
  project: Project;
  media: Map<string, Imported>;
  time: number;
  pps: number;
  playing: boolean;
  selection: Selection;
  tool: 'select' | 'razor';
  snap: boolean;
  marks: { in: number | null; out: number | null };
  peaksRev: number;
  scrollRef: RefObject<HTMLDivElement | null>;
  onSelect: (s: Selection) => void;
  onSeek: (t: number) => void;
  /** Razor tool click: split at this timeline time. */
  onCut: (t: number) => void;
  /** commit=false while dragging, true on release. */
  onChange: (p: Project, commit: boolean) => void;
}

const STEPS = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];

function Wave({ peaks, from, to, rev }: { peaks: Float32Array | null; from: number; to: number; rev: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const w = (c.width = Math.max(1, Math.min(2000, Math.round((to - from) * 40))));
    const h = (c.height = 40);
    const g = c.getContext('2d');
    if (!g) return;
    g.clearRect(0, 0, w, h);
    g.fillStyle = 'rgba(210,255,235,.85)';
    for (let x = 0; x < w; x++) {
      let peak = 0;
      if (peaks) {
        const a = Math.floor((from + (x / w) * (to - from)) * 100);
        const b = Math.max(a + 1, Math.floor((from + ((x + 1) / w) * (to - from)) * 100));
        for (let i = a; i < b && i < peaks.length; i++) if (peaks[i] > peak) peak = peaks[i];
      }
      const bar = Math.max(1, Math.min(1, peak * 1.4) * h);
      g.fillRect(x, (h - bar) / 2, 1, bar);
    }
  }, [peaks, from, to, rev]);
  return <canvas ref={ref} className="ve-wave" />;
}

export function Timeline({ project, media, time, pps, playing, selection, tool, snap, marks, peaksRev, scrollRef, onSelect, onSeek, onCut, onChange }: Props) {
  const placed = layout(project.clips);
  const total = totalDuration(project);
  const textEnd = project.texts.reduce((m, t) => Math.max(m, t.end), 0);
  const width = Math.max((Math.max(total, textEnd) + 10) * pps, 600);
  const innerRef = useRef<HTMLDivElement>(null);

  const timeAt = (clientX: number) => {
    const r = innerRef.current?.getBoundingClientRect();
    return r ? Math.max(0, (clientX - r.left) / pps) : 0;
  };

  // snap to clip edges, titles, marks and the playhead when within 8 px
  const snapT = (t: number, skipText?: string) => {
    if (!snap) return t;
    const pts = [...editPoints(project), time];
    for (const x of project.texts) if (x.id !== skipText) pts.push(x.start, x.end);
    if (marks.in !== null) pts.push(marks.in);
    if (marks.out !== null) pts.push(marks.out);
    let best = t;
    let dist = 8 / pps;
    for (const q of pts) if (Math.abs(q - t) < dist) ((dist = Math.abs(q - t)), (best = q));
    return best;
  };

  // keep the playhead in view during playback
  useEffect(() => {
    const s = scrollRef.current;
    if (!playing || !s) return;
    const x = time * pps;
    if (x > s.scrollLeft + s.clientWidth - 30 || x < s.scrollLeft) s.scrollLeft = Math.max(0, x - 40);
  }, [time, playing, pps, scrollRef]);

  const step = STEPS.find((s) => s * pps >= 70) ?? 600;
  const ticks: number[] = [];
  for (let t = 0; t * pps < width && ticks.length < 400; t += step) ticks.push(t);

  // ---- ruler scrubbing ----
  const scrubbing = useRef(false);
  const rulerDown = (e: React.PointerEvent) => {
    scrubbing.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    onSeek(snapT(timeAt(e.clientX)));
  };
  const rulerMove = (e: React.PointerEvent) => scrubbing.current && onSeek(snapT(timeAt(e.clientX)));
  const rulerUp = () => (scrubbing.current = false);

  // ---- trimming a clip edge ----
  const drag = useRef<{ kind: 'trim' | 'text-move' | 'text-end'; id: string; edge?: 'in' | 'out'; x0: number; base: Project; moved: boolean; last: Project } | null>(null);

  const startTrim = (e: React.PointerEvent, id: string, edge: 'in' | 'out') => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { kind: 'trim', id, edge, x0: e.clientX, base: project, moved: false, last: project };
    onSelect({ type: 'clip', id });
  };
  const startText = (e: React.PointerEvent, id: string, kind: 'text-move' | 'text-end') => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { kind, id, x0: e.clientX, base: project, moved: false, last: project };
    onSelect({ type: 'text', id });
  };
  const dragMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dt = (e.clientX - d.x0) / pps;
    if (Math.abs(e.clientX - d.x0) < 2 && !d.moved) return;
    d.moved = true;
    let next = d.base;
    if (d.kind === 'trim') {
      const c = d.base.clips.find((x) => x.id === d.id);
      const m = c && media.get(c.mediaId);
      if (c && m) next = trimClip(d.base, d.id, d.edge!, (d.edge === 'in' ? c.in : c.out) + dt * speedOf(c), m.duration);
    } else {
      const t = d.base.texts.find((x) => x.id === d.id);
      if (t) {
        if (d.kind === 'text-move') {
          const len = t.end - t.start;
          const raw = Math.max(0, t.start + dt);
          const s1 = snapT(raw, t.id);
          const e1 = snapT(raw + len, t.id);
          const start = s1 !== raw ? s1 : e1 !== raw + len ? e1 - len : raw;
          next = updateText(d.base, d.id, { start: Math.max(0, start), end: Math.max(0, start) + len });
        } else {
          next = updateText(d.base, d.id, { end: Math.max(t.start + 0.2, snapT(t.end + dt, t.id)) });
        }
      }
    }
    d.last = next;
    onChange(next, false);
  };
  const dragEnd = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.moved) onChange(d.last, true);
  };

  return (
    <div className="ve-tl">
      <div className="ve-tl-heads">
        <div className="ve-tl-corner">{timecode(time)}</div>
        <div className="ve-track-head"><b>V1</b><Icon name="eye" size={13} /><Icon name="lock" size={13} /></div>
        <div className="ve-track-head"><b>A1</b><Icon name="audio" size={13} /><Icon name="lock" size={13} /></div>
        <div className="ve-track-head ve-track-head--text"><b>T1</b><Icon name="text" size={13} /></div>
      </div>
      <div className="ve-tl-scroll" ref={scrollRef}>
        <div className="ve-tl-inner" ref={innerRef} style={{ width }} data-tool={tool}>
          <div className="ve-ruler" onPointerDown={rulerDown} onPointerMove={rulerMove} onPointerUp={rulerUp}>
            {ticks.map((t) => (
              <span key={t} style={{ left: t * pps }}>
                {step < 1 ? `${t.toFixed(1)}s` : timecode(t).slice(3, 8)}
              </span>
            ))}
          </div>

          <div className="ve-lane ve-lane--v" onPointerDown={() => onSelect(null)}>
            {placed.map(({ clip, start, length }) => {
              const m = media.get(clip.mediaId);
              const sel = selection?.type === 'clip' && selection.id === clip.id;
              return (
                <div
                  key={clip.id}
                  className={`ve-clip ve-clip--v${sel ? ' is-sel' : ''}${m?.kind === 'audio' ? ' is-audio' : ''}`}
                  style={{ left: start * pps, width: Math.max(4, length * pps) }}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    if (tool === 'razor') return onCut(snapT(timeAt(e.clientX)));
                    onSelect({ type: 'clip', id: clip.id });
                  }}
                  onDoubleClick={() => onSeek(start)}
                >
                  <i className="ve-handle ve-handle--l" onPointerDown={(e) => startTrim(e, clip.id, 'in')} onPointerMove={dragMove} onPointerUp={dragEnd} />
                  <span className="ve-clip-name">{m?.name ?? 'Missing media'}</span>
                  {clip.filter !== 'none' && <em className="ve-badge">{clip.filter}</em>}
                  {clip.transition !== 'none' && <em className="ve-badge">fade</em>}
                  {speedOf(clip) !== 1 && <em className="ve-badge ve-badge--speed">{speedOf(clip)}x</em>}
                  <i className="ve-handle ve-handle--r" onPointerDown={(e) => startTrim(e, clip.id, 'out')} onPointerMove={dragMove} onPointerUp={dragEnd} />
                </div>
              );
            })}
          </div>

          <div className="ve-lane ve-lane--a" onPointerDown={() => onSelect(null)}>
            {placed.map(({ clip, start, length }) => {
              const m = media.get(clip.mediaId);
              const sel = selection?.type === 'clip' && selection.id === clip.id;
              return (
                <div
                  key={clip.id}
                  className={`ve-clip ve-clip--a${sel ? ' is-sel' : ''}`}
                  style={{ left: start * pps, width: Math.max(4, length * pps) }}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    if (tool === 'razor') return onCut(snapT(timeAt(e.clientX)));
                    onSelect({ type: 'clip', id: clip.id });
                  }}
                >
                  <Wave peaks={m?.peaks ?? null} from={clip.in} to={clip.out} rev={peaksRev} />
                  <span
                    className="ve-vol"
                    style={{ bottom: `${clamp(clip.volume / 2, 0, 1) * 100}%` }}
                    title={`Volume ${Math.round(clip.volume * 100)}%`}
                  />
                </div>
              );
            })}
          </div>

          <div className="ve-lane ve-lane--t" onPointerDown={() => onSelect(null)}>
            {project.texts.map((t) => {
              const sel = selection?.type === 'text' && selection.id === t.id;
              return (
                <div
                  key={t.id}
                  className={`ve-clip ve-clip--t${sel ? ' is-sel' : ''}`}
                  style={{ left: t.start * pps, width: Math.max(8, (t.end - t.start) * pps) }}
                  onPointerDown={(e) => startText(e, t.id, 'text-move')}
                  onPointerMove={dragMove}
                  onPointerUp={dragEnd}
                >
                  <span className="ve-clip-name">{t.text}</span>
                  <i className="ve-handle ve-handle--r" onPointerDown={(e) => startText(e, t.id, 'text-end')} onPointerMove={dragMove} onPointerUp={dragEnd} />
                </div>
              );
            })}
          </div>

          {marks.in !== null && marks.out !== null && marks.out > marks.in && (
            <div className="ve-range" style={{ left: marks.in * pps, width: (marks.out - marks.in) * pps }} />
          )}
          {marks.in !== null && <div className="ve-mark ve-mark--in" style={{ left: marks.in * pps }} title="In point" />}
          {marks.out !== null && <div className="ve-mark ve-mark--out" style={{ left: marks.out * pps }} title="Out point" />}
          {project.clips.length === 0 && <div className="ve-tl-empty">Import media, then drag the edges of a clip to trim it</div>}
          <div className="ve-playhead" style={{ left: time * pps }}>
            <span />
          </div>
        </div>
      </div>
    </div>
  );
}

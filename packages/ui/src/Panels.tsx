'use client';

import { useEffect, useRef, useState } from 'react';
import { FILTER_CSS, RESOLUTIONS, estimateMegabytes, supportedFormats, type ExportFormat, type ResolutionKey } from '@editor/engine';
import { speedOf, type Clip, type FilterName, type TextOverlay, type TransitionName } from '@editor/core';
import { audioGraph, type Imported } from './media.ts';
import { Icon } from './Icon.tsx';
import { shortTime, timecode } from './types.ts';

// ---------------------------------------------------------------- Project bin
export function ProjectBin({
  media,
  srcId,
  onPick,
  onAdd,
  onImport,
}: {
  media: Imported[];
  srcId: string | null;
  onPick: (id: string) => void;
  onAdd: (id: string) => void;
  onImport: () => void;
}) {
  return (
    <div className="ve-bin">
      <div className="ve-bin-bar">
        <button className="ve-btn" onClick={onImport}>
          <Icon name="import" size={14} /> Import
        </button>
        <span>{media.length} item{media.length === 1 ? '' : 's'}</span>
      </div>
      {media.length === 0 ? (
        <p className="ve-hint">Your project bin is empty. Import video or audio files, or drop them anywhere in the window.</p>
      ) : (
        <ul className="ve-bin-list">
          {media.map((m) => (
            <li key={m.id} className={m.id === srcId ? 'is-sel' : ''} onClick={() => onPick(m.id)} onDoubleClick={() => onAdd(m.id)}>
              <span className="ve-bin-ico">
                <Icon name={m.kind === 'audio' ? 'audio' : 'film'} size={16} />
              </span>
              <span className="ve-bin-name" title={m.name}>{m.name}</span>
              <span className="ve-bin-dur">{shortTime(m.duration)}</span>
              <button className="ve-icon-btn" title="Add to timeline" onClick={(e) => (e.stopPropagation(), onAdd(m.id))}>
                <Icon name="plus" size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Effects browser
const FILTERS = Object.keys(FILTER_CSS) as FilterName[];
const TRANSITIONS: { id: TransitionName; label: string }[] = [
  { id: 'none', label: 'None' },
  { id: 'in', label: 'Dip in' },
  { id: 'out', label: 'Dip out' },
  { id: 'both', label: 'Dip both' },
];

export function EffectsBrowser({ clip, onPatch }: { clip: Clip | null; onPatch: (p: Partial<Clip>) => void }) {
  return (
    <div className="ve-fx">
      {!clip && <p className="ve-hint">Select a clip on the timeline, then click an effect to apply it.</p>}
      <h4>Video filters</h4>
      <div className="ve-fx-grid">
        {FILTERS.map((f) => (
          <button key={f} disabled={!clip} className={clip?.filter === f ? 'is-on' : ''} onClick={() => onPatch({ filter: f })}>
            <span className="ve-fx-swatch" style={{ filter: FILTER_CSS[f] || 'none' }} />
            {f === 'none' ? 'No filter' : f}
          </button>
        ))}
      </div>
      <h4>Transitions</h4>
      <div className="ve-fx-list">
        {TRANSITIONS.map((t) => (
          <button key={t.id} disabled={!clip} className={clip?.transition === t.id ? 'is-on' : ''} onClick={() => onPatch({ transition: t.id })}>
            {t.label}
          </button>
        ))}
      </div>
      <h4>Audio</h4>
      <div className="ve-fx-list">
        <button disabled={!clip} onClick={() => onPatch({ fadeIn: 1 })}>Fade in 1 s</button>
        <button disabled={!clip} onClick={() => onPatch({ fadeOut: 1 })}>Fade out 1 s</button>
        <button disabled={!clip} onClick={() => onPatch({ volume: 0 })}>Mute clip</button>
        <button disabled={!clip} onClick={() => onPatch({ volume: 1, fadeIn: 0, fadeOut: 0 })}>Reset audio</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Clip monitor (source)
export function ClipMonitor({ media, onAdd }: { media: Imported | null; onAdd: (id: string) => void }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState(0);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !media) return;
    const el = media.sourceEl;
    el.className = 've-srcvid';
    host.appendChild(el);
    const upd = () => setPos(el.currentTime);
    el.addEventListener('timeupdate', upd);
    el.addEventListener('seeked', upd);
    setPos(el.currentTime);
    return () => {
      el.removeEventListener('timeupdate', upd);
      el.removeEventListener('seeked', upd);
      el.pause();
      el.remove();
    };
  }, [media]);

  return (
    <>
      <div className="ve-screen" ref={hostRef}>
        {!media && <span className="ve-screen-empty">Select an item in the Project Bin</span>}
      </div>
      <div className="ve-transport">
        <span className="ve-tc">{timecode(pos)}</span>
        <input
          type="range"
          min={0}
          max={media?.duration ?? 1}
          step={0.01}
          value={pos}
          disabled={!media}
          aria-label="Scrub source clip"
          onChange={(e) => media && ((media.sourceEl.currentTime = Number(e.target.value)), setPos(Number(e.target.value)))}
        />
        <button
          className="ve-icon-btn"
          disabled={!media}
          title="Play / pause source"
          onClick={() => media && (media.sourceEl.paused ? void media.sourceEl.play() : media.sourceEl.pause())}
        >
          <Icon name="play" size={14} />
        </button>
        <button className="ve-btn" disabled={!media} onClick={() => media && onAdd(media.id)}>
          <Icon name="plus" size={14} /> Add to timeline
        </button>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- Inspector
function Row({ label, children, value }: { label: string; children: React.ReactNode; value?: string }) {
  return (
    <label className="ve-row">
      <span>{label}</span>
      {children}
      {value !== undefined && <output>{value}</output>}
    </label>
  );
}

export function ClipInspector({ clip, media, onPatch }: { clip: Clip | null; media?: Imported; onPatch: (p: Partial<Clip>) => void }) {
  if (!clip) return <p className="ve-hint">Select a clip on the timeline to edit its properties.</p>;
  const len = (clip.out - clip.in) / speedOf(clip);
  return (
    <div className="ve-props">
      <div className="ve-prop-title">{media?.name ?? 'Clip'}</div>
      <p className="ve-hint">
        Source {timecode(clip.in)} to {timecode(clip.out)} ({len.toFixed(2)} s)
      </p>
      <h4>Speed</h4>
      <Row label="Speed" value={`${speedOf(clip)}x`}>
        <input type="range" min={0.25} max={4} step={0.25} value={speedOf(clip)} onChange={(e) => onPatch({ speed: Number(e.target.value) })} />
      </Row>
      <div className="ve-fx-list">
        {[0.5, 1, 2].map((v) => (
          <button key={v} className={speedOf(clip) === v ? 'is-on' : ''} onClick={() => onPatch({ speed: v })}>{v}x</button>
        ))}
      </div>
      <h4>Audio</h4>
      <Row label="Volume" value={`${Math.round(clip.volume * 100)}%`}>
        <input type="range" min={0} max={2} step={0.05} value={clip.volume} onChange={(e) => onPatch({ volume: Number(e.target.value) })} />
      </Row>
      <Row label="Fade in" value={`${clip.fadeIn.toFixed(1)} s`}>
        <input type="range" min={0} max={Math.min(5, len / 2)} step={0.1} value={Math.min(clip.fadeIn, len / 2)} onChange={(e) => onPatch({ fadeIn: Number(e.target.value) })} />
      </Row>
      <Row label="Fade out" value={`${clip.fadeOut.toFixed(1)} s`}>
        <input type="range" min={0} max={Math.min(5, len / 2)} step={0.1} value={Math.min(clip.fadeOut, len / 2)} onChange={(e) => onPatch({ fadeOut: Number(e.target.value) })} />
      </Row>
      <h4>Video</h4>
      <Row label="Filter">
        <select value={clip.filter} onChange={(e) => onPatch({ filter: e.target.value as FilterName })}>
          {FILTERS.map((f) => (
            <option key={f} value={f}>{f}</option>
          ))}
        </select>
      </Row>
      <Row label="Brightness" value={`${clip.brightness}%`}>
        <input type="range" min={40} max={180} step={1} value={clip.brightness} onChange={(e) => onPatch({ brightness: Number(e.target.value) })} />
      </Row>
      <Row label="Transition">
        <select value={clip.transition} onChange={(e) => onPatch({ transition: e.target.value as TransitionName })}>
          {TRANSITIONS.map((t) => (
            <option key={t.id} value={t.id}>{t.label}</option>
          ))}
        </select>
      </Row>
    </div>
  );
}

export function TextInspector({ text, onPatch, onDelete }: { text: TextOverlay | null; onPatch: (p: Partial<Omit<TextOverlay, 'id'>>) => void; onDelete: () => void }) {
  if (!text) return <p className="ve-hint">Add a title with the T button in the timeline toolbar, then select it.</p>;
  return (
    <div className="ve-props">
      <Row label="Text">
        <input type="text" value={text.text} onChange={(e) => onPatch({ text: e.target.value })} />
      </Row>
      <Row label="Start" value={`${text.start.toFixed(1)} s`}>
        <input type="number" min={0} step={0.1} value={Number(text.start.toFixed(2))} onChange={(e) => onPatch({ start: Math.max(0, Number(e.target.value)) })} />
      </Row>
      <Row label="End" value={`${text.end.toFixed(1)} s`}>
        <input type="number" min={0} step={0.1} value={Number(text.end.toFixed(2))} onChange={(e) => onPatch({ end: Math.max(text.start + 0.1, Number(e.target.value)) })} />
      </Row>
      <Row label="Size" value={`${text.size}px`}>
        <input type="range" min={20} max={160} value={text.size} onChange={(e) => onPatch({ size: Number(e.target.value) })} />
      </Row>
      <Row label="Position X" value={`${text.x}%`}>
        <input type="range" min={0} max={100} value={text.x} onChange={(e) => onPatch({ x: Number(e.target.value) })} />
      </Row>
      <Row label="Position Y" value={`${text.y}%`}>
        <input type="range" min={0} max={100} value={text.y} onChange={(e) => onPatch({ y: Number(e.target.value) })} />
      </Row>
      <Row label="Colour">
        <input type="color" value={text.color} onChange={(e) => onPatch({ color: e.target.value })} />
      </Row>
      <button className="ve-btn ve-btn--danger" onClick={onDelete}>
        <Icon name="trash" size={14} /> Delete title
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- Export
export interface ExportOpts {
  format: ExportFormat;
  res: ResolutionKey;
  kbps: number;
}

export function ExportPanel({
  seconds,
  progress,
  onWav,
  onVideo,
  onCancel,
}: {
  seconds: number;
  progress: number | null;
  onWav: () => void;
  onVideo: (o: ExportOpts) => void;
  onCancel: () => void;
}) {
  const [formats, setFormats] = useState<ExportFormat[]>([]);
  const [fi, setFi] = useState(0);
  const [res, setRes] = useState<ResolutionKey>('720');
  const [kbps, setKbps] = useState(4000);
  useEffect(() => setFormats(supportedFormats()), []);
  const busy = progress !== null;
  const mb = estimateMegabytes(seconds, kbps);

  return (
    <div className="ve-props">
      <h4>Video</h4>
      <Row label="Format">
        <select value={fi} onChange={(e) => setFi(Number(e.target.value))} disabled={!formats.length || busy}>
          {formats.map((f, i) => (
            <option key={f.mime} value={i}>{f.label}</option>
          ))}
        </select>
      </Row>
      <Row label="Size">
        <select value={res} onChange={(e) => setRes(e.target.value as ResolutionKey)} disabled={busy}>
          {(Object.keys(RESOLUTIONS) as ResolutionKey[]).map((k) => (
            <option key={k} value={k}>{k}p</option>
          ))}
        </select>
      </Row>
      <Row label="Quality" value={`${kbps} kbps`}>
        <input type="range" min={1000} max={12000} step={500} value={kbps} onChange={(e) => setKbps(Number(e.target.value))} disabled={busy} />
      </Row>
      <p className="ve-hint">
        About {mb.toFixed(1)} MB. Video exports in real time, so a {Math.round(seconds)} s project takes about {Math.round(seconds)} s. Keep this tab open.
      </p>
      {busy ? (
        <>
          <div className="ve-progress" role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}>
            <i style={{ width: `${progress * 100}%` }} />
          </div>
          <button className="ve-btn ve-btn--danger" onClick={onCancel}>Cancel export</button>
        </>
      ) : (
        <button className="ve-btn ve-btn--primary" disabled={!seconds || !formats.length} onClick={() => formats[fi] && onVideo({ format: formats[fi], res, kbps })}>
          <Icon name="export" size={14} /> Export video
        </button>
      )}
      {!formats.length && <p className="ve-hint">This browser cannot record video. Try Chrome, Edge or Firefox.</p>}
      <h4>Audio</h4>
      <button className="ve-btn" disabled={!seconds || busy} onClick={onWav}>
        <Icon name="audio" size={14} /> Export WAV
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- Level meter
export function Meter({ active }: { active: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c || !active) return;
    const g = c.getContext('2d');
    if (!g) return;
    const an = audioGraph().analyser;
    const buf = new Uint8Array(an.fftSize);
    let hold = 0;
    let raf = 0;
    const draw = () => {
      an.getByteTimeDomainData(buf);
      let peak = 0;
      for (const v of buf) peak = Math.max(peak, Math.abs(v - 128) / 128);
      hold = Math.max(peak, hold - 0.01);
      const w = c.width;
      const h = c.height;
      g.clearRect(0, 0, w, h);
      const bar = Math.min(1, peak * 1.2) * h;
      const grad = g.createLinearGradient(0, h, 0, 0);
      grad.addColorStop(0, '#2fbf71');
      grad.addColorStop(0.7, '#e0c040');
      grad.addColorStop(1, '#e5484d');
      g.fillStyle = grad;
      g.fillRect(0, h - bar, w, bar);
      g.fillStyle = '#fff';
      g.fillRect(0, h - Math.min(1, hold * 1.2) * h - 1, w, 2);
      raf = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [active]);
  return (
    <div className="ve-meter" title="Master level">
      <canvas ref={ref} width={14} height={120} />
      <span>dB</span>
    </div>
  );
}

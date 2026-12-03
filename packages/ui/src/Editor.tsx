'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  History,
  layout,
  addClip,
  addText,
  cutRange,
  duplicateClip,
  editPoints,
  emptyProject,
  fadeFactor,
  locate,
  mediaTime,
  moveClip,
  removeClip,
  removeText,
  speedOf,
  splitAt,
  totalDuration,
  trimToTime,
  updateClip,
  updateText,
  type Clip,
  type Project,
  type TextOverlay,
} from '@editor/core';
import { RESOLUTIONS, drawFrame, encodeWav, mixdown, startRecording } from '@editor/engine';
import { audioGraph, computePeaks, loadMedia, type Imported } from './media.ts';
import { Icon } from './Icon.tsx';
import { saveFile } from './platform.ts';
import { MenuBar, type MenuDef } from './MenuBar.tsx';
import { Timeline } from './Timeline.tsx';
import { ClipInspector, ClipMonitor, EffectsBrowser, ExportPanel, Meter, ProjectBin, TextInspector, type ExportOpts } from './Panels.tsx';
import { WORKSPACES, clamp, timecode, uid, type LeftTab, type RightTab, type Selection, type Workspace } from './types.ts';

const FPS = 30;
const PW = 1280;
const PH = 720;

const SAVE_MSG = { saved: 'Saved', shared: 'Shared', downloaded: 'Saved to your downloads', cancelled: 'Save cancelled' } as const;

export function Editor() {
  const history = useRef(new History<Project>(emptyProject()));
  const [project, setProject] = useState<Project>(history.current.present);
  const projectRef = useRef(project);
  projectRef.current = project;

  const mediaRef = useRef(new Map<string, Imported>());
  const [mediaList, setMediaList] = useState<Imported[]>([]);
  const [peaksRev, setPeaksRev] = useState(0);
  const [srcId, setSrcId] = useState<string | null>(null);

  const [time, setTimeState] = useState(0);
  const timeRef = useRef(0);
  const [playing, setPlaying] = useState(false);
  const playingRef = useRef(false);
  const rafRef = useRef(0);

  const [selection, setSelection] = useState<Selection>(null);
  const [ws, setWs] = useState<Workspace>('Editing');
  const [leftTab, setLeftTab] = useState<LeftTab>('Project');
  const [rightTab, setRightTab] = useState<RightTab>('Clip');
  const [mp, setMp] = useState<'left' | 'right'>('left');
  const [pps, setPps] = useState(40);
  const ppsRef = useRef(40);
  ppsRef.current = pps;
  const [tool, setTool] = useState<'select' | 'razor'>('select');
  const [snap, setSnap] = useState(true);
  const [marks, setMarks] = useState<{ in: number | null; out: number | null }>({ in: null, out: null });
  const [notice, setNotice] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const cancelExport = useRef(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const tlScrollRef = useRef<HTMLDivElement>(null);

  const total = useMemo(() => totalDuration(project), [project]);
  const getMedia = useCallback((id: string) => mediaRef.current.get(id), []);

  const selClip: Clip | null = selection?.type === 'clip' ? project.clips.find((c) => c.id === selection.id) ?? null : null;
  const selText: TextOverlay | null = selection?.type === 'text' ? project.texts.find((t) => t.id === selection.id) ?? null : null;
  const srcMedia = srcId ? mediaRef.current.get(srcId) ?? null : null;

  // ---------------------------------------------------------------- project edits
  const commit = useCallback((p: Project) => {
    history.current.push(p);
    setProject(history.current.present);
  }, []);
  const onTimelineChange = useCallback(
    (p: Project, done: boolean) => (done ? commit(p) : setProject(p)),
    [commit],
  );
  const undo = () => setProject(history.current.undo());
  const redo = () => setProject(history.current.redo());

  const say = (m: string) => {
    setNotice(m);
    window.setTimeout(() => setNotice((cur) => (cur === m ? '' : cur)), 4000);
  };

  const setTime = useCallback((t: number) => {
    timeRef.current = t;
    setTimeState(t);
  }, []);

  // ---------------------------------------------------------------- media sync + drawing
  const draw = useCallback(
    (t: number) => {
      const c = canvasRef.current;
      const g = c?.getContext('2d');
      if (c && g) drawFrame(g, c.width, c.height, t, projectRef.current, getMedia);
    },
    [getMedia],
  );

  const syncMedia = useCallback(
    (t: number, isPlaying: boolean) => {
      const L = locate(projectRef.current, t);
      const active = L ? mediaRef.current.get(L.clip.mediaId) : undefined;
      for (const m of mediaRef.current.values()) if (m !== active && !m.element.paused) m.element.pause();
      if (!L || !active) return undefined;
      const el = active.element;
      const want = mediaTime(L);
      const rate = speedOf(L.clip);
      if (el.playbackRate !== rate) el.playbackRate = rate;
      if (isPlaying) {
        if (el.paused || Math.abs(el.currentTime - want) > 0.3) el.currentTime = want;
        if (el.paused) void el.play().catch(() => undefined);
      } else {
        if (!el.paused) el.pause();
        if (Math.abs(el.currentTime - want) > 0.01) el.currentTime = want;
      }
      active.gain.gain.value = L.clip.volume * fadeFactor(L.clip, L.local, L.length);
      return el;
    },
    [],
  );

  // when paused, keep the program monitor in step with the playhead and project
  useEffect(() => {
    if (playingRef.current) return;
    const el = syncMedia(time, false);
    draw(time);
    if (!el) return;
    const redraw = () => draw(timeRef.current);
    el.addEventListener('seeked', redraw, { once: true });
    el.addEventListener('loadeddata', redraw, { once: true });
    return () => {
      el.removeEventListener('seeked', redraw);
      el.removeEventListener('loadeddata', redraw);
    };
  }, [time, project, mediaList, peaksRev, syncMedia, draw]);

  // ---------------------------------------------------------------- transport
  const stop = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    playingRef.current = false;
    setPlaying(false);
    for (const m of mediaRef.current.values()) m.element.pause();
  }, []);

  const play = useCallback(() => {
    const dur = totalDuration(projectRef.current);
    if (!dur || playingRef.current) return;
    void audioGraph().ctx.resume();
    const t0 = timeRef.current >= dur - 0.05 ? 0 : timeRef.current;
    const wall0 = performance.now();
    playingRef.current = true;
    setPlaying(true);
    const loop = () => {
      if (!playingRef.current) return;
      const now = t0 + (performance.now() - wall0) / 1000;
      const end = totalDuration(projectRef.current);
      if (now >= end) {
        setTime(end);
        draw(end);
        stop();
        return;
      }
      setTime(now);
      syncMedia(now, true);
      draw(now);
      rafRef.current = requestAnimationFrame(loop);
    };
    loop();
  }, [draw, setTime, stop, syncMedia]);

  const togglePlay = useCallback(() => (playingRef.current ? stop() : play()), [play, stop]);
  const seek = useCallback(
    (t: number) => {
      if (playingRef.current) stop();
      setTime(clamp(t, 0, Math.max(0, totalDuration(projectRef.current))));
    },
    [setTime, stop],
  );

  useEffect(() => () => cancelAnimationFrame(rafRef.current), []);

  // ---------------------------------------------------------------- importing
  const importFiles = async (files: FileList | File[]) => {
    for (const file of Array.from(files)) {
      if (!/^(video|audio)\//.test(file.type) && !/\.(mp4|webm|mov|mkv|mp3|wav|ogg|m4a|aac|flac)$/i.test(file.name)) {
        say(`${file.name} is not a video or audio file`);
        continue;
      }
      try {
        const m = await loadMedia(file);
        mediaRef.current.set(m.id, m);
        setMediaList([...mediaRef.current.values()]);
        setSrcId(m.id);
        commit(addClip(projectRef.current, m, uid()));
        void computePeaks(m).then(() => setPeaksRev((r) => r + 1));
      } catch (e) {
        say(`${file.name}: ${(e as Error).message}`);
      }
    }
  };

  const addToTimeline = (id: string) => {
    const m = mediaRef.current.get(id);
    if (m) commit(addClip(projectRef.current, m, uid()));
  };

  // ---------------------------------------------------------------- editing commands
  const patchClip = (patch: Partial<Clip>) => selClip && commit(updateClip(project, selClip.id, patch));
  const patchText = (patch: Partial<Omit<TextOverlay, 'id'>>) => selText && commit(updateText(project, selText.id, patch));

  const split = () => {
    const r = splitAt(project, time, uid());
    if (!r) return say('Move the playhead inside a clip to split it');
    commit(r.project);
    setSelection({ type: 'clip', id: r.newClipId });
  };
  const cutAt = (t: number) => {
    const r = splitAt(projectRef.current, t, uid());
    if (!r) return say('Click inside a clip, away from its edges');
    commit(r.project);
    setSelection({ type: 'clip', id: r.newClipId });
    setTime(t);
  };
  const trimEdge = (edge: 'in' | 'out') => {
    const r = trimToTime(project, time, edge);
    if (!r) return say(edge === 'in' ? 'Move the playhead inside a clip to trim its start' : 'Move the playhead inside a clip to trim its end');
    commit(r.project);
    setSelection({ type: 'clip', id: r.clipId });
    if (edge === 'out') setTime(Math.min(time, totalDuration(r.project)));
  };
  const cutMarked = () => {
    if (marks.in === null || marks.out === null) return say('Set an In point (I) and an Out point (O) first');
    const [a, b] = marks.in < marks.out ? [marks.in, marks.out] : [marks.out, marks.in];
    const p = cutRange(project, a, b, uid);
    if (!p) return say('The marked range is empty');
    commit(p);
    setMarks({ in: null, out: null });
    setSelection(null);
    setTime(Math.min(a, totalDuration(p)));
  };
  const jumpEdit = (dir: -1 | 1) => {
    const pts = editPoints(project);
    const next = dir > 0 ? pts.find((x) => x > time + 0.01) : [...pts].reverse().find((x) => x < time - 0.01);
    if (next !== undefined) seek(next);
  };
  const remove = () => {
    if (!selection) return;
    commit(selection.type === 'clip' ? removeClip(project, selection.id) : removeText(project, selection.id));
    setSelection(null);
  };
  const duplicate = () => selClip && commit(duplicateClip(project, selClip.id, uid()));
  const move = (d: -1 | 1) => selClip && commit(moveClip(project, selClip.id, d));
  const newText = () => {
    const id = uid();
    commit(addText(project, time, id));
    setSelection({ type: 'text', id });
  };

  useEffect(() => {
    if (selection?.type === 'clip') setRightTab((t) => (t === 'Export' ? t : 'Clip'));
    if (selection?.type === 'text') setRightTab((t) => (t === 'Export' ? t : 'Text'));
  }, [selection]);

  // ---------------------------------------------------------------- exporting
  const exportWav = async () => {
    try {
      say('Mixing audio...');
      const buf = await mixdown(project, (id) => mediaRef.current.get(id)?.file, audioGraph().ctx);
      say(`${SAVE_MSG[await saveFile(encodeWav(buf), 'mix.wav')]}: mix.wav`);
    } catch (e) {
      say(`Audio export failed: ${(e as Error).message}`);
    }
  };

  const exportVideo = async (o: ExportOpts) => {
    stop();
    const g = audioGraph();
    await g.ctx.resume();
    const [w, h] = RESOLUTIONS[o.res];
    const dur = totalDuration(projectRef.current);
    const rec = startRecording({ width: w, height: h, audio: g.recDest.stream, format: o.format, videoKbps: o.kbps });
    const rg = rec.canvas.getContext('2d');
    if (!rg) return say('Could not start the export canvas');
    cancelExport.current = false;
    setProgress(0);
    let lock: WakeLockSentinel | null = null;
    try {
      lock = (await navigator.wakeLock?.request('screen')) ?? null; // keep the phone awake while recording
    } catch {
      /* not available */
    }
    g.monitor.gain.value = 0; // silent on speakers, still recorded
    playingRef.current = true;
    const wall0 = performance.now();
    await new Promise<void>((resolve) => {
      const loop = () => {
        const t = (performance.now() - wall0) / 1000;
        if (cancelExport.current || t >= dur) return resolve();
        syncMedia(t, true);
        drawFrame(rg, w, h, t, projectRef.current, getMedia);
        setProgress(t / dur);
        requestAnimationFrame(loop);
      };
      loop();
    });
    playingRef.current = false;
    for (const m of mediaRef.current.values()) m.element.pause();
    await new Promise((r) => setTimeout(r, 250));
    const blob = await rec.stop();
    void lock?.release();
    g.monitor.gain.value = 1;
    setProgress(null);
    if (cancelExport.current) return say('Export cancelled');
    const name = `video.${o.format.extension}`;
    try {
      say(`${SAVE_MSG[await saveFile(blob, name)]}: ${name}`);
    } catch (e) {
      say(`Could not save: ${(e as Error).message}`);
    }
    draw(timeRef.current);
  };

  // ---------------------------------------------------------------- keyboard
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const mod = e.ctrlKey || e.metaKey;
      if (e.key === ' ') (e.preventDefault(), togglePlay());
      else if (mod && e.key.toLowerCase() === 'z') (e.preventDefault(), e.shiftKey ? redo() : undo());
      else if (mod && e.key.toLowerCase() === 'y') (e.preventDefault(), redo());
      else if (mod && e.key.toLowerCase() === 'i') (e.preventDefault(), fileRef.current?.click());
      else if (e.key.toLowerCase() === 's' && !mod) split();
      else if (e.key.toLowerCase() === 'c' && !mod) setTool((t) => (t === 'razor' ? 'select' : 'razor'));
      else if (e.key.toLowerCase() === 'v' && !mod) setTool('select');
      else if (e.key.toLowerCase() === 'q' && !mod) trimEdge('in');
      else if (e.key.toLowerCase() === 'w' && !mod) trimEdge('out');
      else if (e.key.toLowerCase() === 'i' && !mod) setMarks((m) => ({ ...m, in: timeRef.current }));
      else if (e.key.toLowerCase() === 'o' && !mod) setMarks((m) => ({ ...m, out: timeRef.current }));
      else if (e.key.toLowerCase() === 'x' && !mod) cutMarked();
      else if (e.key === '=' || e.key === '+') zoomBy(1.4);
      else if (e.key === '-') zoomBy(1 / 1.4);
      else if (e.key === '\\') fit();
      else if (e.key === 'ArrowUp') (e.preventDefault(), jumpEdit(-1));
      else if (e.key === 'ArrowDown') (e.preventDefault(), jumpEdit(1));
      else if (e.key === 'Delete' || e.key === 'Backspace') remove();
      else if (e.key === 'ArrowLeft') seek(timeRef.current - (e.shiftKey ? 1 : 1 / FPS));
      else if (e.key === 'ArrowRight') seek(timeRef.current + (e.shiftKey ? 1 : 1 / FPS));
      else if (e.key === 'Home') seek(0);
      else if (e.key === 'End') seek(total);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    if (e.dataTransfer.files.length) void importFiles(e.dataTransfer.files);
  };

  const zoomTo = (np: number, anchorPx?: number) => {
    const s = tlScrollRef.current;
    const next = clamp(np, 6, 240);
    if (!s) return setPps(next);
    const old = ppsRef.current;
    const off = anchorPx ?? time * old - s.scrollLeft;
    const anchorTime = (s.scrollLeft + off) / old;
    ppsRef.current = next;
    setPps(next);
    requestAnimationFrame(() => (s.scrollLeft = Math.max(0, anchorTime * next - off)));
  };
  const zoomBy = (f: number) => zoomTo(ppsRef.current * f);
  const zoomSelection = () => {
    const placed = layout(project.clips).find((r) => r.clip.id === selClip?.id);
    const s = tlScrollRef.current;
    if (!placed || !s) return fit();
    const np = clamp((s.clientWidth - 60) / Math.max(placed.length, 0.5), 6, 240);
    ppsRef.current = np;
    setPps(np);
    requestAnimationFrame(() => (s.scrollLeft = Math.max(0, placed.start * np - 30)));
  };

  // Ctrl + mouse wheel zooms around the pointer
  useEffect(() => {
    const el = tlScrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomTo(ppsRef.current * (e.deltaY < 0 ? 1.2 : 1 / 1.2), e.clientX - r.left);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  });

  // two-finger pinch on the timeline zooms (phones and tablets)
  useEffect(() => {
    const el = tlScrollRef.current;
    if (!el) return;
    let start: { d: number; pps: number } | null = null;
    const dist = (e: TouchEvent) => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
    const onStart = (e: TouchEvent) => {
      start = e.touches.length === 2 ? { d: dist(e), pps: ppsRef.current } : null;
    };
    const onMove = (e: TouchEvent) => {
      if (!start || e.touches.length !== 2) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomTo(start.pps * (dist(e) / start.d), (e.touches[0].clientX + e.touches[1].clientX) / 2 - r.left);
    };
    const onEnd = () => (start = null);
    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd);
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
    };
  });

  const fit = () => {
    const w = tlScrollRef.current?.clientWidth ?? 800;
    setPps(clamp((w - 60) / Math.max(total, 5), 6, 240));
  };

  const menus: MenuDef[] = [
    {
      label: 'File',
      items: [
        { label: 'Import media...', shortcut: 'Ctrl+I', onClick: () => fileRef.current?.click() },
        { label: 'Export video...', onClick: () => (setMp('right'), setRightTab('Export')) },
        { label: 'Export audio (WAV)', disabled: !total, onClick: () => void exportWav() },
      ],
    },
    {
      label: 'Edit',
      items: [
        { label: 'Undo', shortcut: 'Ctrl+Z', disabled: !history.current.canUndo, onClick: undo },
        { label: 'Redo', shortcut: 'Ctrl+Y', disabled: !history.current.canRedo, onClick: redo },
        { label: 'Split at playhead', shortcut: 'S', onClick: split },
        { label: 'Trim start to playhead', shortcut: 'Q', onClick: () => trimEdge('in') },
        { label: 'Trim end to playhead', shortcut: 'W', onClick: () => trimEdge('out') },
        { label: 'Set In point', shortcut: 'I', onClick: () => setMarks((m) => ({ ...m, in: time })) },
        { label: 'Set Out point', shortcut: 'O', onClick: () => setMarks((m) => ({ ...m, out: time })) },
        { label: 'Cut marked range (ripple)', shortcut: 'X', onClick: cutMarked },
        { label: 'Clear In / Out', onClick: () => setMarks({ in: null, out: null }) },
        { label: 'Duplicate clip', disabled: !selClip, onClick: duplicate },
        { label: 'Delete', shortcut: 'Del', disabled: !selection, onClick: remove },
      ],
    },
    {
      label: 'Clip',
      items: [
        { label: 'Move earlier', disabled: !selClip, onClick: () => move(-1) },
        { label: 'Move later', disabled: !selClip, onClick: () => move(1) },
        { label: 'Add title at playhead', onClick: newText },
      ],
    },
    {
      label: 'View',
      items: [
        ...WORKSPACES.map((w) => ({ label: `${w} workspace`, onClick: () => setWs(w) })),
        { label: 'Zoom in', shortcut: '+', onClick: () => zoomBy(1.4) },
        { label: 'Zoom out', shortcut: '-', onClick: () => zoomBy(1 / 1.4) },
        { label: 'Fit timeline', shortcut: '\\', onClick: fit },
        { label: 'Zoom to selection', disabled: !selClip, onClick: zoomSelection },
      ],
    },
    {
      label: 'Help',
      items: [
        { label: 'Space play, S split, arrows step', onClick: () => say('Space play | S split | C razor | V select | Q/W trim start/end | I/O set In/Out, X cut range | +/- zoom | Up/Down jump edits | Del delete') },
      ],
    },
  ];

  return (
    <div className="ve" data-ws={ws} data-mp={mp} onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
      <input ref={fileRef} type="file" accept="video/*,audio/*" multiple hidden onChange={(e) => (e.target.files && void importFiles(e.target.files), (e.target.value = ''))} />

      <header className="ve-top">
        <div className="ve-brand"><Icon name="film" size={16} /> Audio Video Editor</div>
        <MenuBar menus={menus} />
        <nav className="ve-ws" aria-label="Workspaces">
          {WORKSPACES.map((w) => (
            <button key={w} className={w === ws ? 'is-on' : ''} onClick={() => setWs(w)}>{w}</button>
          ))}
        </nav>
        <div className="ve-top-right">
          {notice && <span className="ve-notice" role="status">{notice}</span>}
          <button className="ve-btn ve-btn--primary" onClick={() => (setMp('right'), setRightTab('Export'))}>
            <Icon name="export" size={14} /> Export
          </button>
        </div>
      </header>

      <main className="ve-main">
        <aside className="ve-panel ve-left">
          <div className="ve-tabs">
            {(['Project', 'Effects'] as LeftTab[]).map((t) => (
              <button key={t} className={t === leftTab ? 'is-on' : ''} onClick={() => setLeftTab(t)}>{t === 'Project' ? 'Project Bin' : 'Effects'}</button>
            ))}
          </div>
          <div className="ve-panel-body">
            {leftTab === 'Project' ? (
              <ProjectBin media={mediaList} srcId={srcId} onPick={setSrcId} onAdd={addToTimeline} onImport={() => fileRef.current?.click()} />
            ) : (
              <EffectsBrowser clip={selClip} onPatch={patchClip} />
            )}
          </div>
        </aside>

        <section className="ve-panel ve-mon ve-mon--src">
          <div className="ve-tabs"><span className="ve-tab-label">Clip Monitor</span></div>
          <ClipMonitor media={srcMedia} onAdd={addToTimeline} />
        </section>

        <section className="ve-panel ve-mon ve-mon--prog">
          <div className="ve-tabs"><span className="ve-tab-label">Project Monitor</span></div>
          <div className="ve-screen">
            <canvas ref={canvasRef} width={PW} height={PH} className="ve-canvas" />
          </div>
          <div className="ve-transport">
            <span className="ve-tc">{timecode(time)}</span>
            <div className="ve-btns">
              <button className="ve-icon-btn" title="Go to start (Home)" onClick={() => seek(0)}><Icon name="toStart" /></button>
              <button className="ve-icon-btn" title="Back one frame" onClick={() => seek(time - 1 / FPS)}><Icon name="stepBack" /></button>
              <button className="ve-icon-btn ve-play" title="Play / pause (Space)" disabled={!total} onClick={togglePlay}><Icon name={playing ? 'pause' : 'play'} size={18} /></button>
              <button className="ve-icon-btn" title="Forward one frame" onClick={() => seek(time + 1 / FPS)}><Icon name="stepFwd" /></button>
              <button className="ve-icon-btn" title="Go to end (End)" onClick={() => seek(total)}><Icon name="toEnd" /></button>
            </div>
            <span className="ve-tc ve-tc--dim">{timecode(total)}</span>
          </div>
        </section>

        <aside className="ve-panel ve-right">
          <div className="ve-tabs">
            {(['Clip', 'Text', 'Export'] as RightTab[]).map((t) => (
              <button key={t} className={t === rightTab ? 'is-on' : ''} onClick={() => setRightTab(t)}>{t === 'Clip' ? 'Properties' : t === 'Text' ? 'Title' : 'Export'}</button>
            ))}
          </div>
          <div className="ve-panel-body">
            {rightTab === 'Clip' && <ClipInspector clip={selClip} media={selClip ? mediaRef.current.get(selClip.mediaId) : undefined} onPatch={patchClip} />}
            {rightTab === 'Text' && <TextInspector text={selText} onPatch={patchText} onDelete={remove} />}
            {rightTab === 'Export' && (
              <ExportPanel
                seconds={total}
                progress={progress}
                onWav={() => void exportWav()}
                onVideo={(o) => void exportVideo(o)}
                onCancel={() => (cancelExport.current = true)}
              />
            )}
          </div>
        </aside>
      </main>

      <nav className="ve-dock" aria-label="Panels">
        <button className={mp === 'left' && leftTab === 'Project' ? 'is-on' : ''} onClick={() => (setMp('left'), setLeftTab('Project'))}><Icon name="film" size={18} />Media</button>
        <button className={mp === 'left' && leftTab === 'Effects' ? 'is-on' : ''} onClick={() => (setMp('left'), setLeftTab('Effects'))}><Icon name="fx" size={18} />Effects</button>
        <button className={mp === 'right' && rightTab !== 'Export' ? 'is-on' : ''} onClick={() => (setMp('right'), setRightTab(selText ? 'Text' : 'Clip'))}><Icon name="cursor" size={18} />Edit</button>
        <button className={mp === 'right' && rightTab === 'Export' ? 'is-on' : ''} onClick={() => (setMp('right'), setRightTab('Export'))}><Icon name="export" size={18} />Export</button>
      </nav>

      <section className="ve-timeline" aria-label="Timeline">
        <div className="ve-tl-bar">
          <div className="ve-btns">
            <button className="ve-icon-btn" title="Undo (Ctrl+Z)" disabled={!history.current.canUndo} onClick={undo}><Icon name="undo" /></button>
            <button className="ve-icon-btn" title="Redo (Ctrl+Y)" disabled={!history.current.canRedo} onClick={redo}><Icon name="redo" /></button>
            <i className="ve-sep" />
            <button className={`ve-icon-btn${tool === 'select' ? ' is-on' : ''}`} title="Select tool (V)" onClick={() => setTool('select')}><Icon name="cursor" /></button>
            <button className={`ve-icon-btn${tool === 'razor' ? ' is-on' : ''}`} title="Razor tool (C): click a clip to cut it" onClick={() => setTool(tool === 'razor' ? 'select' : 'razor')}><Icon name="razor" /></button>
            <i className="ve-sep" />
            <button className="ve-icon-btn" title="Split at playhead (S)" onClick={split}><Icon name="split" /></button>
            <button className="ve-icon-btn" title="Trim start to playhead (Q)" onClick={() => trimEdge('in')}><Icon name="trimStart" /></button>
            <button className="ve-icon-btn" title="Trim end to playhead (W)" onClick={() => trimEdge('out')}><Icon name="trimEnd" /></button>
            <i className="ve-sep" />
            <button className={`ve-icon-btn${marks.in !== null ? ' is-on' : ''}`} title="Set In point (I)" onClick={() => setMarks((m) => ({ ...m, in: time }))}><Icon name="markIn" /></button>
            <button className={`ve-icon-btn${marks.out !== null ? ' is-on' : ''}`} title="Set Out point (O)" onClick={() => setMarks((m) => ({ ...m, out: time }))}><Icon name="markOut" /></button>
            <button className="ve-icon-btn" title="Cut marked range and close the gap (X)" disabled={marks.in === null || marks.out === null} onClick={cutMarked}><Icon name="rippleCut" /></button>
            <i className="ve-sep" />
            <button className="ve-icon-btn" title="Previous edit (Up)" onClick={() => jumpEdit(-1)}><Icon name="prevEdit" /></button>
            <button className="ve-icon-btn" title="Next edit (Down)" onClick={() => jumpEdit(1)}><Icon name="nextEdit" /></button>
            <i className="ve-sep" />
            <button className="ve-icon-btn" title="Duplicate clip" disabled={!selClip} onClick={duplicate}><Icon name="copy" /></button>
            <button className="ve-icon-btn" title="Move clip earlier" disabled={!selClip} onClick={() => move(-1)}><Icon name="left" /></button>
            <button className="ve-icon-btn" title="Move clip later" disabled={!selClip} onClick={() => move(1)}><Icon name="right" /></button>
            <button className="ve-icon-btn" title="Delete and close gap (Del)" disabled={!selection} onClick={remove}><Icon name="trash" /></button>
            <i className="ve-sep" />
            <button className="ve-icon-btn" title="Add title at playhead" onClick={newText}><Icon name="text" /></button>
          </div>
          <div className="ve-zoom">
            <button className={`ve-icon-btn${snap ? ' is-on' : ''}`} title="Snapping" onClick={() => setSnap(!snap)}><Icon name="magnet" /></button>
            <button className="ve-icon-btn" title="Zoom out (-)" onClick={() => zoomBy(1 / 1.4)}><Icon name="zoomOutLens" /></button>
            <input type="range" min={6} max={240} value={pps} onChange={(e) => zoomTo(Number(e.target.value))} aria-label="Timeline zoom" />
            <button className="ve-icon-btn" title="Zoom in (+)" onClick={() => zoomBy(1.4)}><Icon name="zoomIn" /></button>
            <button className="ve-icon-btn" title="Fit whole project (\\)" onClick={fit}><Icon name="fit" /></button>
            <button className="ve-btn ve-btn--ghost" title="Zoom to selected clip" disabled={!selClip} onClick={zoomSelection}>Sel</button>
          </div>
        </div>
        <div className="ve-tl-wrap">
          <Timeline
            project={project}
            media={mediaRef.current}
            time={time}
            pps={pps}
            playing={playing}
            selection={selection}
            tool={tool}
            snap={snap}
            marks={marks}
            peaksRev={peaksRev}
            scrollRef={tlScrollRef}
            onSelect={setSelection}
            onSeek={seek}
            onCut={cutAt}
            onChange={onTimelineChange}
          />
          <Meter active={mediaList.length > 0} />
        </div>
      </section>
    </div>
  );
}

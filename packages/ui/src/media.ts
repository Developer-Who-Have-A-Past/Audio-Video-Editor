import type { PlayableMedia } from '@editor/engine';
import { uid } from './types.ts';

export interface Imported extends PlayableMedia {
  file: File;
  duration: number;
  width: number;
  height: number;
  /** Per-file gain feeding the master bus (volume and fades are applied here). */
  gain: GainNode;
  /** Separate element for the Clip Monitor so it can show a different frame than the program. */
  sourceEl: HTMLVideoElement;
  /** Peak per 10 ms for the waveform, filled in after decoding. */
  peaks: Float32Array | null;
}

interface Graph {
  ctx: AudioContext;
  master: GainNode;
  analyser: AnalyserNode;
  monitor: GainNode;
  recDest: MediaStreamAudioDestinationNode;
}

let graph: Graph | null = null;

/**
 * One shared audio graph: clip gain -> master -> analyser (meter) -> monitor (speakers).
 * master also feeds recDest, which the video export records, so muting the speakers during export keeps the audio.
 */
export function audioGraph(): Graph {
  if (!graph) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AC();
    const master = ctx.createGain();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    const monitor = ctx.createGain();
    const recDest = ctx.createMediaStreamDestination();
    master.connect(analyser);
    analyser.connect(monitor);
    monitor.connect(ctx.destination);
    master.connect(recDest);
    graph = { ctx, master, analyser, monitor, recDest };
  }
  return graph;
}

function makeElement(url: string): HTMLVideoElement {
  const el = document.createElement('video');
  el.preload = 'auto';
  el.playsInline = true;
  el.src = url;
  return el;
}

async function readMetadata(el: HTMLVideoElement): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    el.onloadedmetadata = () => resolve();
    el.onerror = () => reject(new Error('This browser cannot read that file'));
  });
  if (!Number.isFinite(el.duration)) {
    // Some WebM files report no duration until the end is reached.
    await new Promise<void>((resolve) => {
      el.ontimeupdate = () => {
        el.ontimeupdate = null;
        resolve();
      };
      el.currentTime = 1e7;
    });
    el.currentTime = 0;
  }
}

const AUDIO_EXT = /\.(mp3|wav|ogg|m4a|aac|flac)$/i;

export async function loadMedia(file: File): Promise<Imported> {
  const url = URL.createObjectURL(file);
  try {
    const element = makeElement(url);
    await readMetadata(element);
    const g = audioGraph();
    const gain = g.ctx.createGain();
    g.ctx.createMediaElementSource(element).connect(gain);
    gain.connect(g.master);
    const sourceEl = makeElement(url);
    sourceEl.muted = true;
    const isAudio = (file.type.startsWith('audio') || AUDIO_EXT.test(file.name)) && !element.videoWidth;
    return {
      id: uid(),
      name: file.name,
      kind: isAudio ? 'audio' : 'video',
      element,
      sourceEl,
      file,
      duration: element.duration,
      width: element.videoWidth,
      height: element.videoHeight,
      gain,
      peaks: null,
    };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
}

export function disposeMedia(m: Imported): void {
  m.element.pause();
  m.sourceEl.pause();
  URL.revokeObjectURL(m.element.src);
}

/** Decode the file and store 100 peaks per second. Files without an audio track are left with null peaks. */
export async function computePeaks(m: Imported): Promise<void> {
  try {
    const buf = await audioGraph().ctx.decodeAudioData(await m.file.arrayBuffer());
    const n = Math.max(1, Math.ceil(buf.duration * 100));
    const peaks = new Float32Array(n);
    const data = buf.getChannelData(0);
    const per = Math.max(1, Math.floor(buf.sampleRate / 100));
    for (let i = 0; i < n; i++) {
      let max = 0;
      const end = Math.min(data.length, i * per + per);
      for (let j = i * per; j < end; j += 4) {
        const v = Math.abs(data[j]);
        if (v > max) max = v;
      }
      peaks[i] = max;
    }
    m.peaks = peaks;
  } catch {
    m.peaks = null;
  }
}

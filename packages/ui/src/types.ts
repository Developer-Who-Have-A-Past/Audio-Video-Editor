export type Selection = { type: 'clip' | 'text'; id: string } | null;
export type Workspace = 'Logging' | 'Editing' | 'Audio' | 'Effects' | 'Color';
export const WORKSPACES: Workspace[] = ['Logging', 'Editing', 'Audio', 'Effects', 'Color'];
export type LeftTab = 'Project' | 'Effects';
export type RightTab = 'Clip' | 'Text' | 'Export';

export const uid = () => crypto.randomUUID();
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** HH:MM:SS:FF timecode at 30 frames per second. */
export function timecode(seconds: number, fps = 30): string {
  const s = Math.max(0, seconds);
  const whole = Math.floor(s);
  const frames = Math.min(fps - 1, Math.floor((s - whole) * fps));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(Math.floor(whole / 3600))}:${pad(Math.floor(whole / 60) % 60)}:${pad(whole % 60)}:${pad(frames)}`;
}

/** m:ss.s for short labels. */
export const shortTime = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;

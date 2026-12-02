const PATHS: Record<string, string> = {
  play: 'M8 5v14l11-7z',
  pause: 'M7 5h4v14H7zM13 5h4v14h-4z',
  toStart: 'M6 5v14M18 5l-9 7 9 7z',
  toEnd: 'M18 5v14M6 5l9 7-9 7z',
  stepBack: 'M15 5l-8 7 8 7',
  stepFwd: 'M9 5l8 7-8 7',
  split: 'M12 3v18M8 7l-4 5 4 5M16 7l4 5-4 5',
  undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3',
  redo: 'M15 14l5-5-5-5M20 9H10a6 6 0 000 12h3',
  text: 'M5 6V4h14v2M12 4v16M9 20h6',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  import: 'M12 4v12M7 11l5 5 5-5M5 20h14',
  export: 'M12 16V4M7 9l5-5 5 5M5 20h14',
  film: 'M4 4h16v16H4zM8 4v16M16 4v16M4 9h4M4 15h4M16 9h4M16 15h4',
  audio: 'M4 9v6h4l5 4V5L8 9zM16 9a4 4 0 010 6',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z',
  lock: 'M6 11h12v9H6zM8 11V8a4 4 0 018 0v3',
  copy: 'M9 9h11v11H9zM5 15V4h11',
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  plus: 'M12 5v14M5 12h14',
  fx: 'M4 7h10M18 7h2M4 17h2M10 17h10M14 4v6M8 14v6',
  cursor: 'M5 3l14 8-6 2-2 6z',
  zoomOut: 'M5 12h14',
  chevron: 'M6 9l6 6 6-6',
};

const FILLED = new Set(['play', 'pause']);

export function Icon({ name, size = 16 }: { name: string; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={FILLED.has(name) ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name] ?? ''} />
    </svg>
  );
}

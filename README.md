# Video & Audio Editor: Next.js monorepo

One codebase for the website, an Android app (Capacitor) and a Windows app (Tauri). Editing runs on the device; nothing is uploaded.

```
apps/
  web/        Next.js app, exported as static files (output: 'export')
  android/    Capacitor wrapper around apps/web/out
  desktop/    Tauri wrapper around apps/web/out
packages/
  core/       timeline model, edit commands, undo history (pure TypeScript, tested)
  engine/     preview renderer, audio mixdown and WAV, real-time recorder, fast-export placeholder
  ui/         React editor component
```

## Status: what was checked and what was not

| Part | Status |
| --- | --- |
| `packages/core` | 12 tests pass (`npm test`) |
| `packages/core`, `packages/engine` | Typecheck clean with `tsc` |
| `packages/ui`, `apps/web` | Written but never compiled: Next.js and React types could not be installed where this was written |
| `apps/android`, `apps/desktop` | Configuration written from the Capacitor 7 and Tauri 2 docs, never run |
| Fast export (`engine/src/exportFast.ts`) | Not implemented; the file explains the plan |

Expect to fix small compile errors on first run.

## First run

```
npm install
npm test                      # core tests
npm run typecheck             # core and engine
npm run dev                   # web app at http://localhost:3000
```

## Android

```
npm run build:web                      # creates apps/web/out
npm run add -w @editor/android         # once: creates the android project
npm run android:sync
npm run android:open                   # opens Android Studio
```

Test export on a real phone early: MediaRecorder format support in the Android WebView depends on the Android version.

## Windows

Needs Rust (rustup) and the Microsoft C++ Build Tools. Make an app icon first (a square PNG, 1024 px):

```
npx tauri icon path/to/logo.png    # run inside apps/desktop; creates src-tauri/icons
npm run desktop:dev
npm run desktop:build              # installer in apps/desktop/src-tauri/target/release/bundle
```

## What to build next

1. Port the playback loop, timeline canvas (drag to trim, waveforms) and real-time video export from the single-file prototype (`index.html`) into `packages/ui`.
2. Project save and open (the prototype stores a `.vedit` file and autosaves to IndexedDB).
3. Fast export in `packages/engine/src/exportFast.ts` with mp4box and mp4-muxer in a worker.

## Editor UI

The web editor now follows the layout of Kdenlive and Premiere Pro: menu bar, workspace tabs (Logging, Editing, Audio, Effects, Color), Project Bin and Effects browser on the left, Clip Monitor and Project Monitor in the middle, Properties / Title / Export on the right, and a multi-track timeline (V1, A1, T1) with ruler, waveforms and a level meter.

- Import: button, Ctrl+I, or drop files anywhere in the window
- Timeline: click a clip to select, drag a clip edge to trim, drag a title to move it, click the ruler to seek
- Keys: Space play, S split, Del delete, Ctrl+Z / Ctrl+Y undo and redo, arrows step a frame (Shift = 1 s), Home / End
- Export: video (real time, MP4 or WebM) and WAV from the Export tab

Code: `packages/ui/src` (Editor, Timeline, Panels, MenuBar, media), styles in `apps/web/app/globals.css`.

### Editing tools

| Action | Button / key |
| --- | --- |
| Split at playhead | S |
| Razor tool (click a clip to cut) | C, back to Select with V |
| Trim start / end to playhead (ripple) | Q / W |
| Drag a clip edge to trim | mouse |
| Set In / Out, cut that range and close the gap | I / O, then X |
| Previous / next edit point | Up / Down |
| Zoom in / out | + / -, zoom slider, Ctrl + mouse wheel |
| Fit project / zoom to selected clip | \\ / Sel button |
| Snapping to edges, titles, marks, playhead | magnet button |
| Clip speed 0.25x to 4x | Properties panel |
| Delete (closes the gap), duplicate, move earlier / later | Del, toolbar |

## Windows and Android apps

All three share the same editor. What differs:

- **Base path:** GitHub Pages serves the site under `/<repo-name>`, so `deploy.yml` sets `NEXT_PUBLIC_BASE_PATH`. Local builds and the app builds leave it empty, because the apps load from the root.
- **Saving exports:** the website downloads the file. The Windows app opens a native Save dialog (Tauri dialog and fs plugins, see `apps/desktop/src-tauri`). The Android app writes the file to the cache and opens the share sheet, so you can Save to Files, Drive and so on (Capacitor Filesystem and Share plugins). The code is `packages/ui/src/platform.ts`.
- **Phones:** below 900 px wide the layout becomes a preview, a panel switcher (Media, Effects, Edit, Export) and the timeline. Pinch with two fingers to zoom the timeline, drag clip edges to trim.
- **Video export** records in real time, so on Android the screen is kept awake until it finishes.
- **Drag and drop** of files works in the Windows app (`dragDropEnabled` is off so the page receives drops).

### Build the apps on GitHub

Push a tag, or run the workflow by hand from the Actions tab:

```bash
git tag v1.0.0
git push origin v1.0.0
```

The "Build & Release Desktop and Android" workflow builds the Windows installer (plus macOS and Linux) and a debug `app-debug.apk`, and attaches them to a GitHub Release.

### Build the apps on your computer

```bash
npm install
# Windows (needs Rust and the Microsoft C++ Build Tools)
npm run desktop:dev        # run
npm run desktop:build      # installer in apps/desktop/src-tauri/target/release/bundle

# Android (needs Android Studio and JDK 21)
npm run add -w @editor/android     # once
npm run android:sync
npm run android:open
```

The app icon is a placeholder in `apps/desktop/src-tauri/icons`. Replace it with `npx tauri icon your-logo.png` (inside `apps/desktop`). Change `com.example.videoeditor` in `capacitor.config.ts` and `tauri.conf.json` before publishing to a store.

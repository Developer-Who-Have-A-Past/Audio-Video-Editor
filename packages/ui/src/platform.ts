/** Which shell the editor is running in. The website, the Windows app (Tauri) and the Android app (Capacitor) share this code. */
export type Platform = 'web' | 'tauri' | 'capacitor';

interface TauriGlobal {
  dialog: { save(o: { defaultPath?: string; filters?: { name: string; extensions: string[] }[] }): Promise<string | null> };
  fs: { writeFile(path: string, data: Uint8Array): Promise<void> };
}
interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  registerPlugin<T>(name: string): T;
}
type W = Window & { __TAURI__?: TauriGlobal; Capacitor?: CapacitorGlobal };

export function platform(): Platform {
  if (typeof window === 'undefined') return 'web';
  const w = window as W;
  if (w.__TAURI__) return 'tauri';
  if (w.Capacitor?.isNativePlatform?.()) return 'capacitor';
  return 'web';
}

export type SaveResult = 'saved' | 'shared' | 'downloaded' | 'cancelled';

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

/**
 * Save a finished export.
 * Windows app: native Save dialog. Android app: write to cache and open the share sheet (Save to Files, Drive, WhatsApp...).
 * Website: normal browser download.
 */
export async function saveFile(blob: Blob, name: string): Promise<SaveResult> {
  const w = window as W;
  const kind = platform();

  if (kind === 'tauri' && w.__TAURI__) {
    const ext = name.split('.').pop() ?? '';
    const path = await w.__TAURI__.dialog.save({ defaultPath: name, filters: ext ? [{ name: ext.toUpperCase(), extensions: [ext] }] : [] });
    if (!path) return 'cancelled';
    await w.__TAURI__.fs.writeFile(path, new Uint8Array(await blob.arrayBuffer()));
    return 'saved';
  }

  if (kind === 'capacitor' && w.Capacitor) {
    const fs = w.Capacitor.registerPlugin<{ writeFile(o: { path: string; data: string; directory: string }): Promise<{ uri: string }> }>('Filesystem');
    const share = w.Capacitor.registerPlugin<{ share(o: { title: string; url: string; dialogTitle: string }): Promise<unknown> }>('Share');
    const { uri } = await fs.writeFile({ path: name, data: await toBase64(blob), directory: 'CACHE' });
    try {
      await share.share({ title: name, url: uri, dialogTitle: 'Save or share' });
      return 'shared';
    } catch {
      return 'cancelled';
    }
  }

  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  return 'downloaded';
}

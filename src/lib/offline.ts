// Explicit "Download all for offline" support: talks to the active service worker to check
// how many on-demand game/pack files are cached and to download any missing ones with progress.
import { withRefreshDeadline } from './refreshDeadline';

export interface OfflineStatus {
  cached: number;
  total: number;
}

export interface OfflineProgress {
  done: number;
  total: number;
}

type OfflineReply =
  | { ok: true; cached: number; total: number }
  | { ok: false; error?: string };

const STATUS_TIMEOUT_MS = 10_000;
const DOWNLOAD_TIMEOUT_MS = 95_000;

export const canOfflineDownload = import.meta.env.PROD && 'serviceWorker' in navigator;

async function activeWorker(): Promise<ServiceWorker | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator) || !navigator.serviceWorker) return null;
  const reg = await navigator.serviceWorker.getRegistration?.();
  return reg?.active ?? navigator.serviceWorker.controller ?? null;
}

function askWorker<T>(worker: ServiceWorker, message: unknown, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const { port1, port2 } = new MessageChannel();
    function cleanup() {
      signal.removeEventListener('abort', onAbort);
      port1.onmessage = null;
      port1.onmessageerror = null;
      port1.close();
      port2.close();
    }
    function onAbort() {
      cleanup();
      reject(new Error('The offline request timed out'));
    }
    signal.addEventListener('abort', onAbort);
    port1.onmessage = (event) => {
      cleanup();
      resolve(event.data as T);
    };
    port1.onmessageerror = () => {
      cleanup();
      reject(new Error('Could not reach the app cache'));
    };
    try {
      worker.postMessage(message, [port2]);
    } catch {
      cleanup();
      reject(new Error('Could not reach the app cache'));
    }
  });
}

/** Reports how many on-demand game/pack files are cached offline, or null if unavailable. */
export async function offlineStatus(): Promise<OfflineStatus | null> {
  try {
    return await withRefreshDeadline(STATUS_TIMEOUT_MS, async (signal, check) => {
      const worker = await activeWorker();
      check();
      if (!worker) return null;
      const reply = await askWorker<OfflineReply>(worker, { type: 'OFFLINE_STATUS' }, signal);
      check();
      if (!reply || !reply.ok || typeof reply.cached !== 'number' || typeof reply.total !== 'number') return null;
      return { cached: reply.cached, total: reply.total };
    });
  } catch {
    return null;
  }
}

let inFlight: Promise<OfflineStatus> | undefined;
const progressListeners = new Set<(progress: OfflineProgress) => void>();

/** Downloads all missing on-demand game/pack files into the service worker's runtime cache. */
export function downloadAllOffline(onProgress?: (progress: OfflineProgress) => void): Promise<OfflineStatus> {
  if (onProgress) progressListeners.add(onProgress);
  if (inFlight) {
    return inFlight.finally(() => {
      if (onProgress) progressListeners.delete(onProgress);
    });
  }
  const onMessage = (event: Event) => {
    const data = (event as MessageEvent).data as { type?: unknown; done?: unknown; total?: unknown } | null;
    if (data?.type !== 'OFFLINE_PROGRESS' || typeof data.done !== 'number' || typeof data.total !== 'number') return;
    for (const listener of progressListeners) listener({ done: data.done, total: data.total });
  };
  const sw = typeof navigator !== 'undefined' ? navigator.serviceWorker : undefined;
  sw?.addEventListener?.('message', onMessage);

  const attempt = withRefreshDeadline(DOWNLOAD_TIMEOUT_MS, async (signal, check) => {
    const worker = await activeWorker();
    check();
    if (!worker) throw new Error('Offline caching is not ready yet');
    const reply = await askWorker<OfflineReply>(worker, { type: 'CACHE_ALL_OFFLINE' }, signal);
    check();
    if (!reply || !reply.ok) {
      throw new Error(reply?.error || 'Could not download games for offline use');
    }
    return { cached: reply.cached, total: reply.total };
  }).finally(() => {
    sw?.removeEventListener?.('message', onMessage);
    if (onProgress) progressListeners.delete(onProgress);
    if (inFlight === attempt) inFlight = undefined;
  });
  return inFlight = attempt;
}

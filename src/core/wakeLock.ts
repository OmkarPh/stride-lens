import { useEffect } from 'react';

interface NativeBridge {
  setKeepScreenOn?: (keepOn: boolean) => void;
}

const activeReasons = new Set<string>();
let sentinel: WakeLockSentinel | null = null;
let listenerAttached = false;

function getNativeBridge(): NativeBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { StrideLensNative?: NativeBridge }).StrideLensNative;
}

async function syncWakeLock() {
  const shouldKeepAwake = activeReasons.size > 0;
  getNativeBridge()?.setKeepScreenOn?.(shouldKeepAwake);

  if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;

  if (shouldKeepAwake) {
    if (!sentinel && document.visibilityState === 'visible') {
      try {
        sentinel = await navigator.wakeLock.request('screen');
        sentinel.addEventListener('release', () => {
          sentinel = null;
        });
      } catch {
        // Ignore if battery saver / browser policy denies wake lock.
      }
    }
  } else if (sentinel) {
    const s = sentinel;
    sentinel = null;
    try {
      await s.release();
    } catch {
      // Ignore already-released sentinel.
    }
  }
}

function ensureVisibilityListener() {
  if (listenerAttached || typeof document === 'undefined') return;
  listenerAttached = true;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && activeReasons.size > 0) {
      void syncWakeLock();
    }
  });
}

/** Ref-counted screen wake lock for preview playback, video player, and video export. */
export function setKeepScreenOn(reason: string, active: boolean) {
  ensureVisibilityListener();
  const had = activeReasons.has(reason);
  if (active === had) return;
  if (active) activeReasons.add(reason);
  else activeReasons.delete(reason);
  void syncWakeLock();
}

export function useKeepScreenOn(reason: string, active: boolean) {
  useEffect(() => {
    setKeepScreenOn(reason, active);
    return () => setKeepScreenOn(reason, false);
  }, [reason, active]);
}


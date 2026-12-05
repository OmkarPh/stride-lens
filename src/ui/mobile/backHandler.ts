import { useEffect, useRef } from 'react';

type BackHandler = () => boolean;

const stack: BackHandler[] = [];

/**
 * Registers a LIFO Android hardware-back handler while `active` is true.
 * Return `true` from `onBack` to consume the back press.
 */
export function useBackHandler(active: boolean, onBack: () => void) {
  const ref = useRef(onBack);
  ref.current = onBack;

  useEffect(() => {
    if (!active) return;
    const fn: BackHandler = () => {
      ref.current();
      return true;
    };
    stack.push(fn);
    return () => {
      const idx = stack.lastIndexOf(fn);
      if (idx !== -1) stack.splice(idx, 1);
    };
  }, [active]);
}

export function dispatchTopBackHandler(): boolean {
  for (let i = stack.length - 1; i >= 0; i--) {
    if (stack[i]()) return true;
  }
  return false;
}

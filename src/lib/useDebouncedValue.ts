import { useEffect, useState } from 'react';

/**
 * Lightweight debounce hook (default 250ms) so search inputs feel instant while typing
 * without triggering heavy list filtering or recalculation on every keystroke.
 */
export function useDebouncedValue<T>(value: T, delayMs = 250): T {
  const [debounced, setDebounced] = useState<T>(value);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebounced(value);
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [delayMs, value]);

  return debounced;
}

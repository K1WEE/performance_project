import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Local copy of a value that is saved to the server. Edits show at once and are sent after a short
 * pause (or right away with delayMs 0), so a slider or text box never fights the server echoing an
 * older value back while the user is still changing it.
 */
export function useDraftValue<T>(value: T, onCommit: (next: T) => void, delayMs: number) {
  const [draft, setDraft] = useState<T>(value);
  const pendingRef = useRef<{ value: T } | null>(null);
  const timerRef = useRef<number | null>(null);
  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;

  const valueKey = JSON.stringify(value);
  useEffect(() => {
    if (!pendingRef.current) setDraft(value);
  }, [valueKey]);

  const flush = useCallback(() => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = null;
    const pending = pendingRef.current;
    pendingRef.current = null;
    if (pending) onCommitRef.current(pending.value);
  }, []);

  // Send anything still waiting when the control goes away
  useEffect(() => flush, [flush]);

  const update = (next: T) => {
    setDraft(next);
    if (delayMs <= 0) {
      onCommitRef.current(next);
      return;
    }
    pendingRef.current = { value: next };
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(flush, delayMs);
  };

  return { draft, update, flush };
}

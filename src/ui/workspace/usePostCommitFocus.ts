"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Requests focus for a target after the next committed render when `ready` is
 * true. Focusing in a post-commit effect avoids frame races when the target
 * mounts, unmasks, or becomes enabled as part of the same state update.
 */
export function usePostCommitFocus(
  getTarget: () => HTMLElement | null,
  ready: boolean,
): () => void {
  const pendingRef = useRef(false);
  const [, setTick] = useState(0);

  useEffect(() => {
    if (!pendingRef.current || !ready) {
      return;
    }
    const target = getTarget();
    if (!target) {
      return;
    }
    if (target instanceof HTMLButtonElement && target.disabled) {
      return;
    }
    pendingRef.current = false;
    target.focus();
  });

  return useCallback(() => {
    pendingRef.current = true;
    setTick((tick) => tick + 1);
  }, []);
}

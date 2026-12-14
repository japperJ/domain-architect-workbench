"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

interface NoticeContextValue {
  announce(message: string): void;
}

const NoticeContext = createContext<NoticeContextValue | null>(null);

export function NoticeProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState("");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  const announce = useCallback((next: string) => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
    }
    setMessage("");
    const frame = requestAnimationFrame(() => {
      setMessage(next);
      timerRef.current = setTimeout(() => setMessage(""), 6000);
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  const value = useMemo<NoticeContextValue>(() => ({ announce }), [announce]);

  return (
    <NoticeContext.Provider value={value}>
      {children}
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {message}
      </div>
    </NoticeContext.Provider>
  );
}

export function useNotice(): NoticeContextValue {
  const value = useContext(NoticeContext);
  if (!value) {
    throw new Error("useNotice must be used within NoticeProvider.");
  }
  return value;
}

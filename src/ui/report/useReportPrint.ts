"use client";

import { useCallback, useEffect, useRef } from "react";

import { parseMermaidStatus } from "../mermaidStatus";
import { allMermaidDiagramsSettled } from "../taskReport";

/**
 * Opens the browser print dialog automatically once per loaded Task Report,
 * after the report content renders and every Mermaid diagram has settled
 * (rendered or failed). The returned callback reopens the dialog on demand.
 */
export function useReportPrint(loadKey: string | null) {
  const printedLoadRef = useRef<string | null>(null);

  const printReport = useCallback(() => {
    window.print();
  }, []);

  useEffect(() => {
    if (loadKey === null || printedLoadRef.current === loadKey) {
      return;
    }

    const root = document.querySelector("[data-report-shell]");
    if (!root) {
      return;
    }

    let cancelled = false;
    let scheduled = false;
    let frame: number | null = null;
    let observer: MutationObserver | null = null;

    const diagramStatuses = () =>
      Array.from(root.querySelectorAll("[data-mermaid-diagram]")).map((element) =>
        parseMermaidStatus(element.getAttribute("data-mermaid-status")),
      );

    const schedulePrint = () => {
      if (cancelled || scheduled || printedLoadRef.current === loadKey) {
        return;
      }
      scheduled = true;
      observer?.disconnect();
      observer = null;
      frame = window.requestAnimationFrame(() => {
        if (cancelled || printedLoadRef.current === loadKey) {
          return;
        }
        printedLoadRef.current = loadKey;
        window.print();
      });
    };

    if (allMermaidDiagramsSettled(diagramStatuses())) {
      schedulePrint();
    } else {
      observer = new MutationObserver(() => {
        if (allMermaidDiagramsSettled(diagramStatuses())) {
          schedulePrint();
        }
      });
      observer.observe(root, {
        attributes: true,
        attributeFilter: ["data-mermaid-status"],
        subtree: true,
      });
    }

    return () => {
      cancelled = true;
      observer?.disconnect();
      if (frame !== null) {
        window.cancelAnimationFrame(frame);
      }
    };
  }, [loadKey]);

  return { printReport };
}

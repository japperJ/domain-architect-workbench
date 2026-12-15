"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { AppHeader } from "./AppHeader";
import { NavigationGuardProvider } from "./navigationGuard";
import { NoticeProvider } from "./NoticeProvider";
import { isTaskReportPath } from "./taskReport";
import { ThemeProvider } from "./theme";

/**
 * Applies the shared app chrome and providers to workspace routes. The
 * read-only Task Report intentionally has no header, navigation, theme toggle,
 * or workspace providers, and is locked to the light print palette.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const reportRoute = isTaskReportPath(pathname);

  return (
    <ThemeProvider lockedTheme={reportRoute ? "light" : undefined}>
      {reportRoute ? (
        children
      ) : (
        <NavigationGuardProvider>
          <NoticeProvider>
            <div className="flex min-h-screen flex-col">
              <AppHeader />
              <div className="flex-1">{children}</div>
            </div>
          </NoticeProvider>
        </NavigationGuardProvider>
      )}
    </ThemeProvider>
  );
}

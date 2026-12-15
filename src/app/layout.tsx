import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/newsreader";
import "@fontsource-variable/newsreader/wght-italic.css";
import "@fontsource-variable/inter";
import "@fontsource-variable/inter/wght-italic.css";
import "@fontsource-variable/jetbrains-mono";
import "@fontsource-variable/jetbrains-mono/wght-italic.css";
import "./globals.css";

import { AppHeader } from "@/ui/AppHeader";
import { NavigationGuardProvider } from "@/ui/navigationGuard";
import { NoticeProvider } from "@/ui/NoticeProvider";
import { ThemeProvider } from "@/ui/theme";
import { THEME_INIT_SCRIPT } from "@/ui/theme-script";

export const metadata: Metadata = {
  title: {
    default: "Domain Architect Workbench",
    template: "%s · Domain Architect Workbench",
  },
  description:
    "Local-first drafting desk for right-sizing Tasks and producing proportionate Output Packs of architecture Artifacts.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4eee2" },
    { media: "(prefers-color-scheme: dark)", color: "#12171d" },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="antialiased">
        <ThemeProvider>
          <NavigationGuardProvider>
            <NoticeProvider>
              <div className="flex min-h-screen flex-col">
                <AppHeader />
                <div className="flex-1">{children}</div>
              </div>
            </NoticeProvider>
          </NavigationGuardProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}

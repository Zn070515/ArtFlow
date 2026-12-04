import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { useTheme } from "../../theme/ThemeProvider.js";
import { AmbientBackdrop } from "./AmbientBackdrop.js";

/** A judge is not an organizer: no Console navigation, no account switcher,
 * no participant links. The page keeps only the brand and the judgment
 * context, on the same Ambient OS material as the rest of the platform. */
export function JudgeShell({ children }: { readonly children: ReactNode }) {
  const { theme } = useTheme();
  return (
    <div className="judge-shell console-shell" data-shell="judge" data-theme={theme} data-ambient="judge">
      <a className="skip-link" href="#main">跳到主内容</a>
      <AmbientBackdrop />
      <header className="console-topbar">
        <Link to="/" className="console-brand" aria-label="ArtFlow 首页">
          <span className="console-brand-mark" aria-hidden="true">
            AF
          </span>
          <span className="console-brand-copy">
            <strong>ARTFLOW</strong>
            <small>评委评分</small>
          </span>
        </Link>
        <span className="console-context">评委评分</span>
      </header>
      <main id="main" tabIndex={-1} className="console-main">
        <div className="console-page">{children}</div>
      </main>
    </div>
  );
}

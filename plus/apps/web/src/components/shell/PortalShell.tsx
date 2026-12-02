import { Link, useLocation } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";

import { hasLiveAccess, hasOpsAccess, hasStudioAccess, useSession } from "../../auth/SessionProvider.js";
import { AuroraScene } from "../hero/AuroraScene.js";
import { useReducedMotion } from "../../hooks/useReducedMotion.js";
import { loadPortalFonts } from "../../styles/portalFonts.js";

export function PortalShell({ children }: { readonly children: ReactNode }) {
  const reducedMotion = useReducedMotion();
  const { pathname } = useLocation();
  const { session, logout } = useSession();
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    void loadPortalFonts();
  }, []);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);
  const isEventPage = pathname.startsWith("/e/");
  const isEventsPage = pathname === "/events";
  const subtitle = isEventPage
    ? "活动主页"
    : isEventsPage
      ? "活动目录"
      : pathname === "/"
        ? "活动平台"
        : "赛果公示";
  // The animated ring sits behind the whole viewport; on the long home page it
  // would cross the event cards and feature copy, so the home page keeps the
  // static warm backdrop instead.
  const showAurora = pathname === "/results" || pathname.startsWith("/results/");
  const showStaticBackdrop =
    pathname === "/" || pathname.startsWith("/vote/") || isEventPage || isEventsPage;

  return (
    <div className="app-shell" data-shell="portal" data-theme="afterglow">
      <a className="skip-link" href="#main">跳到主内容</a>
      {showAurora || showStaticBackdrop ? (
        <AuroraScene reducedMotion={reducedMotion || showStaticBackdrop} />
      ) : null}
      <header className="site-header">
        <Link to="/" className="brand" aria-label="ArtFlow 首页">
          <span className="brand-mark" aria-hidden="true">
            AF
          </span>
          <span className="brand-text">
            ARTFLOW
            <small>{subtitle}</small>
          </span>
        </Link>
        <button
          className="nav-toggle"
          type="button"
          aria-expanded={menuOpen}
          aria-controls="portal-nav"
          onClick={() => setMenuOpen((open) => !open)}
        >
          {menuOpen ? "关闭" : "菜单"}
        </button>
        <nav className="nav-links" id="portal-nav" data-open={menuOpen} aria-label="主导航">
          <Link to="/events" className="nav-link">
            活动
          </Link>
          <Link to="/join" className="nav-link">
            报名
          </Link>
          <Link to="/me" className="nav-link">
            我的
          </Link>
          {hasOpsAccess(session) ? (
            <Link to="/ops" className="nav-link">
              运营
            </Link>
          ) : null}
          {hasStudioAccess(session) ? (
            <Link to="/studio" className="nav-link">
              配置
            </Link>
          ) : null}
          {hasLiveAccess(session) ? (
            <Link to="/live" className="nav-link">
              现场
            </Link>
          ) : null}
          {session === null ? (
            <Link to="/login" search={{ next: undefined }} className="nav-link">
              登录
            </Link>
          ) : (
            <button
              className="nav-link"
              type="button"
              onClick={() => {
                void logout();
              }}
            >
              退出
            </button>
          )}
        </nav>
      </header>
      <main id="main" tabIndex={-1} className="site-main">{children}</main>
      <footer className="site-footer">
        <span>ArtFlow</span>
        <nav className="site-footer__links" aria-label="页脚导航">
          <Link to="/events">活动目录</Link>
          <Link to="/me">我的活动</Link>
          <Link to="/login" search={{ next: undefined }}>主办方入口</Link>
        </nav>
        <span>活动运营平台</span>
      </footer>
    </div>
  );
}

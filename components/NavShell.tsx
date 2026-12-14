"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";

/**
 * 侧栏外壳：
 * - 桌面：左侧固定竖栏常显，汉堡条隐藏；
 * - 小屏（≤900px）：竖栏收成抽屉，点汉堡展开；
 *   路由变化、按 Esc、点遮罩或点菜单链接时关闭。
 */
export default function NavShell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [narrow, setNarrow] = useState(false);
  const toggleRef = useRef<HTMLInputElement>(null);
  const pathname = usePathname();

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 900px)");
    function sync() {
      setNarrow(mq.matches);
      if (mq.matches) closeDrawer();
    }
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  function closeDrawer() {
    setOpen(false);
    if (toggleRef.current) toggleRef.current.checked = false;
  }

  useEffect(() => {
    closeDrawer();
  }, [pathname]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setOpen(false);
      if (toggleRef.current) toggleRef.current.checked = false;
    }
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, []);

  useEffect(() => {
    if (!open) return;
    const mq = window.matchMedia("(max-width: 900px)");
    function lock() {
      document.body.style.overflow = mq.matches ? "hidden" : "";
    }
    lock();
    mq.addEventListener("change", lock);
    return () => {
      mq.removeEventListener("change", lock);
      document.body.style.overflow = "";
    };
  }, [open]);

  return (
    <>
      <input
        ref={toggleRef}
        id="nav-toggle"
        className="nav-toggle"
        type="checkbox"
        onChange={(event) => setOpen(event.target.checked)}
      />
      <div className="nav-mobile-bar">
        <label
          htmlFor="nav-toggle"
          className="nav-burger"
          aria-controls="console-nav"
          aria-expanded={open}
          aria-label={open ? "关闭导航菜单" : "打开导航菜单"}
        >
          <span className="nav-icon-open" aria-hidden="true">☰</span>
          <span className="nav-icon-close" aria-hidden="true">✕</span>
        </label>
        <span className="nav-mobile-title">聚成</span>
      </div>
      <label htmlFor="nav-toggle" className="nav-backdrop" aria-hidden="true" />
      <aside
        id="console-nav"
        className={`sidebar${open ? " is-open" : ""}`}
        inert={narrow && !open ? true : undefined}
        onClick={(event) => {
          const el = event.target instanceof Element ? event.target : null;
          if (el?.closest("a")) closeDrawer();
        }}
      >
        {children}
      </aside>
    </>
  );
}

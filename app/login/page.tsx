"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { preconnect } from "react-dom";
import { createBrowserSupabase, isSupabaseConfigured } from "@/lib/supabase/config";
import { isDemoAllowed } from "@/lib/demo";
import { BRAND_SLOGAN } from "@/lib/brand";

export default function LoginPage() {
  const router = useRouter();
  const configured = isSupabaseConfigured();
  if (configured) {
    // 指令165 P0：supabase-js 改为提交时才懒加载（见 onSubmit），登录页首屏
    // 不再背约 259KB（未压缩）的 supabase chunk；先对鉴权域名预连接，抵消
    // 点击登录时懒加载建客户端现建 TLS 的一次往返。仅连接提示，无行为变化。
    preconnect(process.env.NEXT_PUBLIC_SUPABASE_URL!, {
      crossOrigin: "anonymous",
    });
  }
  const demoAllowed = isDemoAllowed();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!configured) {
      setError("登录暂不可用，请联系管理员。");
      return;
    }
    setBusy(true);
    try {
      const supabase = await createBrowserSupabase();
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        setError(`登录失败：${error.message}`);
      } else {
        router.push("/");
        router.refresh();
      }
    } catch (err) {
      setError(`登录失败：${err instanceof Error ? err.message : "未知错误"}`);
    } finally {
      setBusy(false);
    }
  }

  function enterDemo() {
    document.cookie = "demo_role=owner; path=/; max-age=86400";
    router.push("/");
    router.refresh();
  }

  return (
    <main className="login-wrap">
      {/* 指令188：科技装饰层（光点呼吸 + 能量线，纯 CSS、零 JS），读屏与指针均隔离 */}
      <div className="login-tech" aria-hidden="true">
        <span className="tech-dot" />
        <span className="tech-dot" />
        <span className="tech-dot" />
        <span className="tech-dot" />
        <span className="tech-dot" />
        <span className="tech-dot" />
        <span className="tech-line tech-line--a" />
        <span className="tech-line tech-line--b" />
      </div>
      <div className="login-brand">
        <div className="login-brand-name">聚成</div>
        {/* 指令185 模块A：口号定稿 + 逐字墨迹显现（纯 CSS 动画，零新增 JS 逻辑） */}
        {/* 指令189：delay 改由 CSS 变量合成（--ink-base + --i × --ink-step，见 globals-extra.css），
            PC 时序不变（0.25s 起、+75ms/字）；窄屏由媒体查询改变量放慢，不再内联写死。 */}
        <div className="login-brand-slogan login-brand-slogan--ink" aria-label={BRAND_SLOGAN}>
          {BRAND_SLOGAN.split("").map((ch, i) => (
            <span
              key={i}
              className="ink-char"
              style={{ "--i": i } as React.CSSProperties}
              aria-hidden="true"
            >
              {ch}
            </span>
          ))}
        </div>
        <div className="login-brand-en en">JUCHENG</div>
        <div className="login-brand-rule" aria-hidden="true" />
      </div>
      <div className="card form-card login-card">
        <h1 className="page-title login-title">{configured ? "登录聚成后台" : demoAllowed ? "体验聚成经营后台" : "登录暂不可用"}</h1>
        <p className="page-desc">{configured ? "使用分配的邮箱与密码登录。" : demoAllowed
          ? "使用演示数据查看门店经营、工资和报销。进入后可在右上角切换老板、合伙人和店员。"
          : "请联系管理员开通登录服务。"}</p>

        {configured ? <form onSubmit={onSubmit}>
          <div className="field">
            <label htmlFor="email">邮箱</label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
            />
          </div>
          <div className="field">
            <label htmlFor="password">密码</label>
            <input
              id="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
            />
          </div>
          {error ? <p className="error">{error}</p> : null}
          <button type="submit" className="btn" disabled={busy} style={{ width: "100%" }}>
            {busy ? "登录中…" : "登录"}
          </button>
        </form> : null}

        {demoAllowed ? (
          <div style={{ marginTop: 18 }}>
            <button type="button" className={configured ? "btn btn-ghost" : "btn"} onClick={enterDemo} style={{ width: "100%" }}>
              进入演示后台
            </button>
          </div>
        ) : null}
      </div>
    </main>
  );
}

import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useState, type SubmitEvent } from "react";

import { ApiError } from "../api/client.js";
import { fetchOidcConfig } from "../api/auth.js";
import { defaultLanding, useSession } from "../auth/SessionProvider.js";
import { Button } from "../components/ui/Button.js";
import { Input } from "../components/ui/Input.js";

type Mode = "login" | "register";

function safeNext(next: string | undefined): string | null {
  if (next === undefined || !next.startsWith("/") || next.startsWith("//")) return null;
  return next;
}

export function LoginPage() {
  const { next } = useSearch({ from: "/login" });
  const { session, login, verifyMfa, register } = useSession();
  const navigate = useNavigate();
  const [mode, setMode] = useState<Mode>("login");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mfaChallenge, setMfaChallenge] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [oidc, setOidc] = useState<{ enabled: boolean; label?: string }>({ enabled: false });
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const target = safeNext(next);

  useEffect(() => {
    document.title = "登录 · ArtFlow";
  }, []);

  useEffect(() => {
    void fetchOidcConfig().then(setOidc).catch(() => setOidc({ enabled: false }));
  }, []);

  useEffect(() => {
    if (session === null) return;
    void navigate({ to: target ?? defaultLanding(session) });
  }, [session, target, navigate]);

  async function submit(event: SubmitEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);
    if (mode === "register" && password !== confirm) {
      setError("两次输入的密码不一致");
      return;
    }
    setBusy(true);
    try {
      if (mfaChallenge !== null) {
        const verified = await verifyMfa(mfaChallenge, mfaCode);
        await navigate({ to: target ?? defaultLanding(verified) });
        return;
      }
      const result = mode === "login"
        ? await login(username, password)
        : await register(username, password, email.trim() === "" ? undefined : email.trim());
      if ("mfaRequired" in result) {
        setMfaChallenge(result.challenge);
        return;
      }
      await navigate({ to: target ?? defaultLanding(result) });
    } catch (caught) {
      if (caught instanceof ApiError) {
        setError(
          caught.code === "USERNAME_TAKEN"
            ? "这个用户名已被占用，请换一个"
            : caught.status === 401
              ? "用户名或密码错误"
              : caught.message,
        );
      } else {
        setError("网络或服务暂时不可用，请稍后重试");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="auth-page">
      <div className="auth-card">
        <p className="eyebrow">ARTFLOW · ACCOUNT</p>
        <h1 className="auth-title">{mode === "login" ? "登录" : "创建参与者账号"}</h1>
        <p className="auth-copy">
          {mode === "login"
            ? "登录后可以报名、查看审核状态，或进入主办方工作台。"
            : "账号只用于本次活动报名；姓名等信息在报名表中填写。"}
        </p>
        <p className="auth-copy">工作人员账号由主办方提供，请使用收到的账号登录。</p>
        <form className="auth-form" onSubmit={(event) => void submit(event)}>
          <Input
            label="用户名"
            autoComplete="username"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            minLength={3}
            maxLength={64}
            required
          />
          {mfaChallenge === null ? null : (
            <Input
              label="两步验证码"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={mfaCode}
              onChange={(event) => setMfaCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
              minLength={6}
              maxLength={6}
              required
            />
          )}
          {mode === "register" && mfaChallenge === null ? (
            <Input
              label="邮箱（用于找回密码，可选）"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              maxLength={320}
            />
          ) : null}
          <Input
            label="密码"
            type="password"
            autoComplete={mode === "login" ? "current-password" : "new-password"}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            minLength={mode === "register" ? 12 : 1}
            maxLength={128}
            required
          />
          {mode === "register" ? (
            <p className="ui-card__description">密码至少 12 位，避免使用常见口令。</p>
          ) : null}
          {mode === "register" ? (
            <Input
              label="确认密码"
              type="password"
              autoComplete="new-password"
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
              minLength={12}
              maxLength={128}
              required
            />
          ) : null}
          {error === null ? null : (
            <p className="ui-field__error" role="alert">
              {error}
            </p>
          )}
          <Button variant="primary" type="submit" disabled={busy}>
            {busy ? "请稍候…" : mfaChallenge === null ? (mode === "login" ? "登录" : "创建账号") : "验证并登录"}
          </Button>
        </form>
        <div className="auth-switch-group">
          <button
            className="auth-switch"
            type="button"
            onClick={() => {
              setMode(mode === "login" ? "register" : "login");
              setMfaChallenge(null);
              setError(null);
            }}
          >
            {mode === "login" ? "没有账号？创建一个" : "已有账号？去登录"}
          </button>
          {mode === "login" ? (
            <Link to="/forgot" className="auth-switch">忘记密码？</Link>
          ) : null}
          {oidc.enabled && mfaChallenge === null ? (
            <a className="auth-switch" href="/api/auth/oidc/start">
              {oidc.label ?? "统一身份登录"}
            </a>
          ) : null}
        </div>
      </div>
    </section>
  );
}

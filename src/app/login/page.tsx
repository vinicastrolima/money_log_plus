"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Eye, EyeOff, Nfc } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { notificationDestination } from "@/lib/pluggy/notification-link";
import { Brand } from "@/components/brand";
import styles from "./login.module.css";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";

export default function LoginPage() {
  const router = useRouter();
  const supabase = React.useMemo(() => createClient(), []);
  const [mode, setMode] = React.useState<"login" | "signup">("login");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [visible, setVisible] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  function destination() {
    return notificationDestination(new URLSearchParams(window.location.search));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setLoading(true);
    try {
      if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({ email, password });
        if (error) throw error;
        if (data.session) {
          router.replace(destination());
          router.refresh();
          return;
        }
        setMessage("Confira seu e-mail para confirmar o cadastro e entrar.");
        setVisible(false);
        setMode("login");
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (error) throw error;
        router.push(destination());
        router.refresh();
      }
    } catch (err: unknown) {
      setError(traduzErro(getAuthErrorMessage(err)));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="mx-auto grid min-h-dvh max-w-[108rem] grid-cols-1 bg-background pl-(--safe-left) pr-(--safe-right) lg:grid-cols-[1.05fr_1fr] lg:gap-5 lg:py-(--page-y) lg:pl-[max(1.25rem,var(--safe-left))] lg:pr-[max(1.25rem,var(--safe-right))]">
      <section className={styles.artwork} aria-label="Money Log Plus">
        <Brand className="relative z-10 text-white [&_span]:text-white" />
        <div className={styles.illustration} aria-hidden>
          <div className={styles.backCard}>
            <div />
          </div>
          <div className={styles.frontCard}>
            <svg
              className="absolute inset-0 size-full"
              viewBox="0 0 380 235"
              fill="none"
              preserveAspectRatio="none"
            >
              {Array.from({ length: 32 }, (_, i) => (
                <path
                  key={i}
                  d={`M ${42 + i * 8} 250 C 114 ${124 + i * 6} ${340 + i * 2} ${234 - i * 7} 405 ${-75 + i * 8}`}
                  stroke="#ede0ff"
                  strokeOpacity=".42"
                  strokeWidth=".9"
                />
              ))}
            </svg>
            <div className="relative flex items-center justify-between">
              <span className="font-semibold tracking-tight">Money Log+</span>
              <Nfc className="size-6" strokeWidth={1.5} />
            </div>
            <div className={styles.chip} />
            <div className="relative flex items-center justify-between">
              <span className="tracking-[.15em]">
                •••• &nbsp;•••• &nbsp;••••
              </span>
              <div className="flex">
                <i />
                <i />
              </div>
            </div>
          </div>
        </div>
        <h2 className="relative max-w-[13em] text-[clamp(2rem,3.45vw,4.25rem)] leading-[1.06] font-medium tracking-[-.055em]">
          Suas finanças,
          <br />
          <span className="text-[#cca8ff]">no seu ritmo.</span>
        </h2>
      </section>
      <section className="flex min-w-0 items-center justify-center px-[clamp(1rem,6vw,2.5rem)] pt-[calc(var(--page-y)+var(--safe-top))] pb-[calc(var(--page-y)+var(--safe-bottom))]">
        <div className="intro w-full max-w-[24rem]">
          <Brand className="mb-[clamp(1rem,5svh,3rem)] lg:hidden" />
          <div className="mb-[clamp(1rem,3.5svh,2rem)]">
            <h1 className="text-[clamp(1.625rem,7.6vw,2.25rem)] leading-tight font-semibold tracking-[-.05em]">
              {mode === "login" ? "Boas-vindas de volta" : "Crie sua conta"}
            </h1>
            <p className="mt-2 text-[.95rem] leading-6 text-muted">
              {mode === "login"
                ? "Entre para acompanhar suas finanças."
                : "Cadastre seu e-mail e escolha uma senha."}
            </p>
          </div>
          <form onSubmit={handleSubmit} className="space-y-(--page-gap)">
            <div>
              <Label htmlFor="email">E-mail</Label>
              <Input
                id="email"
                className="h-12 bg-card"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="voce@email.com"
                autoComplete="email"
                disabled={loading}
                aria-invalid={Boolean(error)}
                required
              />
            </div>
            <div>
              <Label htmlFor="password">Senha</Label>
              <div className="relative">
                <Input
                  id="password"
                  className="h-12 bg-card pr-12"
                  type={visible ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  autoComplete={
                    mode === "login" ? "current-password" : "new-password"
                  }
                  disabled={loading}
                  aria-invalid={Boolean(error)}
                  minLength={mode === "signup" ? 6 : 1}
                  required
                />
                <button
                  type="button"
                  onClick={() => setVisible(!visible)}
                  aria-label={visible ? "Ocultar senha" : "Mostrar senha"}
                  aria-pressed={visible}
                  className="absolute inset-y-1 right-1 grid size-10 place-items-center rounded-lg text-muted hover:text-primary focus-visible:outline-2 focus-visible:outline-primary"
                >
                  {visible ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
              {mode === "signup" && (
                <p className="mt-1.5 text-xs text-muted">
                  Use pelo menos 6 caracteres.
                </p>
              )}
            </div>

            {(error || message) && (
              <div aria-live="polite">
                {error && (
                  <p
                    role="alert"
                    className="rounded-xl border border-expense/15 bg-expense-bg px-3 py-2.5 text-sm text-expense"
                  >
                    {error}
                  </p>
                )}
                {message && (
                  <p
                    role="status"
                    className="rounded-xl border border-income/15 bg-income-bg px-3 py-2.5 text-sm text-income"
                  >
                    {message}
                  </p>
                )}
              </div>
            )}

            <Button
              type="submit"
              className="mt-2 h-12 w-full text-base"
              disabled={loading}
            >
              {loading
                ? "Aguarde..."
                : mode === "login"
                  ? "Entrar"
                  : "Criar conta"}
              {!loading && <ArrowRight size={18} />}
            </Button>
          </form>

          <p className="mt-(--page-gap) text-center text-sm text-muted">
            {mode === "login" ? "Ainda não tem conta? " : "Já tem uma conta? "}
            <button
              type="button"
              onClick={() => {
                setVisible(false);
                setMode(mode === "login" ? "signup" : "login");
                setError(null);
                setMessage(null);
              }}
              disabled={loading}
              className="rounded font-semibold text-primary underline-offset-4 hover:underline disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              {mode === "login" ? "Criar conta" : "Entrar"}
            </button>
          </p>
        </div>
      </section>
    </main>
  );
}

function getAuthErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === "object" && err !== null) {
    const record = err as { message?: unknown; msg?: unknown };
    if (typeof record.message === "string" && record.message)
      return record.message;
    if (typeof record.msg === "string" && record.msg) return record.msg;
  }
  return "Erro ao autenticar.";
}

function traduzErro(msg: string): string {
  if (msg.includes("Invalid login credentials"))
    return "Email ou senha inválidos.";
  if (msg.includes("already registered"))
    return "Este email já está cadastrado.";
  if (msg.includes("Email not confirmed"))
    return "Confirme seu email antes de entrar.";
  if (msg.includes("Database error"))
    return "Erro no servidor de autenticação. Tente novamente.";
  return msg;
}

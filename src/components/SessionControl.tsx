"use client";

/**
 * Operator session control.
 *
 * Lives in the existing header: a compact "Sign in" affordance that expands
 * into an email/password form, and a sign-out button once a session exists.
 * The session cookie is httpOnly, so this component only ever sees the
 * operator identity returned by /api/auth/session — never the token.
 */

import { useCallback, useEffect, useState } from "react";
import { LogIn, LogOut, ShieldCheck } from "lucide-react";

interface Operator {
  id: string;
  email: string;
  role: string;
}

export default function SessionControl() {
  const [operator, setOperator] = useState<Operator | null>(null);
  const [checked, setChecked] = useState(false);
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/session", { cache: "no-store" });
      const data = await res.json();
      setOperator(data.authenticated ? (data.operator as Operator) : null);
    } catch {
      setOperator(null);
    } finally {
      setChecked(true);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function signIn(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Sign-in failed");
        return;
      }
      setOperator(data.operator as Operator);
      setOpen(false);
      setPassword("");
    } catch {
      setError("Network error — try again");
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    setBusy(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      setOperator(null);
    } finally {
      setBusy(false);
    }
  }

  if (!checked) {
    return <div className="h-9 w-24 animate-pulse rounded-lg bg-slate-800/60" aria-hidden="true" />;
  }

  if (operator) {
    return (
      <div className="flex items-center gap-2">
        <span
          className="hidden items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-xs text-emerald-300 sm:flex"
          title={`Signed in as ${operator.email}`}
        >
          <ShieldCheck className="size-3.5" />
          <span className="max-w-[14rem] truncate font-mono">{operator.email}</span>
        </span>
        <button
          type="button"
          onClick={signOut}
          disabled={busy}
          className="flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:border-slate-500 hover:text-slate-100 disabled:opacity-50"
        >
          <LogOut className="size-3.5" />
          Sign out
        </button>
      </div>
    );
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/20"
      >
        <LogIn className="size-3.5" />
        Operator sign in
      </button>

      {open && (
        <form
          onSubmit={signIn}
          className="absolute right-0 z-30 mt-2 w-72 rounded-xl border border-slate-700 bg-slate-900 p-4 shadow-2xl"
        >
          <p className="mb-3 text-xs text-slate-400">
            Registration requires an operator session. Credentials are set by <code className="text-cyan-300">bun run db:seed</code>.
          </p>
          <label className="block text-xs text-slate-300">
            Email
            <input
              type="email"
              required
              autoComplete="username"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-cyan-400"
            />
          </label>
          <label className="mt-2 block text-xs text-slate-300">
            Password
            <input
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-cyan-400"
            />
          </label>
          {error && (
            <p role="alert" className="mt-2 text-xs text-rose-300">
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={busy}
            className="mt-3 w-full rounded-lg bg-cyan-400 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-cyan-300 disabled:opacity-50"
          >
            {busy ? "Signing in…" : "Sign in"}
          </button>
        </form>
      )}
    </div>
  );
}

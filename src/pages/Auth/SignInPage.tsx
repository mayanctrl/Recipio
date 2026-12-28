import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import * as Checkbox from "@radix-ui/react-checkbox";
import { ArrowLeft, Check, Eye, EyeOff, KeyRound, Loader2, Mail, Moon, Sun } from "lucide-react";
import { toast } from "sonner";
import { BrandLogo } from "@/components/common/BrandLogo";
import { Button } from "@/components/common/Button";
import { Modal } from "@/components/common/Modal";
import { useApp } from "@/context/AppContext";
import { cn } from "@/lib/utils";
import { authService } from "@/services/supabase/authService";

export function SignInPage() {
  const {
    auth,
    signInWithPassword,
    signUpWithPassword,
    signInWithGoogle,
    resolvedTheme,
    setTheme,
  } = useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const redirectTo = (location.state as { from?: string } | null)?.from || "/dashboard";

  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [keepSignedIn, setKeepSignedIn] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const [forgotOpen, setForgotOpen] = useState(false);
  const [resetEmail, setResetEmail] = useState("");
  const [sendingReset, setSendingReset] = useState(false);

  useEffect(() => {
    if (auth.isAuthenticated) {
      navigate(redirectTo, { replace: true });
    }
  }, [auth.isAuthenticated, navigate, redirectTo]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    if (!email.trim()) {
      setErrorMsg("Please enter your email address.");
      return;
    }
    if (mode === "signup" && fullName.trim().length < 2) {
      setErrorMsg("Please enter your full name (at least 2 characters).");
      return;
    }
    if (password.length < 6) {
      setErrorMsg("Password must be at least 6 characters.");
      return;
    }

    setSubmitting(true);
    try {
      if (mode === "signup") {
        const res = await signUpWithPassword(email.trim(), password, fullName.trim());
        if (res.needsEmailConfirmation) {
          setInfoMsg(
            `Confirmation link sent to ${email.trim()}. Please verify your email before signing in.`
          );
          toast.success("Account created", {
            description: "Check your inbox to confirm your email address.",
          });
        } else {
          navigate(redirectTo, { replace: true });
        }
      } else {
        await signInWithPassword(email.trim(), password);
        navigate(redirectTo, { replace: true });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Authentication failed.";
      setErrorMsg(msg);
      toast.error(mode === "signup" ? "Sign up failed" : "Sign in failed", {
        description: msg,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleAuth = async () => {
    setErrorMsg(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Google sign-in is not configured.";
      setErrorMsg(msg);
      toast.error("Google sign-in failed", { description: msg });
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetEmail.trim()) {
      toast.error("Please enter your email address");
      return;
    }
    setSendingReset(true);
    try {
      await authService.resetPasswordForEmail(resetEmail.trim());
      setForgotOpen(false);
      toast.success("Reset instructions sent", {
        description: `If ${resetEmail.trim()} is registered, a recovery link has been sent.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not send reset email.";
      toast.error("Password reset failed", { description: msg });
    } finally {
      setSendingReset(false);
    }
  };

  return (
    <div className="flex min-h-dvh flex-col justify-between bg-[var(--bg-subtle)] px-6 py-8">
      {/* Top Bar */}
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          <ArrowLeft size={15} />
          Back to Recipio
        </Link>

        <button
          type="button"
          aria-label={resolvedTheme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
          onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
          className="btn-press inline-flex size-8 items-center justify-center rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
        >
          {resolvedTheme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
        </button>
      </header>

      {/* Auth Card */}
      <main className="mx-auto my-8 w-full max-w-[400px]">
        <div className="rounded-[16px] border border-[var(--border-input)] bg-[var(--bg-surface)] p-8 shadow-sm">
          <div className="flex flex-col items-center gap-3 text-center">
            <BrandLogo size="lg" variant="on-light" />
            <div>
              <h1 className="text-[24px] font-normal text-[var(--text-primary)]">
                {mode === "signin" ? "Sign in to Recipio" : "Create your account"}
              </h1>
              <p className="mt-1 text-[14px] text-[var(--text-secondary)]">
                Every Purchase. Always Protected.
              </p>
            </div>
          </div>

          {errorMsg && (
            <div className="mt-4 rounded-[8px] border border-red-200 bg-red-50 px-3.5 py-2.5 text-[12.5px] text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              {errorMsg}
            </div>
          )}

          {infoMsg && (
            <div className="mt-4 rounded-[8px] border border-[#99e1c6] bg-[#e8fcf2] px-3.5 py-2.5 text-[12.5px] text-[#1a472a] dark:border-[#1f5c3e] dark:bg-[#0f2c1f] dark:text-[#d1fae5]">
              {infoMsg}
            </div>
          )}

          <form onSubmit={(e) => void handleSubmit(e)} className="mt-6 space-y-4">
            {mode === "signup" && (
              <div>
                <label
                  htmlFor="auth-name"
                  className="mb-1.5 block text-[12px] font-medium text-[var(--text-primary)]"
                >
                  Full Name
                </label>
                <input
                  id="auth-name"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Your full name"
                  className="h-[42px] w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 text-[14px] text-[var(--text-primary)]"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="auth-email"
                className="mb-1.5 block text-[12px] font-medium text-[var(--text-primary)]"
              >
                Email address
              </label>
              <input
                id="auth-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="h-[42px] w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] px-3.5 text-[14px] text-[var(--text-primary)]"
              />
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between text-[12px] font-medium">
                <label htmlFor="auth-password" className="text-[var(--text-primary)]">
                  Password
                </label>
                {mode === "signin" && (
                  <button
                    type="button"
                    onClick={() => {
                      setResetEmail(email);
                      setForgotOpen(true);
                    }}
                    className="text-[#046307] hover:underline dark:text-[#34d399]"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <div className="relative">
                <input
                  id="auth-password"
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 6 characters"
                  className="h-[42px] w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] pl-3.5 pr-10 text-[14px] text-[var(--text-primary)]"
                />
                <button
                  type="button"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
            </div>

            <label className="flex cursor-pointer items-center gap-2.5 pt-0.5">
              <Checkbox.Root
                checked={keepSignedIn}
                onCheckedChange={(v) => setKeepSignedIn(Boolean(v))}
                className={cn(
                  "flex size-4 items-center justify-center rounded-[5px] border transition-colors",
                  keepSignedIn
                    ? "border-[#1a472a] bg-[#1a472a] text-white"
                    : "border-[var(--border-input)] bg-[var(--bg-surface)]"
                )}
              >
                <Checkbox.Indicator>
                  <Check size={12} strokeWidth={3} />
                </Checkbox.Indicator>
              </Checkbox.Root>
              <span className="text-[13.5px] text-[var(--text-secondary)]">
                Keep me signed in
              </span>
            </label>

            <Button type="submit" variant="primary" size="md" className="w-full" disabled={submitting}>
              {submitting ? (
                <>
                  <Loader2 size={16} className="animate-spin" />
                  {mode === "signin" ? "Signing in..." : "Creating account..."}
                </>
              ) : mode === "signin" ? (
                "Sign In"
              ) : (
                "Create Account"
              )}
            </Button>
          </form>

          <div className="my-5 flex items-center gap-3">
            <div className="h-px flex-1 bg-[var(--border-header)]" />
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">or</span>
            <div className="h-px flex-1 bg-[var(--border-header)]" />
          </div>

          <Button
            variant="secondary"
            size="md"
            className="w-full"
            disabled={submitting}
            onClick={() => void handleGoogleAuth()}
          >
            <KeyRound size={16} />
            Continue with Google
          </Button>

          <p className="mt-6 text-center text-[13.5px] text-[var(--text-secondary)]">
            {mode === "signin" ? "New to Recipio? " : "Already have an account? "}
            <button
              type="button"
              onClick={() => {
                setErrorMsg(null);
                setInfoMsg(null);
                setMode((m) => (m === "signin" ? "signup" : "signin"));
              }}
              className="font-medium text-[#046307] hover:underline dark:text-[#34d399]"
            >
              {mode === "signin" ? "Create an account" : "Sign in"}
            </button>
          </p>
        </div>
      </main>

      <footer className="text-center text-[12px] font-medium text-[var(--text-secondary)]">
        Protected with Supabase Auth &amp; Row-Level Security • Recipio
      </footer>

      <Modal
        open={forgotOpen}
        onOpenChange={setForgotOpen}
        title="Reset your password"
        description="Enter your account email and we'll send password reset instructions."
        maxWidthClass="max-w-md"
      >
        <form onSubmit={(e) => void handleForgotSubmit(e)} className="space-y-4">
          <div>
            <label
              htmlFor="reset-email"
              className="mb-1.5 block text-[12px] font-medium text-[var(--text-primary)]"
            >
              Account Email
            </label>
            <div className="relative">
              <Mail
                size={15}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
              />
              <input
                id="reset-email"
                type="email"
                required
                value={resetEmail}
                onChange={(e) => setResetEmail(e.target.value)}
                className="h-[40px] w-full rounded-[8px] border border-[var(--border-input)] bg-[var(--bg-surface)] pl-9 pr-3.5 text-[14px] text-[var(--text-primary)]"
              />
            </div>
          </div>
          <div className="flex items-center justify-end gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={() => setForgotOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={sendingReset}>
              {sendingReset ? "Sending..." : "Send Reset Link"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

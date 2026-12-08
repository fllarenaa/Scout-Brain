"use client";
import { ArrowRight, Server } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { brand } from "@scout/design-tokens";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Spinner } from "@/components/ui/misc";
import { useScout } from "@/lib/scout";

export default function LoginPage() {
  const { user, ready, signIn, register, server, setServer, api } = useScout();
  const router = useRouter();
  const [mode, setMode] = useState<"signin" | "register">("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [serverDraft, setServerDraft] = useState(server);
  const [showServer, setShowServer] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reachable, setReachable] = useState<boolean | null>(null);

  useEffect(() => setServerDraft(server), [server]);
  useEffect(() => {
    if (ready && user) router.replace("/");
  }, [ready, user, router]);
  useEffect(() => {
    let alive = true;
    setReachable(null);
    api.health().then(() => alive && setReachable(true)).catch(() => alive && setReachable(false));
    return () => {
      alive = false;
    };
  }, [api, server]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (serverDraft !== server) setServer(serverDraft);
      if (mode === "signin") await signIn(email, password);
      else await register(name, email, password);
      router.replace("/");
    } catch (err) {
      setError((err as Error).message === "Failed to fetch" || (err as Error).name === "NetworkError" ? `Can't reach the server at ${serverDraft}.` : (err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen">
      <div className="hidden flex-1 flex-col justify-between bg-[#0B0D12] p-12 text-white lg:flex">
        <div className="flex items-center gap-2.5"><Logo /><span className="text-[15px] font-semibold">Scout Brain</span></div>
        <div className="max-w-md">
          <p className="text-[34px] font-semibold leading-[1.15] tracking-tight">{brand.tagline}</p>
          <p className="mt-4 text-[15px] leading-relaxed text-white/60">
            Notes, tasks and documents that follow you from phone to desktop — with an assistant that answers from what you know.
          </p>
        </div>
        <p className="text-[12px] text-white/40">Web · Android · iOS · Windows · macOS · Linux</p>
      </div>
      <div className="flex flex-1 items-center justify-center p-6">
        <form onSubmit={submit} className="w-full max-w-[360px]">
          <div className="mb-8 flex items-center gap-2 lg:hidden"><Logo /><span className="font-semibold">Scout Brain</span></div>
          <h1 className="text-[22px] font-semibold tracking-tight">{mode === "signin" ? "Welcome back" : "Create your account"}</h1>
          <p className="mt-1 text-[13.5px] text-muted">{mode === "signin" ? "Sign in to sync your knowledge." : "One account for all your devices."}</p>
          <div className="mt-7 space-y-4">
            {mode === "register" && (
              <div>
                <Label>Name</Label>
                <Input value={name} onChange={(e) => setName(e.target.value)} required autoComplete="name" />
              </div>
            )}
            <div>
              <Label>Email</Label>
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
            </div>
            <div>
              <Label>Password</Label>
              <Input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={mode === "register" ? 8 : 1}
                autoComplete={mode === "signin" ? "current-password" : "new-password"}
              />
            </div>
            {showServer && (
              <div>
                <Label>Server</Label>
                <Input value={serverDraft} onChange={(e) => setServerDraft(e.target.value)} onBlur={() => setServer(serverDraft)} placeholder="http://localhost:4000" />
              </div>
            )}
            {error && <p className="rounded-md bg-danger/10 px-3 py-2 text-[13px] text-danger">{error}</p>}
            <Button type="submit" variant="primary" size="lg" className="w-full" disabled={busy}>
              {busy ? <Spinner className="border-white/40 border-t-white" /> : <>{mode === "signin" ? "Sign in" : "Create account"} <ArrowRight /></>}
            </Button>
          </div>
          <p className="mt-6 text-center text-[13px] text-muted">
            {mode === "signin" ? "New to Scout Brain? " : "Already have an account? "}
            <button type="button" className="font-medium text-accent" onClick={() => setMode(mode === "signin" ? "register" : "signin")}>
              {mode === "signin" ? "Create an account" : "Sign in"}
            </button>
          </p>
          <button type="button" onClick={() => setShowServer((s) => !s)} className="mx-auto mt-8 flex items-center gap-1.5 text-[12px] text-subtle hover:text-muted">
            <Server className="size-3.5" />
            <span className={reachable === false ? "text-danger" : ""}>{server}</span>
            <span className={`size-1.5 rounded-full ${reachable ? "bg-success" : reachable === false ? "bg-danger" : "bg-border-strong"}`} />
          </button>
        </form>
      </div>
    </div>
  );
}

import { CircleAlertIcon, FlowerIcon, Loader2Icon } from "lucide-react";
import { useState } from "react";
import { redirect, useNavigate } from "react-router";

import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { loadConfig } from "~/lib/config";
import { IrisClient, IrisError, normalizeOrigin } from "~/lib/iris/client";
import { errorMessage } from "~/lib/pool";
import { getLastLogin, getSession, saveSession } from "~/lib/session";

import type { Route } from "./+types/login";

export async function clientLoader() {
  const { irisOrigin } = await loadConfig();
  if (getSession()) throw redirect("/");
  return { fixedOrigin: irisOrigin, lastLogin: getLastLogin() };
}

export default function Login({ loaderData }: Route.ComponentProps) {
  const { fixedOrigin, lastLogin } = loaderData;
  const navigate = useNavigate();
  const [origin, setOrigin] = useState(fixedOrigin ?? lastLogin?.origin ?? "");
  const [username, setUsername] = useState(lastLogin?.username ?? "");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<{ title: string; body: React.ReactNode } | null>(null);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    let normalized: string;
    try {
      normalized = normalizeOrigin(origin);
    } catch {
      setError({ title: "Invalid origin", body: "Enter a URL like https://iris.example.com" });
      return;
    }

    setPending(true);
    try {
      const anonymous = new IrisClient({ origin: normalized });
      const { session_key } = await anonymous.login(username, password);
      const me = await new IrisClient({ origin: normalized, sessionKey: session_key }).me();

      saveSession({ origin: normalized, username: me.name, sessionKey: session_key });
      navigate("/", { replace: true });
    } catch (e) {
      if (e instanceof IrisError && e.isNetworkError) {
        setError({
          title: "Could not reach Iris",
          body: (
            <>
              Check that <code>{normalized}</code> is correct and running. Iris must also allow
              this console's origin: add <code>{window.location.origin}</code> to{" "}
              <code>[ingest].cors_origin</code> in its config.
            </>
          ),
        });
      } else {
        setError({ title: "Login failed", body: errorMessage(e) });
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="bg-muted/40 flex min-h-svh items-center justify-center p-4">
      <Card className="w-full max-w-sm">
        <form onSubmit={onSubmit} className="contents">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <FlowerIcon className="size-5" />
              Iris Gardener
            </CardTitle>
            <CardDescription>Sign in to an Iris instance to manage its photos.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            {error && (
              <Alert variant="destructive">
                <CircleAlertIcon />
                <AlertTitle>{error.title}</AlertTitle>
                <AlertDescription>
                  <p>{error.body}</p>
                </AlertDescription>
              </Alert>
            )}
            <div className="grid gap-2">
              <Label htmlFor="origin">Iris origin</Label>
              <Input
                id="origin"
                type="text"
                inputMode="url"
                placeholder="https://iris.example.com"
                value={origin}
                onChange={(e) => setOrigin(e.target.value)}
                readOnly={fixedOrigin !== null}
                className="read-only:bg-muted read-only:text-muted-foreground"
                autoComplete="url"
                required
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="username">Username</Label>
              <Input
                id="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                required
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                required
              />
            </div>
          </CardContent>
          <CardFooter>
            <Button type="submit" className="w-full" disabled={pending}>
              {pending && <Loader2Icon className="animate-spin" />}
              Sign in
            </Button>
          </CardFooter>
        </form>
      </Card>
    </main>
  );
}

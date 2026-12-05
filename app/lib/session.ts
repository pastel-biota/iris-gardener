import { createContext, useContext, useMemo, useSyncExternalStore } from "react";

import { IrisClient } from "./iris/client";

export interface Session {
  origin: string;
  username: string;
  sessionKey: string;
}

const SESSION_KEY = "iris-gardener:session";
const LAST_LOGIN_KEY = "iris-gardener:last-login";

const listeners = new Set<() => void>();
let cachedRaw: string | null | undefined;
let cachedSession: Session | null = null;

function emit() {
  for (const listener of listeners) listener();
}

export function getSession(): Session | null {
  if (typeof window === "undefined") return null;
  const raw = window.localStorage.getItem(SESSION_KEY);
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    try {
      cachedSession = raw ? (JSON.parse(raw) as Session) : null;
    } catch {
      cachedSession = null;
    }
  }
  return cachedSession;
}

export function saveSession(session: Session) {
  window.localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  window.localStorage.setItem(
    LAST_LOGIN_KEY,
    JSON.stringify({ origin: session.origin, username: session.username }),
  );
  emit();
}

export function clearSession() {
  window.localStorage.removeItem(SESSION_KEY);
  emit();
}

/** The origin / username used last time, to prefill the login form. */
export function getLastLogin(): { origin: string; username: string } | null {
  try {
    const raw = window.localStorage.getItem(LAST_LOGIN_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === SESSION_KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function useSession(): Session | null {
  return useSyncExternalStore(subscribe, getSession, () => null);
}

// --- client context -------------------------------------------------------

const IrisClientContext = createContext<IrisClient | null>(null);
export const IrisClientProvider = IrisClientContext.Provider;

export function useIris(): IrisClient {
  const client = useContext(IrisClientContext);
  if (!client) throw new Error("useIris() must be used within the logged-in layout");
  return client;
}

export function useClientForSession(session: Session | null) {
  return useMemo(
    () =>
      session
        ? new IrisClient({
            origin: session.origin,
            sessionKey: session.sessionKey,
            // Iris keeps sessions in memory: a restart (or the 7-day expiry) invalidates them.
            onUnauthorized: clearSession,
          })
        : null,
    [session],
  );
}

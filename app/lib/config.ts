import { normalizeOrigin } from "./iris/client";
import { clearSession, getSession } from "./session";

export interface ConsoleConfig {
  /** The only Iris this console connects to. `null` lets the user enter one when signing in. */
  irisOrigin: string | null;
}

let config: Promise<ConsoleConfig> | undefined;

async function fetchConfig(): Promise<ConsoleConfig> {
  let irisOrigin: string | null | undefined;
  try {
    const response = await fetch("/config.json", { cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    ({ irisOrigin } = (await response.json()) as Partial<ConsoleConfig>);
  } catch (e) {
    console.error("Failed to load /config.json", e);
    throw new Response(null, {
      status: 500,
      statusText: "Could not load the console's configuration (/config.json).",
    });
  }

  if (!irisOrigin?.trim()) return { irisOrigin: null };
  try {
    return { irisOrigin: normalizeOrigin(irisOrigin) };
  } catch {
    throw new Response(null, {
      status: 500,
      statusText: `The Iris origin configured for this console is not a valid URL: ${irisOrigin}`,
    });
  }
}

/**
 * The deployment's configuration, set by whoever serves the console (see "Docker" in the README).
 * Also signs out of an Iris that the console is no longer meant for.
 */
export async function loadConfig(): Promise<ConsoleConfig> {
  config ??= fetchConfig().catch((e) => {
    config = undefined; // Retry on the next navigation.
    throw e;
  });
  const loaded = await config;

  const session = getSession();
  if (loaded.irisOrigin && session && session.origin !== loaded.irisOrigin) clearSession();
  return loaded;
}

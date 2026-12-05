// The HTTP contract between the harness page and the dev-server plugin
// (server/harness-plugin.ts). Both sides import these types.

import type { Harness } from "./schema";

/** Mount point of the dev-server endpoints. */
export const HARNESS_API = "/__harness";

export type HarnessSource =
  | { status: "ok"; harness: Harness; hash: string }
  | { status: "missing" }
  /** The file exists but is not valid JSON or not a valid harness. */
  | { status: "invalid"; problems: string[]; hash: string };

export interface HarnessState {
  /** Absolute path of the repository on the dev server. */
  repo: string;
  source: HarnessSource;
  /** Current on-disk content of every generated file (`null` = missing). */
  outputs: { path: string; content: string | null }[];
}

/** PUT {HARNESS_API}/harness */
export interface SaveRequest {
  /** Hash of the harness.json this edit started from, or `null` if it did not exist. */
  baseHash: string | null;
  harness: Harness;
}

export type SaveError =
  | { error: "conflict"; state: HarnessState }
  | { error: "invalid"; problems: string[] }
  | { error: "other"; message: string };

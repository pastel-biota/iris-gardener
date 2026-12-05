// Dev-server endpoints that let the harness page read and write a repository's
// harness (harness/harness.json) and the Markdown generated from it.
//
// The console itself is a static SPA, but the harness lives in a git checkout on
// the dev machine, so this only exists under `pnpm dev` (`apply: "serve"`).
// It only ever touches HARNESS_PATH and OUTPUT_PATHS inside the configured repo.

import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { BlockList, isIP } from "node:net";
import path from "node:path";

import type { Plugin } from "vite";

import type { HarnessSource, HarnessState, SaveError } from "../app/lib/harness/protocol";
import { HARNESS_API } from "../app/lib/harness/protocol";
import { OUTPUT_PATHS, renderHarness } from "../app/lib/harness/render";
import { HARNESS_PATH, HarnessError, parseHarness, serializeHarness } from "../app/lib/harness/schema";

export interface HarnessPluginOptions {
  /** Repository whose harness is managed. Relative paths resolve against the Vite root. */
  repo: string;
  /**
   * Extra client addresses allowed besides loopback, as IPs or CIDR ranges
   * (e.g. `["192.168.1.20", "10.73.10.0/24"]`). Loopback is always allowed.
   */
  allowedIps?: readonly string[];
}

const MAX_BODY_BYTES = 1024 * 1024;

export function harnessPlugin(options: HarnessPluginOptions): Plugin {
  return {
    name: "iris-gardener:harness",
    apply: "serve",
    configureServer(server) {
      const repo = path.resolve(server.config.root, options.repo);
      const allowed = buildAllowList(options.allowedIps ?? []);
      if (options.allowedIps?.length) {
        server.config.logger.info(`  harness API also allows: ${options.allowedIps.join(", ")}`);
      }
      server.middlewares.use(HARNESS_API, (req, res, next) => {
        handle(repo, allowed, req, res).catch((error: unknown) => {
          if (res.headersSent) return next(error);
          sendJson(res, 500, { error: "other", message: String(error) } satisfies SaveError);
        });
      });
    },
  };
}

async function handle(repo: string, allowed: BlockList, req: IncomingMessage, res: ServerResponse) {
  // The dev server may listen on every interface (`--host`), but AGENTS.md steers coding
  // agents, so only this machine (including SSH port forwards, which arrive on loopback)
  // and explicitly allowed addresses may read or write it.
  const address = req.socket.remoteAddress;
  if (!isAllowedClient(allowed, address)) {
    return sendJson(res, 403, {
      error: "other",
      message: `The harness API doesn't accept ${address ?? "this client"}; add it to HARNESS_ALLOWED_IPS`,
    } satisfies SaveError);
  }

  const route = `${req.method} ${(req.url ?? "/").split("?")[0]}`;

  if (route === "GET /state") {
    return sendJson(res, 200, await readState(repo));
  }

  if (route === "PUT /harness") {
    if (!isSameOriginJson(req)) return sendJson(res, 403, { error: "other", message: "Cross-origin or non-JSON request" });

    let body: { baseHash?: unknown; harness?: unknown };
    try {
      body = JSON.parse(await readBody(req));
    } catch (error) {
      return sendJson(res, 400, { error: "other", message: `Bad request body: ${error}` } satisfies SaveError);
    }

    let harness;
    try {
      harness = parseHarness(body.harness);
    } catch (error) {
      if (error instanceof HarnessError) {
        return sendJson(res, 422, { error: "invalid", problems: error.problems } satisfies SaveError);
      }
      throw error;
    }

    // Optimistic concurrency: harness.json may also be edited by hand or by an agent.
    const current = await readSource(repo);
    const currentHash = current.status === "missing" ? null : current.hash;
    if (currentHash !== (body.baseHash ?? null)) {
      return sendJson(res, 409, { error: "conflict", state: await readState(repo) } satisfies SaveError);
    }

    await writeAtomic(path.join(repo, HARNESS_PATH), serializeHarness(harness));
    for (const file of renderHarness(harness)) {
      if (!(OUTPUT_PATHS as readonly string[]).includes(file.path)) {
        throw new Error(`Renderer produced an unexpected path: ${file.path}`);
      }
      await writeAtomic(path.join(repo, file.path), file.content);
    }
    return sendJson(res, 200, await readState(repo));
  }

  sendJson(res, 404, { error: "other", message: `No harness endpoint: ${route}` } satisfies SaveError);
}

async function readState(repo: string): Promise<HarnessState> {
  return {
    repo,
    source: await readSource(repo),
    outputs: await Promise.all(
      OUTPUT_PATHS.map(async (p) => ({ path: p, content: await readOptional(path.join(repo, p)) })),
    ),
  };
}

async function readSource(repo: string): Promise<HarnessSource> {
  const raw = await readOptional(path.join(repo, HARNESS_PATH));
  if (raw === null) return { status: "missing" };

  const hash = createHash("sha256").update(raw).digest("hex").slice(0, 16);
  try {
    return { status: "ok", harness: parseHarness(JSON.parse(raw)), hash };
  } catch (error) {
    const problems = error instanceof HarnessError ? error.problems : [`Not valid JSON: ${error}`];
    return { status: "invalid", problems, hash };
  }
}

async function readOptional(file: string): Promise<string | null> {
  try {
    return await readFile(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

async function writeAtomic(file: string, content: string) {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, content, "utf8");
  await rename(tmp, file);
}

/**
 * The dev server listens on localhost, but any web page could still send it a
 * request. Requiring a JSON content type forces a CORS preflight for
 * cross-origin requests, and the Origin check rejects the rest.
 */
function isSameOriginJson(req: IncomingMessage): boolean {
  if (!req.headers["content-type"]?.startsWith("application/json")) return false;
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

/** Loopback plus the configured entries. Throws on a malformed entry so a typo fails at startup. */
function buildAllowList(entries: readonly string[]): BlockList {
  const list = new BlockList();
  list.addSubnet("127.0.0.0", 8, "ipv4");
  list.addAddress("::1", "ipv6");

  for (const raw of entries) {
    const entry = raw.trim();
    const [address, prefix, ...rest] = entry.split("/");
    const version = isIP(address);
    const bits = version === 4 ? 32 : 128;
    const length = prefix === undefined ? bits : Number(prefix);
    if (!version || rest.length > 0 || !/^\d+$/.test(prefix ?? String(bits)) || length > bits) {
      throw new Error(`Invalid harness allowed IP "${raw}": expected an IP address or CIDR range`);
    }
    list.addSubnet(address, length, version === 4 ? "ipv4" : "ipv6");
  }
  return list;
}

/** IPv4 clients on a dual-stack socket show up as `::ffff:a.b.c.d`; BlockList matches those against IPv4 rules. */
function isAllowedClient(allowed: BlockList, address: string | undefined): boolean {
  const version = address ? isIP(address) : 0;
  if (!address || !version) return false;
  return allowed.check(address, version === 4 ? "ipv4" : "ipv6");
}

/** Comma- or whitespace-separated list from an environment variable. */
export function parseAllowedIps(value: string | undefined): string[] {
  return (value ?? "").split(/[\s,]+/).filter(Boolean);
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error("Body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("cache-control", "no-store");
  res.end(JSON.stringify(body));
}

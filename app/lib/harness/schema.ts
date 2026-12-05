// The harness: the rules, architecture and checks that coding agents follow in a
// repository. It is stored as `harness/harness.json` in that repository, and the
// Markdown that agents read (AGENTS.md, CLAUDE.md) is generated from it.
//
// This module is shared by the browser (editing, preview) and by the dev-server
// plugin (reading / writing files), so it must stay free of DOM and Node APIs.

export const HARNESS_VERSION = 1;

/** Where the harness lives, relative to the repository root. */
export const HARNESS_PATH = "harness/harness.json";

export type Strength = "must" | "should";

export interface Harness {
  version: typeof HARNESS_VERSION;
  project: Project;
  /** Invariants of the whole system. Breaking one is a design change, not a code change. */
  principles: Principle[];
  architecture: Architecture;
  /** Coding rules. A rule with `paths` only applies to those files. */
  rules: Rule[];
  /** Commands that must pass before work is handed back. */
  checks: Check[];
  /** Free-form sections appended at the end (local setup, known issues, ...). */
  sections: Section[];
}

export interface Project {
  name: string;
  /** One paragraph: what the project is and what it is not. Markdown. */
  summary: string;
  /** How the project is developed (who writes code, who reviews, the baseline). Markdown. */
  development: string;
}

export interface Principle {
  id: string;
  title: string;
  /** Markdown. */
  body: string;
}

export interface Architecture {
  /** Markdown. */
  overview: string;
  modules: ArchModule[];
}

export interface ArchModule {
  /** A path or glob in the repository, e.g. `src/tag/`. */
  path: string;
  /** What the module is responsible for. Markdown, one or two sentences. */
  role: string;
}

export interface Rule {
  id: string;
  title: string;
  strength: Strength;
  /** Markdown. */
  body: string;
  /** Globs the rule is limited to. Empty means the whole repository. */
  paths: string[];
  /** What enforces the rule mechanically (e.g. "clippy.toml"). Empty when only review does. */
  enforcedBy: string;
}

export interface Check {
  id: string;
  title: string;
  command: string;
  /** Markdown: when to run it, known failures, caveats. */
  note: string;
}

export interface Section {
  id: string;
  title: string;
  /** Markdown. */
  body: string;
}

export function emptyHarness(name = "Project"): Harness {
  return {
    version: HARNESS_VERSION,
    project: { name, summary: "", development: "" },
    principles: [],
    architecture: { overview: "", modules: [] },
    rules: [],
    checks: [],
    sections: [],
  };
}

// --- validation -------------------------------------------------------------
//
// harness.json may also be edited by hand or by an agent, so it is validated
// on every read. Errors carry a JSON path so they can be fixed in the file.

export class HarnessError extends Error {
  constructor(readonly problems: string[]) {
    super(`Invalid harness:\n${problems.map((p) => `- ${p}`).join("\n")}`);
    this.name = "HarnessError";
  }
}

const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

class Reader {
  problems: string[] = [];

  obj(value: unknown, at: string): Record<string, unknown> {
    if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      return value as Record<string, unknown>;
    }
    this.problems.push(`${at}: expected an object`);
    return {};
  }

  str(value: unknown, at: string, { required = false } = {}): string {
    if (typeof value !== "string") {
      this.problems.push(`${at}: expected a string`);
      return "";
    }
    if (required && value.trim() === "") this.problems.push(`${at}: must not be empty`);
    return value;
  }

  arr<T>(value: unknown, at: string, item: (value: unknown, at: string) => T): T[] {
    if (!Array.isArray(value)) {
      this.problems.push(`${at}: expected an array`);
      return [];
    }
    return value.map((entry, i) => item(entry, `${at}[${i}]`));
  }

  id(value: unknown, at: string): string {
    const id = this.str(value, at, { required: true });
    if (id && !ID_PATTERN.test(id)) this.problems.push(`${at}: "${id}" must be kebab-case`);
    return id;
  }

  uniqueIds(items: { id: string }[], at: string) {
    const seen = new Set<string>();
    for (const { id } of items) {
      if (seen.has(id)) this.problems.push(`${at}: duplicate id "${id}"`);
      seen.add(id);
    }
  }
}

/** Validates untrusted JSON as a harness. Throws {@link HarnessError} listing every problem. */
export function parseHarness(input: unknown): Harness {
  const r = new Reader();
  const root = r.obj(input, "$");

  if (root.version !== HARNESS_VERSION) {
    r.problems.push(`$.version: expected ${HARNESS_VERSION}, got ${JSON.stringify(root.version)}`);
  }

  const project = r.obj(root.project, "$.project");
  const architecture = r.obj(root.architecture, "$.architecture");

  const harness: Harness = {
    version: HARNESS_VERSION,
    project: {
      name: r.str(project.name, "$.project.name", { required: true }),
      summary: r.str(project.summary, "$.project.summary"),
      development: r.str(project.development, "$.project.development"),
    },
    principles: r.arr(root.principles, "$.principles", (v, at) => {
      const o = r.obj(v, at);
      return {
        id: r.id(o.id, `${at}.id`),
        title: r.str(o.title, `${at}.title`, { required: true }),
        body: r.str(o.body, `${at}.body`),
      };
    }),
    architecture: {
      overview: r.str(architecture.overview, "$.architecture.overview"),
      modules: r.arr(architecture.modules, "$.architecture.modules", (v, at) => {
        const o = r.obj(v, at);
        return {
          path: r.str(o.path, `${at}.path`, { required: true }),
          role: r.str(o.role, `${at}.role`),
        };
      }),
    },
    rules: r.arr(root.rules, "$.rules", (v, at) => {
      const o = r.obj(v, at);
      const strength = o.strength;
      if (strength !== "must" && strength !== "should") {
        r.problems.push(`${at}.strength: expected "must" or "should"`);
      }
      return {
        id: r.id(o.id, `${at}.id`),
        title: r.str(o.title, `${at}.title`, { required: true }),
        strength: strength === "should" ? "should" : "must",
        body: r.str(o.body, `${at}.body`),
        paths: r.arr(o.paths, `${at}.paths`, (p, pat) => r.str(p, pat, { required: true })),
        enforcedBy: r.str(o.enforcedBy, `${at}.enforcedBy`),
      };
    }),
    checks: r.arr(root.checks, "$.checks", (v, at) => {
      const o = r.obj(v, at);
      return {
        id: r.id(o.id, `${at}.id`),
        title: r.str(o.title, `${at}.title`, { required: true }),
        command: r.str(o.command, `${at}.command`, { required: true }),
        note: r.str(o.note, `${at}.note`),
      };
    }),
    sections: r.arr(root.sections, "$.sections", (v, at) => {
      const o = r.obj(v, at);
      return {
        id: r.id(o.id, `${at}.id`),
        title: r.str(o.title, `${at}.title`, { required: true }),
        body: r.str(o.body, `${at}.body`),
      };
    }),
  };

  r.uniqueIds(harness.principles, "$.principles");
  r.uniqueIds(harness.rules, "$.rules");
  r.uniqueIds(harness.checks, "$.checks");
  r.uniqueIds(harness.sections, "$.sections");

  if (r.problems.length > 0) throw new HarnessError(r.problems);
  return harness;
}

/** The canonical on-disk form: stable key order (from the types above), 2-space indent. */
export function serializeHarness(harness: Harness): string {
  return `${JSON.stringify(harness, null, 2)}\n`;
}

/** Turns a title into an id candidate, e.g. "Use ScopedPath" -> "use-scopedpath". */
export function slugify(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

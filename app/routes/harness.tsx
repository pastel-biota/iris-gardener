import {
  CircleAlertIcon,
  FlowerIcon,
  FolderGitIcon,
  ImagesIcon,
  Loader2Icon,
  RefreshCwIcon,
  SaveIcon,
  Undo2Icon,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { toast } from "sonner";

import {
  ArchitectureEditor,
  ChecksEditor,
  OutputStatusBadge,
  PrinciplesEditor,
  ProjectEditor,
  RulesEditor,
  SectionsEditor,
  count,
  type OutputStatus,
} from "~/components/harness/editors";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card";
import { Skeleton } from "~/components/ui/skeleton";
import { HarnessApiError, useHarnessState, useSaveHarness } from "~/lib/harness/client";
import type { HarnessState } from "~/lib/harness/protocol";
import { renderHarness } from "~/lib/harness/render";
import { HARNESS_PATH, HarnessError, emptyHarness, parseHarness, type Harness } from "~/lib/harness/schema";
import { cn } from "~/lib/utils";

import type { Route } from "./+types/harness";

export const meta: Route.MetaFunction = () => [{ title: "Harness · Iris Gardener" }];

const TABS = [
  { id: "project", label: "Project" },
  { id: "principles", label: "Principles" },
  { id: "architecture", label: "Architecture" },
  { id: "rules", label: "Rules" },
  { id: "checks", label: "Checks" },
  { id: "sections", label: "Sections" },
  { id: "output", label: "Output" },
] as const;
type Tab = (typeof TABS)[number]["id"];

export default function HarnessPage() {
  const state = useHarnessState();

  return (
    <div className="flex min-h-svh flex-col">
      <header className="bg-background/95 supports-[backdrop-filter]:bg-background/70 sticky top-0 z-30 border-b backdrop-blur">
        <div className="flex h-14 items-center gap-3 px-4">
          <FlowerIcon className="size-5" />
          <span className="font-semibold">Iris Gardener</span>
          <span className="text-muted-foreground">/</span>
          <span className="font-medium">Harness</span>
          {state.data && (
            <span className="text-muted-foreground hidden items-center gap-1.5 truncate text-sm sm:flex">
              <FolderGitIcon className="size-3.5" />
              {state.data.repo}
            </span>
          )}
          <Button variant="ghost" size="sm" className="ml-auto" asChild>
            <Link to="/">
              <ImagesIcon />
              Photos
            </Link>
          </Button>
        </div>
      </header>

      {state.isPending ? (
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-3 p-6">
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-40 w-full" />
        </div>
      ) : state.isError ? (
        <Unavailable error={state.error} onRetry={() => void state.refetch()} />
      ) : (
        <Loaded state={state.data} onReload={() => void state.refetch()} />
      )}
    </div>
  );
}

function Unavailable({ error, onRetry }: { error: Error; onRetry: () => void }) {
  const devOnly = error instanceof HarnessApiError && error.isUnavailable;
  return (
    <div className="mx-auto w-full max-w-3xl p-6">
      <Alert variant={devOnly ? "default" : "destructive"}>
        <CircleAlertIcon />
        <AlertTitle>{devOnly ? "The harness manager needs the dev server" : "Couldn't load the harness"}</AlertTitle>
        <AlertDescription>
          {devOnly ? (
            <p>
              It reads and writes files in the repository checkout, which only <code>pnpm dev</code> can do. Set{" "}
              <code>HARNESS_REPO</code> to point it at a repository other than <code>../iris</code>.
            </p>
          ) : (
            <p>{error.message}</p>
          )}
          <Button variant="outline" size="sm" className="mt-2" onClick={onRetry}>
            <RefreshCwIcon />
            Retry
          </Button>
        </AlertDescription>
      </Alert>
    </div>
  );
}

function Loaded({ state, onReload }: { state: HarnessState; onReload: () => void }) {
  const { source } = state;

  if (source.status === "invalid") {
    return (
      <div className="mx-auto w-full max-w-3xl p-6">
        <Alert variant="destructive">
          <CircleAlertIcon />
          <AlertTitle>
            <code>{HARNESS_PATH}</code> is invalid
          </AlertTitle>
          <AlertDescription>
            <p>It was probably edited by hand. Fix these in the file, then reload:</p>
            <ul className="mt-1 list-disc pl-5 font-mono text-xs">
              {source.problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
            <Button variant="outline" size="sm" className="mt-2" onClick={onReload}>
              <RefreshCwIcon />
              Reload
            </Button>
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  // Remount the editor whenever the file on disk changes, so the draft starts from it.
  const key = source.status === "ok" ? source.hash : "missing";
  return <Editor key={key} state={state} onReload={onReload} />;
}

function Editor({ state, onReload }: { state: HarnessState; onReload: () => void }) {
  const { source } = state;
  const base = source.status === "ok" ? source.harness : null;
  const baseHash = source.status === "ok" ? source.hash : null;
  const repoName = state.repo.split("/").filter(Boolean).pop() ?? "Project";

  const [draft, setDraft] = useState<Harness | null>(base);
  // In the URL, so it survives the remount after a save (and reloads).
  const [params, setParams] = useSearchParams();
  const tab: Tab = TABS.find((t) => t.id === params.get("tab"))?.id ?? "project";
  const setTab = (next: Tab) => setParams({ tab: next }, { replace: true });
  const [conflict, setConflict] = useState<HarnessState | null>(null);
  const save = useSaveHarness();

  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(base), [draft, base]);
  const problems = useMemo(() => {
    if (!draft) return [];
    try {
      parseHarness(draft);
      return [];
    } catch (error) {
      return error instanceof HarnessError ? error.problems : [String(error)];
    }
  }, [draft]);

  // What the generated files should contain for the harness on disk (not the draft).
  const outputs = useMemo(() => {
    const expected = base ? renderHarness(base) : [];
    return state.outputs.map((file) => {
      const want = expected.find((e) => e.path === file.path)?.content;
      const status: OutputStatus =
        file.content === null ? "missing" : want !== undefined && want === file.content ? "in-sync" : "stale";
      return { ...file, status };
    });
  }, [base, state.outputs]);
  const outputsStale = base !== null && outputs.some((o) => o.status !== "in-sync");

  const submit = useCallback(
    (harness: Harness, hash: string | null) => {
      save.mutate(
        { baseHash: hash, harness },
        {
          onSuccess: () => {
            setConflict(null);
            toast.success("Saved the harness and regenerated AGENTS.md / CLAUDE.md");
          },
          onError: (error) => {
            if (error instanceof HarnessApiError && error.body?.error === "conflict") {
              setConflict(error.body.state);
            } else if (error instanceof HarnessApiError && error.body?.error === "invalid") {
              toast.error(`Invalid harness: ${error.body.problems[0]}`);
            } else {
              toast.error(`Couldn't save: ${error.message}`);
            }
          },
        },
      );
    },
    [save],
  );

  const canSave = draft !== null && dirty && problems.length === 0 && !save.isPending && !conflict;

  // ⌘S / Ctrl+S
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === "s") {
        event.preventDefault();
        if (canSave) submit(draft!, baseHash);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canSave, draft, baseHash, submit]);

  // Don't lose unsaved edits on reload / close.
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  if (!draft) {
    return (
      <div className="mx-auto w-full max-w-3xl p-6">
        <Card>
          <CardHeader>
            <CardTitle>No harness yet</CardTitle>
            <CardDescription>
              <code>{state.repo}</code> has no <code>{HARNESS_PATH}</code>. Start an empty one; nothing is written
              until you save.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button onClick={() => setDraft(emptyHarness(repoName))}>Start a harness</Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const counts = count(draft);

  return (
    <div className="mx-auto grid w-full max-w-6xl flex-1 gap-6 p-6 md:grid-cols-[12rem_1fr]">
      <nav className="flex flex-row flex-wrap gap-1 md:sticky md:top-20 md:flex-col md:self-start">
        {TABS.map((t) => {
          const n = t.id in counts ? counts[t.id as keyof typeof counts] : null;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={cn(
                "hover:bg-muted flex items-center justify-between gap-2 rounded-md px-3 py-1.5 text-left text-sm",
                tab === t.id && "bg-muted font-medium",
              )}
            >
              {t.label}
              {n !== null && <span className="text-muted-foreground text-xs tabular-nums">{n}</span>}
              {t.id === "output" && outputsStale && <span className="bg-destructive size-1.5 rounded-full" />}
            </button>
          );
        })}
      </nav>

      <main className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-lg font-semibold">{TABS.find((t) => t.id === tab)?.label}</h1>
          <div className="ml-auto flex items-center gap-2">
            {problems.length > 0 ? (
              <Badge variant="destructive">{problems.length} problem(s)</Badge>
            ) : dirty ? (
              <Badge variant="outline">Unsaved changes</Badge>
            ) : (
              <Badge variant="secondary">Saved</Badge>
            )}
            <Button variant="ghost" size="sm" disabled={!dirty || save.isPending} onClick={() => setDraft(base)}>
              <Undo2Icon />
              Revert
            </Button>
            <Button size="sm" disabled={!canSave} onClick={() => submit(draft, baseHash)}>
              {save.isPending ? <Loader2Icon className="animate-spin" /> : <SaveIcon />}
              Save
            </Button>
          </div>
        </div>

        {conflict && (
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertTitle>
              <code>{HARNESS_PATH}</code> changed on disk while you were editing
            </AlertTitle>
            <AlertDescription>
              <p>Someone (or an agent) saved it after this page loaded it.</p>
              <div className="mt-2 flex gap-2">
                <Button variant="outline" size="sm" onClick={onReload}>
                  Discard my edits and load theirs
                </Button>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => {
                    const theirs = conflict.source;
                    setConflict(null);
                    submit(draft, theirs.status === "missing" ? null : theirs.hash);
                  }}
                >
                  Overwrite with mine
                </Button>
              </div>
            </AlertDescription>
          </Alert>
        )}

        {problems.length > 0 && (
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertTitle>Fix these before saving</AlertTitle>
            <AlertDescription>
              <ul className="list-disc pl-5 font-mono text-xs">
                {problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
        )}

        {tab === "project" && <ProjectEditor value={draft.project} onChange={(project) => setDraft({ ...draft, project })} />}
        {tab === "principles" && (
          <PrinciplesEditor value={draft.principles} onChange={(principles) => setDraft({ ...draft, principles })} />
        )}
        {tab === "architecture" && (
          <ArchitectureEditor
            value={draft.architecture}
            onChange={(architecture) => setDraft({ ...draft, architecture })}
          />
        )}
        {tab === "rules" && <RulesEditor value={draft.rules} onChange={(rules) => setDraft({ ...draft, rules })} />}
        {tab === "checks" && <ChecksEditor value={draft.checks} onChange={(checks) => setDraft({ ...draft, checks })} />}
        {tab === "sections" && (
          <SectionsEditor value={draft.sections} onChange={(sections) => setDraft({ ...draft, sections })} />
        )}
        {tab === "output" && (
          <OutputPanel
            draft={draft}
            outputs={outputs}
            dirty={dirty}
            canRegenerate={base !== null && outputsStale && !dirty && !save.isPending}
            onRegenerate={() => base && submit(base, baseHash)}
          />
        )}
      </main>
    </div>
  );
}

function OutputPanel({
  draft,
  outputs,
  dirty,
  canRegenerate,
  onRegenerate,
}: {
  draft: Harness;
  outputs: { path: string; content: string | null; status: OutputStatus }[];
  dirty: boolean;
  canRegenerate: boolean;
  onRegenerate: () => void;
}) {
  const rendered = useMemo(() => renderHarness(draft), [draft]);
  const [selected, setSelected] = useState(rendered[0]?.path ?? "");
  const file = rendered.find((f) => f.path === selected) ?? rendered[0];

  return (
    <div className="flex flex-col gap-4">
      <Card size="sm">
        <CardHeader>
          <CardTitle>Generated files</CardTitle>
          <CardDescription>
            Saving writes <code>{HARNESS_PATH}</code> and regenerates these. A file that differs from the harness was
            edited by hand (or the harness changed without regenerating); regenerating overwrites it.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {outputs.map((o) => (
            <div key={o.path} className="flex items-center gap-2 text-sm">
              <code>{o.path}</code>
              <OutputStatusBadge status={o.status} />
            </div>
          ))}
          {canRegenerate && (
            <Button variant="outline" size="sm" className="self-start" onClick={onRegenerate}>
              <RefreshCwIcon />
              Regenerate from {HARNESS_PATH}
            </Button>
          )}
        </CardContent>
      </Card>

      <div className="flex items-center gap-2">
        {rendered.map((f) => (
          <Button
            key={f.path}
            size="sm"
            variant={f.path === file?.path ? "secondary" : "ghost"}
            onClick={() => setSelected(f.path)}
          >
            {f.path}
          </Button>
        ))}
        <span className="text-muted-foreground ml-auto text-xs">
          {dirty ? "Preview of your unsaved draft" : "Preview"}
        </span>
      </div>
      <pre className="bg-muted overflow-x-auto rounded-lg p-4 text-xs leading-relaxed whitespace-pre-wrap">
        {file?.content}
      </pre>
    </div>
  );
}

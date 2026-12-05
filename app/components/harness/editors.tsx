import { useEffect, useState } from "react";

import { Badge } from "~/components/ui/badge";
import { Label } from "~/components/ui/label";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
import type { Architecture, Check, Harness, Principle, Project, Rule, Section } from "~/lib/harness/schema";

import { ItemList, MarkdownField, TextField, TitleAndId } from "./item-list";

const emptyNote = (text: string) => <p className="text-muted-foreground text-sm">{text}</p>;

export function ProjectEditor({ value, onChange }: { value: Project; onChange: (v: Project) => void }) {
  return (
    <div className="flex flex-col gap-4">
      <TextField label="Name" value={value.name} onChange={(name) => onChange({ ...value, name })} />
      <MarkdownField
        label="Summary"
        value={value.summary}
        onChange={(summary) => onChange({ ...value, summary })}
        hint="What the project is, and what it deliberately is not."
      />
      <MarkdownField
        label="How this project is developed"
        value={value.development}
        onChange={(development) => onChange({ ...value, development })}
        hint="Who writes the code, who reviews it, and how far agents may go on their own."
      />
    </div>
  );
}

export function PrinciplesEditor({ value, onChange }: { value: Principle[]; onChange: (v: Principle[]) => void }) {
  return (
    <ItemList
      items={value}
      onChange={onChange}
      create={() => ({ id: "", title: "", body: "" })}
      addLabel="Add principle"
      title={(p) => p.title}
      empty={emptyNote("No principles yet. Principles are the invariants a change must never break.")}
    >
      {(p, update) => (
        <>
          <TitleAndId item={p} update={update} />
          <MarkdownField label="Body" value={p.body} onChange={(body) => update({ body })} />
        </>
      )}
    </ItemList>
  );
}

export function ArchitectureEditor({ value, onChange }: { value: Architecture; onChange: (v: Architecture) => void }) {
  return (
    <div className="flex flex-col gap-6">
      <MarkdownField
        label="Overview"
        value={value.overview}
        onChange={(overview) => onChange({ ...value, overview })}
        hint="How the pieces fit together: layers, data flow, where state lives."
      />
      <div className="flex flex-col gap-2">
        <Label>Modules</Label>
        <ItemList
          items={value.modules}
          onChange={(modules) => onChange({ ...value, modules })}
          create={() => ({ path: "", role: "" })}
          addLabel="Add module"
          title={(m) => m.path}
        >
          {(m, update) => (
            <>
              <TextField label="Path" mono value={m.path} onChange={(path) => update({ path })} placeholder="src/tag/" />
              <MarkdownField label="Role" value={m.role} onChange={(role) => update({ role })} />
            </>
          )}
        </ItemList>
      </div>
    </div>
  );
}

export function RulesEditor({ value, onChange }: { value: Rule[]; onChange: (v: Rule[]) => void }) {
  return (
    <ItemList
      items={value}
      onChange={onChange}
      create={(): Rule => ({ id: "", title: "", strength: "must", body: "", paths: [], enforcedBy: "" })}
      addLabel="Add rule"
      title={(r) => r.title}
      empty={emptyNote("No rules yet.")}
    >
      {(r, update) => (
        <>
          <TitleAndId item={r} update={update} />
          <div className="flex flex-col gap-1.5">
            <Label>Strength</Label>
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              value={r.strength}
              onValueChange={(strength) => strength && update({ strength: strength as Rule["strength"] })}
              className="self-start"
            >
              <ToggleGroupItem value="must">MUST</ToggleGroupItem>
              <ToggleGroupItem value="should">SHOULD</ToggleGroupItem>
            </ToggleGroup>
          </div>
          <MarkdownField label="Body" value={r.body} onChange={(body) => update({ body })} />
          <div className="grid gap-3 sm:grid-cols-2">
            <PathsField value={r.paths} onChange={(paths) => update({ paths })} />
            <TextField
              label="Enforced by"
              value={r.enforcedBy}
              onChange={(enforcedBy) => update({ enforcedBy })}
              placeholder="review only"
              hint="What catches a violation mechanically, if anything."
            />
          </div>
        </>
      )}
    </ItemList>
  );
}

const splitPaths = (text: string) =>
  text
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);

/** Comma-separated globs. Keeps its own text so a trailing ", " survives while typing. */
function PathsField({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [text, setText] = useState(value.join(", "));
  // Follow external changes (revert, reload) without clobbering what is being typed.
  useEffect(() => {
    if (splitPaths(text).join("\n") !== value.join("\n")) setText(value.join(", "));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  return (
    <TextField
      label="Applies to"
      mono
      value={text}
      onChange={(next) => {
        setText(next);
        onChange(splitPaths(next));
      }}
      placeholder="whole repository"
      hint="Comma-separated globs. Empty means everywhere."
    />
  );
}

export function ChecksEditor({ value, onChange }: { value: Check[]; onChange: (v: Check[]) => void }) {
  return (
    <ItemList
      items={value}
      onChange={onChange}
      create={() => ({ id: "", title: "", command: "", note: "" })}
      addLabel="Add check"
      title={(c) => c.title}
      empty={emptyNote("No checks yet.")}
    >
      {(c, update) => (
        <>
          <TitleAndId item={c} update={update} />
          <TextField label="Command" mono value={c.command} onChange={(command) => update({ command })} />
          <MarkdownField label="Note" value={c.note} onChange={(note) => update({ note })} />
        </>
      )}
    </ItemList>
  );
}

export function SectionsEditor({ value, onChange }: { value: Section[]; onChange: (v: Section[]) => void }) {
  return (
    <ItemList
      items={value}
      onChange={onChange}
      create={() => ({ id: "", title: "", body: "" })}
      addLabel="Add section"
      title={(s) => s.title}
      empty={emptyNote("No extra sections. They are appended at the end of AGENTS.md.")}
    >
      {(s, update) => (
        <>
          <TitleAndId item={s} update={update} />
          <MarkdownField label="Body" value={s.body} onChange={(body) => update({ body })} />
        </>
      )}
    </ItemList>
  );
}

export type OutputStatus = "in-sync" | "stale" | "missing";

export function OutputStatusBadge({ status }: { status: OutputStatus }) {
  if (status === "in-sync") return <Badge variant="secondary">in sync</Badge>;
  if (status === "missing") return <Badge variant="destructive">missing</Badge>;
  return <Badge variant="destructive">differs from harness</Badge>;
}

export function count(h: Harness) {
  return {
    principles: h.principles.length,
    architecture: h.architecture.modules.length,
    rules: h.rules.length,
    checks: h.checks.length,
    sections: h.sections.length,
  };
}

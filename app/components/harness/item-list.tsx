import { ArrowDownIcon, ArrowUpIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { useId, type ReactNode } from "react";

import { Button } from "~/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { Textarea } from "~/components/ui/textarea";
import { slugify } from "~/lib/harness/schema";

/** An ordered, editable list of cards. Order matters: it is the order in the generated Markdown. */
export function ItemList<T>({
  items,
  onChange,
  create,
  addLabel,
  title,
  children,
  empty,
}: {
  items: T[];
  onChange: (items: T[]) => void;
  create: () => T;
  addLabel: string;
  title: (item: T) => string;
  children: (item: T, update: (patch: Partial<T>) => void) => ReactNode;
  empty?: ReactNode;
}) {
  const set = (i: number, item: T) => onChange(items.map((x, j) => (j === i ? item : x)));
  const move = (i: number, by: -1 | 1) => {
    const next = [...items];
    const [item] = next.splice(i, 1);
    next.splice(i + by, 0, item!);
    onChange(next);
  };

  return (
    <div className="flex flex-col gap-3">
      {items.length === 0 && empty}
      {items.map((item, i) => (
        <Card key={i} size="sm">
          <CardHeader>
            <CardTitle className="flex items-baseline gap-2">
              <span className="text-muted-foreground font-mono text-xs tabular-nums">{i + 1}</span>
              <span className={title(item) ? "" : "text-muted-foreground italic"}>
                {title(item) || "Untitled"}
              </span>
            </CardTitle>
            <CardAction className="flex gap-0.5">
              <Button variant="ghost" size="icon-sm" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>
                <ArrowUpIcon />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Move down"
                disabled={i === items.length - 1}
                onClick={() => move(i, 1)}
              >
                <ArrowDownIcon />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Remove"
                onClick={() => onChange(items.filter((_, j) => j !== i))}
              >
                <Trash2Icon />
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {children(item, (patch) => set(i, { ...item, ...patch }))}
          </CardContent>
        </Card>
      ))}
      <Button variant="outline" className="self-start" onClick={() => onChange([...items, create()])}>
        <PlusIcon />
        {addLabel}
      </Button>
    </div>
  );
}

export function TextField({
  label,
  value,
  onChange,
  placeholder,
  mono,
  hint,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  mono?: boolean;
  hint?: ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        value={value}
        placeholder={placeholder}
        className={mono ? "font-mono" : undefined}
        onChange={(e) => onChange(e.target.value)}
      />
      {hint && <p className="text-muted-foreground text-xs">{hint}</p>}
    </div>
  );
}

export function MarkdownField({
  label,
  value,
  onChange,
  placeholder,
  hint,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  hint?: ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>
        {label}
        <span className="text-muted-foreground text-xs font-normal">Markdown</span>
      </Label>
      <Textarea
        id={id}
        value={value}
        placeholder={placeholder}
        className="min-h-20 font-mono text-[0.8rem]! leading-relaxed"
        onChange={(e) => onChange(e.target.value)}
      />
      {hint && <p className="text-muted-foreground text-xs">{hint}</p>}
    </div>
  );
}

/**
 * Title + id inputs. While the id still matches the slug of the title, editing the
 * title keeps the id in sync; once the id is edited by hand it is left alone.
 */
export function TitleAndId<T extends { id: string; title: string }>({
  item,
  update,
}: {
  item: T;
  update: (patch: Partial<T>) => void;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
      <TextField
        label="Title"
        value={item.title}
        onChange={(title) =>
          update({
            title,
            ...(item.id === slugify(item.title) ? { id: slugify(title) } : {}),
          } as Partial<T>)
        }
      />
      <TextField
        label="ID"
        mono
        value={item.id}
        onChange={(id) => update({ id } as Partial<T>)}
        placeholder="kebab-case"
      />
    </div>
  );
}

import { CheckIcon, ShieldIcon, TagIcon, XIcon } from "lucide-react";
import { useMemo } from "react";

import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "~/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "~/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import type { TagIdent } from "~/lib/iris/types";
import { cn } from "~/lib/utils";

import { type TagLabel, useTagLabels } from "./tag-badge";

export function groupTagLabels(labels: TagLabel[]) {
  const groups = new Map<string, { display: string; tags: TagLabel[] }>();
  for (const label of labels) {
    const group = groups.get(label.group);
    if (group) group.tags.push(label);
    else groups.set(label.group, { display: label.groupDisplay, tags: [label] });
  }
  return [...groups.entries()];
}

/** Server-side filter: Iris returns photos having ANY of the selected tags. */
export function TagFilter({
  value,
  onChange,
}: {
  value: TagIdent[];
  onChange: (value: TagIdent[]) => void;
}) {
  const tags = useTagLabels();
  const groups = useMemo(() => groupTagLabels(tags.known), [tags.known]);

  function toggle(ident: TagIdent) {
    onChange(value.includes(ident) ? value.filter((v) => v !== ident) : [...value, ident]);
  }

  return (
    <div className="flex items-center gap-1">
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="outline" size="sm" className={cn(value.length && "border-primary/50")}>
            <TagIcon />
            Tags
            {value.length > 0 && (
              <Badge variant="secondary" className="ml-0.5 px-1.5">
                {value.length}
              </Badge>
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-72 p-0" align="start">
          <Command>
            <CommandInput placeholder="Filter tags…" />
            <CommandList>
              <CommandEmpty>No tags found.</CommandEmpty>
              {groups.map(([group, { display, tags }]) => (
                <CommandGroup key={group} heading={display}>
                  {tags.map((tag) => (
                    <CommandItem
                      key={tag.ident}
                      value={`${tag.ident} ${tag.groupDisplay} ${tag.display}`}
                      onSelect={() => toggle(tag.ident)}
                    >
                      <CheckIcon
                        className={cn(value.includes(tag.ident) ? "opacity-100" : "opacity-0")}
                      />
                      <span className="truncate">{tag.display}</span>
                      <code className="text-muted-foreground ml-auto text-xs">{tag.ident}</code>
                    </CommandItem>
                  ))}
                </CommandGroup>
              ))}
            </CommandList>
          </Command>
          <p className="text-muted-foreground border-t px-3 py-2 text-xs">
            Shows photos having <em>any</em> of the selected tags.
          </p>
        </PopoverContent>
      </Popover>
      {value.length > 0 && (
        <Button variant="ghost" size="icon-sm" onClick={() => onChange([])} aria-label="Clear tag filter">
          <XIcon />
        </Button>
      )}
    </div>
  );
}

export type WhitelistFilterValue =
  | { kind: "all" }
  | { kind: "allowed" | "not-allowed"; entity: string }
  | { kind: "none" };

function encode(value: WhitelistFilterValue) {
  return value.kind === "allowed" || value.kind === "not-allowed"
    ? `${value.kind}:${value.entity}`
    : value.kind;
}

function decode(raw: string): WhitelistFilterValue {
  const [kind, ...rest] = raw.split(":");
  const entity = rest.join(":");
  if (kind === "allowed" || kind === "not-allowed") return { kind, entity };
  if (kind === "none") return { kind: "none" };
  return { kind: "all" };
}

export function matchesWhitelistFilter(filter: WhitelistFilterValue, entities: string[] | undefined) {
  switch (filter.kind) {
    case "all":
      return true;
    case "none":
      return !entities?.length;
    case "allowed":
      return entities?.includes(filter.entity) ?? false;
    case "not-allowed":
      return !(entities?.includes(filter.entity) ?? false);
  }
}

/** Client-side filter over the loaded photos. */
export function WhitelistFilter({
  value,
  onChange,
  entities,
  disabled,
}: {
  value: WhitelistFilterValue;
  onChange: (value: WhitelistFilterValue) => void;
  entities: string[];
  disabled?: boolean;
}) {
  return (
    <Select value={encode(value)} onValueChange={(raw) => onChange(decode(raw))} disabled={disabled}>
      <SelectTrigger size="sm" className={cn("min-w-48", value.kind !== "all" && "border-primary/50")}>
        <ShieldIcon />
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">Any whitelist state</SelectItem>
        <SelectItem value="none">Not whitelisted for anyone</SelectItem>
        {entities.length > 0 && <SelectSeparator />}
        {entities.length > 0 && (
          <SelectGroup>
            <SelectLabel>Whitelisted for…</SelectLabel>
            {entities.map((entity) => (
              <SelectItem key={entity} value={`allowed:${entity}`}>
                Visible to {entity}
              </SelectItem>
            ))}
          </SelectGroup>
        )}
        {entities.length > 0 && (
          <SelectGroup>
            <SelectLabel>Not whitelisted for…</SelectLabel>
            {entities.map((entity) => (
              <SelectItem key={entity} value={`not-allowed:${entity}`}>
                Hidden from {entity}
              </SelectItem>
            ))}
          </SelectGroup>
        )}
      </SelectContent>
    </Select>
  );
}

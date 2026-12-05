import { useMemo } from "react";

import { Badge } from "~/components/ui/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "~/components/ui/tooltip";
import type { TagIdent } from "~/lib/iris/types";
import { useTagRegistry } from "~/lib/queries";
import { cn } from "~/lib/utils";

export interface TagLabel {
  ident: TagIdent;
  group: string;
  groupDisplay: string;
  display: string;
  /** false when the tag is used on a photo but not defined in Iris' tags.json */
  known: boolean;
}

export function useTagLabels() {
  const registry = useTagRegistry();
  return useMemo(() => {
    const labels = new Map<TagIdent, TagLabel>();
    const groupDisplays = new Map(
      (registry.data?.tag_groups ?? []).map((group) => [group.name, group.display]),
    );
    for (const tag of registry.data?.tags ?? []) {
      labels.set(tag.ident, {
        ident: tag.ident,
        group: tag.segments[0],
        groupDisplay: tag.group_display ?? tag.segments[0],
        display: tag.display,
        known: true,
      });
    }
    const label = (ident: TagIdent): TagLabel => {
      const known = labels.get(ident);
      if (known) return known;
      const [group = ident, name = ""] = ident.split("/");
      return {
        ident,
        group,
        groupDisplay: groupDisplays.get(group) ?? group,
        display: name,
        known: false,
      };
    };
    return { label, known: [...labels.values()], isLoading: registry.isLoading };
  }, [registry.data, registry.isLoading]);
}

export function TagBadge({
  label,
  className,
}: {
  label: TagLabel;
  className?: string;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Badge
          variant={label.known ? "secondary" : "outline"}
          className={cn("max-w-full gap-1 font-normal", !label.known && "border-dashed", className)}
        >
          <span className="text-muted-foreground truncate">{label.groupDisplay}</span>
          <span className="truncate">{label.display}</span>
        </Badge>
      </TooltipTrigger>
      <TooltipContent>
        <code>{label.ident}</code>
        {!label.known && " (not defined in tags.json)"}
      </TooltipContent>
    </Tooltip>
  );
}

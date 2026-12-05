import { useQueryClient } from "@tanstack/react-query";
import { CircleAlertIcon, InfoIcon, Loader2Icon } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import { ScrollArea } from "~/components/ui/scroll-area";
import { type BulkChange, withChange } from "~/lib/bulk";
import type { Photo } from "~/lib/iris/types";
import { errorMessage } from "~/lib/pool";
import { queryKeys } from "~/lib/queries";
import { useIris } from "~/lib/session";

import { BulkRow } from "./bulk-row";
import { PhotoStrip } from "./photo-strip";

export function WhitelistDialog({
  open,
  onOpenChange,
  photos,
  entities,
  index,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  photos: Photo[];
  entities: string[];
  /** photo ID → entities it is whitelisted for */
  index: Map<string, string[]>;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && (
        <WhitelistDialogContent
          photos={photos}
          entities={entities}
          index={index}
          onDone={() => onOpenChange(false)}
        />
      )}
    </Dialog>
  );
}

function WhitelistDialogContent({
  photos,
  entities,
  index,
  onDone,
}: {
  photos: Photo[];
  entities: string[];
  index: Map<string, string[]>;
  onDone: () => void;
}) {
  const iris = useIris();
  const queryClient = useQueryClient();
  const [changes, setChanges] = useState<Map<string, BulkChange>>(new Map());
  const [running, setRunning] = useState(false);
  const [failures, setFailures] = useState<{ entity: string; message: string }[]>([]);

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const photo of photos) {
      for (const entity of index.get(photo.id) ?? []) map.set(entity, (map.get(entity) ?? 0) + 1);
    }
    return map;
  }, [photos, index]);

  async function apply() {
    setRunning(true);
    setFailures([]);
    const ids = photos.map((photo) => photo.id);
    const failed: { entity: string; message: string }[] = [];

    // One request per entity covers the whole selection.
    for (const [entity, change] of changes) {
      try {
        if (change === "add") await iris.allowWhitelist(entity, ids);
        else await iris.revokeWhitelist(entity, ids);
      } catch (error) {
        failed.push({ entity, message: errorMessage(error) });
      }
    }

    // GET /whitelists reads the canonical JSON, so it is fresh immediately.
    await queryClient.invalidateQueries({ queryKey: queryKeys.whitelist(iris.origin) });
    setRunning(false);

    if (failed.length === 0) {
      toast.success(
        `Whitelist updated for ${changes.size} entit${changes.size === 1 ? "y" : "ies"}`,
        {
          description:
            "Iris re-indexes the whitelist in a few seconds; viewers see the change after that.",
        },
      );
      onDone();
    } else {
      setFailures(failed);
      setChanges((current) => {
        // Keep only the changes that failed, so "Retry" doesn't redo the successful ones.
        const next = new Map<string, BulkChange>();
        for (const { entity } of failed) {
          const change = current.get(entity);
          if (change) next.set(entity, change);
        }
        return next;
      });
    }
  }

  return (
    <DialogContent className="flex max-h-[85svh] flex-col sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Edit whitelist</DialogTitle>
        <DialogDescription>
          Choose who can see the {photos.length} selected photo{photos.length === 1 ? "" : "s"}.
          Users with full image access see every photo regardless.
        </DialogDescription>
      </DialogHeader>

      <PhotoStrip photos={photos} className="shrink-0" />

      <ScrollArea className="-mx-2 flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="grid gap-0.5 px-2">
          {entities.map((entity) => (
            <BulkRow
              key={entity}
              id={`entity-${entity}`}
              count={counts.get(entity) ?? 0}
              total={photos.length}
              change={changes.get(entity)}
              onChange={(change) => setChanges(withChange(changes, entity, change))}
              disabled={running}
            >
              <span className="truncate font-medium">{entity}</span>
            </BulkRow>
          ))}
        </div>
      </ScrollArea>

      <Alert>
        <InfoIcon />
        <AlertDescription className="text-xs">
          Only entities listed in Iris' <code>_def/whitelist.json</code> appear here. To whitelist
          for a new entity, add it to that file first.
        </AlertDescription>
      </Alert>

      {failures.length > 0 && (
        <Alert variant="destructive">
          <CircleAlertIcon />
          <AlertTitle>Some changes failed</AlertTitle>
          <AlertDescription>
            <ul className="text-xs">
              {failures.map(({ entity, message }) => (
                <li key={entity}>
                  <strong>{entity}</strong>: {message}
                </li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}

      <DialogFooter>
        <Button variant="outline" onClick={onDone} disabled={running}>
          {failures.length ? "Close" : "Cancel"}
        </Button>
        <Button onClick={apply} disabled={changes.size === 0 || running}>
          {running && <Loader2Icon className="animate-spin" />}
          {failures.length ? "Retry" : "Apply"}
          {changes.size > 0 && ` ${changes.size} change${changes.size === 1 ? "" : "s"}`}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

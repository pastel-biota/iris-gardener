import { useQueryClient } from "@tanstack/react-query";
import { CircleAlertIcon, Loader2Icon, PlusIcon, SearchIcon } from "lucide-react";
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
import { Input } from "~/components/ui/input";
import { ScrollArea } from "~/components/ui/scroll-area";
import { type BulkChange, applyChanges, sameList, withChange } from "~/lib/bulk";
import type { Photo, TagIdent } from "~/lib/iris/types";
import { errorMessage, runPool } from "~/lib/pool";
import { patchPhotosInCache } from "~/lib/queries";
import { useIris } from "~/lib/session";

import { BulkRow, ProgressBar } from "./bulk-row";
import { groupTagLabels } from "./filters";
import { useTagLabels } from "./tag-badge";

const TAG_IDENT = /^[A-Za-z0-9_]+\/[A-Za-z0-9_]+$/;
const CONCURRENCY = 4;

export function TagDialog({
  open,
  onOpenChange,
  photos,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  photos: Photo[];
}) {
  // Remount on every open so the pending changes start fresh.
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && <TagDialogContent photos={photos} onDone={() => onOpenChange(false)} />}
    </Dialog>
  );
}

function TagDialogContent({ photos, onDone }: { photos: Photo[]; onDone: () => void }) {
  const iris = useIris();
  const queryClient = useQueryClient();
  const tagLabels = useTagLabels();

  const [changes, setChanges] = useState<Map<TagIdent, BulkChange>>(new Map());
  const [customTags, setCustomTags] = useState<TagIdent[]>([]);
  const [search, setSearch] = useState("");
  const [newTag, setNewTag] = useState("");
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [failures, setFailures] = useState<{ photo: Photo; message: string }[]>([]);

  const counts = useMemo(() => {
    const map = new Map<TagIdent, number>();
    for (const photo of photos) {
      for (const tag of new Set(photo.tags)) map.set(tag, (map.get(tag) ?? 0) + 1);
    }
    return map;
  }, [photos]);

  // Known tags, plus undefined tags already on the selection, plus tags typed in by hand.
  const groups = useMemo(() => {
    const idents = new Set<TagIdent>([
      ...tagLabels.known.map((tag) => tag.ident),
      ...counts.keys(),
      ...customTags,
    ]);
    const query = search.trim().toLowerCase();
    const labels = [...idents]
      .map((ident) => tagLabels.label(ident))
      .filter(
        (label) =>
          !query ||
          [label.ident, label.display, label.groupDisplay].some((s) =>
            s.toLowerCase().includes(query),
          ),
      );
    return groupTagLabels(labels);
  }, [tagLabels, counts, customTags, search]);

  const running = progress !== null && progress.done < progress.total;
  const pendingCount = changes.size;
  const newTagValid = TAG_IDENT.test(newTag.trim());

  function addCustomTag(event: React.FormEvent) {
    event.preventDefault();
    const ident = newTag.trim();
    if (!TAG_IDENT.test(ident)) return;
    if (!customTags.includes(ident)) setCustomTags([...customTags, ident]);
    setChanges(withChange(changes, ident, "add"));
    setNewTag("");
  }

  async function apply() {
    setFailures([]);
    setProgress({ done: 0, total: photos.length });

    const { succeeded, failed } = await runPool(
      photos,
      CONCURRENCY,
      async (photo) => {
        // Re-read right before writing: the list may be stale, and PUT replaces the whole meta.
        const fresh = await iris.getPhoto(photo.id);
        const tags = applyChanges(fresh.tags, changes);
        if (sameList(tags, fresh.tags)) return { photo: fresh, changed: false };
        return { photo: await iris.updatePhotoMeta({ ...fresh, tags }), changed: true };
      },
      (done, total) => setProgress({ done, total }),
    );

    patchPhotosInCache(
      queryClient,
      iris.origin,
      succeeded.map(({ result }) => result.photo),
    );
    const changed = succeeded.filter(({ result }) => result.changed).length;

    if (failed.length === 0) {
      toast.success(`Updated tags on ${changed} photo${changed === 1 ? "" : "s"}`, {
        description:
          changed < photos.length ? `${photos.length - changed} already up to date` : undefined,
      });
      onDone();
    } else {
      setFailures(failed.map(({ item, error }) => ({ photo: item, message: errorMessage(error) })));
      toast.error(`${failed.length} of ${photos.length} photos failed to update`);
    }
  }

  return (
    <DialogContent className="flex max-h-[85svh] flex-col sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>Edit tags</DialogTitle>
        <DialogDescription>
          {photos.length} photo{photos.length === 1 ? "" : "s"} selected. Click a tag to add it to
          all of them, click again to remove it from all.
        </DialogDescription>
      </DialogHeader>

      <div className="relative">
        <SearchIcon className="text-muted-foreground absolute top-1/2 left-2.5 size-4 -translate-y-1/2" />
        <Input
          placeholder="Search tags…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-8"
        />
      </div>

      <ScrollArea className="-mx-2 flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="grid gap-3 px-2">
          {tagLabels.isLoading && <p className="text-muted-foreground text-sm">Loading tags…</p>}
          {groups.map(([group, { display, tags }]) => (
            <div key={group} className="grid gap-0.5">
              <p className="text-muted-foreground px-2 text-xs font-medium">
                {display} <code className="opacity-60">{group}/</code>
              </p>
              {tags.map((tag) => (
                <BulkRow
                  key={tag.ident}
                  id={`tag-${tag.ident}`}
                  count={counts.get(tag.ident) ?? 0}
                  total={photos.length}
                  change={changes.get(tag.ident)}
                  onChange={(change) => setChanges(withChange(changes, tag.ident, change))}
                  disabled={running}
                >
                  <span className="truncate">{tag.display}</span>
                  {!tag.known && (
                    <span className="text-muted-foreground text-xs">(not in tags.json)</span>
                  )}
                </BulkRow>
              ))}
            </div>
          ))}
        </div>
      </ScrollArea>

      <form onSubmit={addCustomTag} className="flex gap-2">
        <Input
          placeholder="Add another tag: group/name"
          value={newTag}
          onChange={(e) => setNewTag(e.target.value)}
          aria-invalid={newTag.trim() !== "" && !newTagValid}
          disabled={running}
        />
        <Button type="submit" variant="outline" disabled={!newTagValid || running}>
          <PlusIcon />
          Add
        </Button>
      </form>

      {progress && <ProgressBar {...progress} />}

      {failures.length > 0 && (
        <Alert variant="destructive">
          <CircleAlertIcon />
          <AlertTitle>{failures.length} photos were not updated</AlertTitle>
          <AlertDescription>
            <ul className="max-h-32 overflow-y-auto text-xs">
              {failures.map(({ photo, message }) => (
                <li key={photo.id}>
                  <code>{photo.file_name_hint ?? photo.id}</code>: {message}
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
        <Button onClick={apply} disabled={pendingCount === 0 || running}>
          {running && <Loader2Icon className="animate-spin" />}
          {failures.length ? "Retry" : "Apply"}
          {pendingCount > 0 && ` ${pendingCount} change${pendingCount === 1 ? "" : "s"}`}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

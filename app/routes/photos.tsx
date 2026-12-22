import {
  CircleAlertIcon,
  DownloadIcon,
  LayoutGridIcon,
  RefreshCwIcon,
  ListIcon,
  Loader2Icon,
  ShieldIcon,
  TagsIcon,
  XIcon,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import {
  type WhitelistFilterValue,
  TagFilter,
  WhitelistFilter,
  matchesWhitelistFilter,
} from "~/components/filters";
import { PhotoPreview } from "~/components/photo-preview";
import { PhotoGrid, PhotoList } from "~/components/photo-views";
import { RelatedFileMenu } from "~/components/related-file-menu";
import { TagDialog } from "~/components/tag-dialog";
import { WhitelistDialog } from "~/components/whitelist-dialog";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import { Skeleton } from "~/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "~/components/ui/tooltip";
import { IrisError } from "~/lib/iris/client";
import type { Photo, TagIdent } from "~/lib/iris/types";
import { errorMessage } from "~/lib/pool";
import { usePhotos, useWhitelistIndex } from "~/lib/queries";
import { imageCatalog, useReprocess } from "~/lib/reprocess";
import { cn } from "~/lib/utils";

type View = "list" | "grid";

/** Keys typed here belong to the control (text fields, open menus / listboxes, dialogs). */
function isOwnKeyTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target.closest("input, textarea, select")) return true;
  return (
    target.closest('[role="dialog"], [role="menu"], [role="listbox"], [data-own-keys]') !== null
  );
}

/** The photo under the pointer (the highlighted one), else the keyboard-focused tile. */
function pointedPhotoId(): string | undefined {
  const hovered = document.querySelector<HTMLElement>("[data-photo-id]:hover");
  const focused =
    document.activeElement instanceof HTMLElement
      ? document.activeElement.closest<HTMLElement>("[data-photo-id]")
      : null;
  return (hovered ?? focused)?.dataset.photoId;
}

function whitelistUnavailableReason(error: unknown): string {
  if (error instanceof IrisError) {
    if (error.status === 403) return "Viewing the whitelist requires an administrator account.";
    if (error.status === 404 || error.status === 405)
      return "This Iris version can't report the whitelist (GET /whitelists is missing).";
  }
  return `Couldn't load the whitelist: ${errorMessage(error)}`;
}

export default function PhotosPage() {
  const [tagFilter, setTagFilter] = useState<TagIdent[]>([]);
  const [whitelistFilter, setWhitelistFilter] = useState<WhitelistFilterValue>({ kind: "all" });
  const [view, setView] = useState<View>("list");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // By ID, not by index: uploads running in the background insert photos.
  const anchor = useRef<string | null>(null);
  const [dialog, setDialog] = useState<"tags" | "whitelist" | null>(null);
  const [loadingAll, setLoadingAll] = useState(false);
  const [previewId, setPreviewId] = useState<string | null>(null);
  // T / W with nothing selected edit just the hovered photo, without touching the selection.
  const [dialogTarget, setDialogTarget] = useState<string | null>(null);

  const photosQuery = usePhotos(tagFilter);
  const whitelist = useWhitelistIndex();
  const whitelistAvailable = whitelist.isSuccess;

  const loaded = useMemo(
    () => photosQuery.data?.pages.flatMap((page) => page.photos) ?? [],
    [photosQuery.data],
  );
  const total = photosQuery.data?.pages[0]?.total_count ?? 0;
  // Which images every photo should have, inferred from the loaded ones (Iris doesn't say).
  const catalog = useMemo(() => imageCatalog(loaded), [loaded]);
  const { pending: reprocessing, reprocess } = useReprocess();
  const onReprocess = useCallback(
    (photo: Photo) => void reprocess([photo], catalog),
    [reprocess, catalog],
  );
  const visible = useMemo(
    () =>
      whitelistFilter.kind === "all"
        ? loaded
        : loaded.filter((photo) =>
            matchesWhitelistFilter(whitelistFilter, whitelist.index.get(photo.id)),
          ),
    [loaded, whitelistFilter, whitelist.index],
  );
  const selectedPhotos = useMemo(
    () => loaded.filter((photo) => selected.has(photo.id)),
    [loaded, selected],
  );
  const dialogPhotos = useMemo(
    () =>
      dialogTarget === null ? selectedPhotos : loaded.filter((photo) => photo.id === dialogTarget),
    [dialogTarget, selectedPhotos, loaded],
  );
  function openDialog(kind: "tags" | "whitelist", target: string | null = null) {
    setDialogTarget(target);
    setDialog(kind);
  }

  // Changing filters changes what "the selection" means; start over to avoid editing hidden photos.
  useEffect(() => {
    setSelected(new Set());
    anchor.current = null;
  }, [tagFilter, whitelistFilter]);

  const onToggle = useCallback(
    (index: number, { shiftKey }: { shiftKey: boolean }) => {
      const photo = visible[index];
      if (!photo) return;
      const anchorIndex = visible.findIndex((p) => p.id === anchor.current);
      setSelected((current) => {
        const next = new Set(current);
        if (shiftKey && anchorIndex >= 0) {
          // Shift-click: apply the clicked photo's new state to the whole range.
          const select = !current.has(photo.id);
          const [from, to] = [anchorIndex, index].sort((a, b) => a - b);
          for (const p of visible.slice(from, to + 1)) {
            if (select) next.add(p.id);
            else next.delete(p.id);
          }
        } else if (next.has(photo.id)) {
          next.delete(photo.id);
        } else {
          next.add(photo.id);
        }
        return next;
      });
      anchor.current = photo.id;
    },
    [visible],
  );

  // Sunsama-style shortcuts. On the pointed-at photo: S toggles it (shift+S: range),
  // Space opens the full-size preview (Space again or Esc closes it). Global: T / W open the
  // tag / whitelist dialog for the selection, or for the pointed-at photo when nothing is selected.
  useEffect(() => {
    // Space also "clicks" a focused button on keyup; swallow that when we used the key.
    let swallowSpaceKeyUp = false;
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const lower = event.key.toLowerCase();
      const key = event.shiftKey ? "" : lower;
      const isSpace = event.key === " " && !event.shiftKey;
      const isS = lower === "s"; // shift+S is the range toggle

      if (previewId !== null) {
        if (isSpace) {
          event.preventDefault();
          swallowSpaceKeyUp = true;
          setPreviewId(null);
        }
        return;
      }
      if (dialog !== null || isOwnKeyTarget(event.target)) return;
      if (key === "t" || key === "w") {
        const target = selected.size > 0 ? null : (pointedPhotoId() ?? null);
        if (selected.size === 0 && (target === null || !visible.some((p) => p.id === target)))
          return;
        event.preventDefault();
        if (event.repeat) return;
        if (key === "w" && !whitelistAvailable) {
          toast.error(
            whitelist.isError ? whitelistUnavailableReason(whitelist.error) : "Whitelist is loading…",
          );
          return;
        }
        openDialog(key === "t" ? "tags" : "whitelist", target);
        return;
      }
      if (!isSpace && !isS) return;

      const id = pointedPhotoId();
      const index = id === undefined ? -1 : visible.findIndex((photo) => photo.id === id);
      if (index < 0) return;
      event.preventDefault(); // Space would scroll the page
      if (event.repeat) return;
      if (isSpace) {
        swallowSpaceKeyUp = true;
        setPreviewId(id!);
      } else {
        onToggle(index, { shiftKey: event.shiftKey });
      }
    }
    function onKeyUp(event: KeyboardEvent) {
      if (event.key === " " && swallowSpaceKeyUp) {
        event.preventDefault();
        swallowSpaceKeyUp = false;
      }
    }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [previewId, dialog, visible, onToggle, selected, whitelistAvailable, whitelist]);

  const allVisibleSelected = visible.length > 0 && visible.every((p) => selected.has(p.id));
  const someVisibleSelected = visible.some((p) => selected.has(p.id));
  function toggleAllVisible() {
    setSelected(allVisibleSelected ? new Set() : new Set(visible.map((p) => p.id)));
  }

  async function loadAll() {
    setLoadingAll(true);
    try {
      let result = await photosQuery.fetchNextPage();
      while (result.hasNextPage && !result.isError) {
        result = await photosQuery.fetchNextPage();
      }
    } finally {
      setLoadingAll(false);
    }
  }

  // Infinite scroll.
  const sentinel = useRef<HTMLDivElement>(null);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = photosQuery;
  useEffect(() => {
    const element = sentinel.current;
    if (!element || !hasNextPage) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting && !isFetchingNextPage) void fetchNextPage();
      },
      { rootMargin: "600px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  const ViewComponent = view === "list" ? PhotoList : PhotoGrid;

  return (
    <main className="flex flex-1 flex-col">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
        <TagFilter value={tagFilter} onChange={setTagFilter} />
        <WhitelistFilter
          value={whitelistFilter}
          onChange={setWhitelistFilter}
          entities={whitelist.entities}
          disabled={!whitelistAvailable}
        />
        <span className="text-muted-foreground text-sm">
          {photosQuery.isSuccess && (
            <>
              {whitelistFilter.kind === "all"
                ? `${loaded.length} of ${total} loaded`
                : `${visible.length} matching among ${loaded.length} of ${total} loaded`}
            </>
          )}
        </span>
        {hasNextPage && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="sm" onClick={loadAll} disabled={loadingAll}>
                {loadingAll ? <Loader2Icon className="animate-spin" /> : <DownloadIcon />}
                Load all
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              The whitelist filter and "select all" only cover loaded photos.
            </TooltipContent>
          </Tooltip>
        )}
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          value={view}
          onValueChange={(value) => value && setView(value as View)}
          className="ml-auto"
        >
          <ToggleGroupItem value="list" aria-label="List view">
            <ListIcon />
          </ToggleGroupItem>
          <ToggleGroupItem value="grid" aria-label="Grid view">
            <LayoutGridIcon />
          </ToggleGroupItem>
        </ToggleGroup>
      </div>

      {whitelist.isError && (
        <Alert className="mx-4 mt-3 w-auto">
          <ShieldIcon />
          <AlertTitle>Whitelist unavailable</AlertTitle>
          <AlertDescription>{whitelistUnavailableReason(whitelist.error)}</AlertDescription>
        </Alert>
      )}

      {/* Selection header + bulk actions. Sticky right under the console header (h-14);
          its height (h-12) is also the list column header's offset (top-26 in photo-views). */}
      {visible.length > 0 && (
        <div
          className={cn(
            "sticky top-14 z-20 flex h-12 items-center gap-3 border-b px-4 text-sm transition-colors",
            selected.size > 0 ? "bg-accent" : "bg-background",
          )}
        >
          <Checkbox
            id="select-all"
            checked={allVisibleSelected ? true : someVisibleSelected ? "indeterminate" : false}
            onCheckedChange={toggleAllVisible}
            aria-label={allVisibleSelected ? "Deselect all" : `Select all ${visible.length} shown`}
          />
          {selected.size === 0 ? (
            <label
              htmlFor="select-all"
              className="text-muted-foreground cursor-pointer select-none"
            >
              Select all {visible.length} shown
            </label>
          ) : (
            <>
              <span className="font-medium tabular-nums">{selected.size} selected</span>
              <div className="flex items-center gap-2">
                <Button size="sm" onClick={() => openDialog("tags")}>
                  <TagsIcon />
                  Edit tags
                </Button>
                <Tooltip>
                  <TooltipTrigger asChild>
                    {/* span: tooltips don't fire on disabled buttons */}
                    <span>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => openDialog("whitelist")}
                        disabled={!whitelistAvailable}
                      >
                        <ShieldIcon />
                        Whitelist
                      </Button>
                    </span>
                  </TooltipTrigger>
                  {!whitelistAvailable && (
                    <TooltipContent>
                      {whitelist.isError
                        ? whitelistUnavailableReason(whitelist.error)
                        : "Loading…"}
                    </TooltipContent>
                  )}
                </Tooltip>
                {/* Downloads are per photo: only offered when exactly one is selected. */}
                {selectedPhotos.length === 1 && selectedPhotos[0] && (
                  <RelatedFileMenu key={selectedPhotos[0].id} photo={selectedPhotos[0]} />
                )}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void reprocess(selectedPhotos, catalog)}
                  disabled={selectedPhotos.every((photo) => reprocessing.has(photo.id))}
                  title="Ask Iris to generate the images missing from the selected photos"
                >
                  <RefreshCwIcon />
                  Reprocess
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
                  <XIcon />
                  <span className="hidden sm:inline">Clear</span>
                  <span className="sr-only sm:hidden">Clear selection</span>
                </Button>
              </div>
            </>
          )}
          <span className="text-muted-foreground ml-auto hidden text-xs lg:inline">
            Hover a photo: <Kbd>S</Kbd> select · <Kbd>Space</Kbd> view large · <Kbd>T</Kbd>{" "}
            tags · <Kbd>W</Kbd> whitelist · shift-click for a range
          </span>
        </div>
      )}

      {photosQuery.isPending && (
        <div className="grid gap-2 px-4 py-2">
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-16 w-full" />
          ))}
        </div>
      )}

      {photosQuery.isError && (
        <Alert variant="destructive" className="mx-4 mt-3 w-auto">
          <CircleAlertIcon />
          <AlertTitle>Couldn't load photos</AlertTitle>
          <AlertDescription>{errorMessage(photosQuery.error)}</AlertDescription>
        </Alert>
      )}

      {photosQuery.isSuccess && visible.length === 0 && (
        <p className="text-muted-foreground px-4 py-16 text-center text-sm">
          {loaded.length === 0
            ? "No photos match the filters."
            : hasNextPage
              ? "None of the loaded photos match. Try “Load all”."
              : "No photos match the filters."}
        </p>
      )}

      <ViewComponent
        photos={visible}
        selected={selected}
        whitelistIndex={whitelistAvailable ? whitelist.index : undefined}
        imageCatalog={catalog}
        reprocessing={reprocessing}
        onReprocess={onReprocess}
        onToggle={onToggle}
      />

      <div ref={sentinel} className="flex justify-center py-6">
        {isFetchingNextPage && <Loader2Icon className="text-muted-foreground size-5 animate-spin" />}
      </div>

      <PhotoPreview
        photo={previewId === null ? undefined : loaded.find((photo) => photo.id === previewId)}
        onOpenChange={(open) => !open && setPreviewId(null)}
      />
      <TagDialog
        open={dialog === "tags"}
        onOpenChange={(open) => setDialog(open ? "tags" : null)}
        photos={dialogPhotos}
      />
      <WhitelistDialog
        open={dialog === "whitelist"}
        onOpenChange={(open) => setDialog(open ? "whitelist" : null)}
        photos={dialogPhotos}
        entities={whitelist.entities}
        index={whitelist.index}
      />
    </main>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="bg-muted rounded border px-1 py-px font-mono text-[0.7rem]">{children}</kbd>
  );
}

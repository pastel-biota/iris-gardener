import { CheckIcon, ImageOffIcon, RefreshCwIcon, ShieldCheckIcon } from "lucide-react";
import { Fragment } from "react";

import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import type { Photo } from "~/lib/iris/types";
import { missingImages } from "~/lib/reprocess";
import { cn } from "~/lib/utils";

import { PhotoThumb } from "./photo-thumb";
import { TagBadge, useTagLabels } from "./tag-badge";

/** Rows / tiles carry `data-photo-id` so keyboard shortcuts can find the hovered one. */
export interface PhotoViewProps {
  photos: Photo[];
  selected: ReadonlySet<string>;
  /** photo ID → entities it is whitelisted for; undefined when the whitelist is unavailable */
  whitelistIndex: Map<string, string[]> | undefined;
  /** Image IDs expected on every photo, smallest first (see `imageCatalog`). */
  imageCatalog: readonly string[];
  /** Photos being reprocessed */
  reprocessing: ReadonlySet<string>;
  onReprocess: (photo: Photo) => void;
  onToggle: (index: number, event: { shiftKey: boolean }) => void;
}

/** `icon · thumbnail · main`, with the missing ones struck out, and a reprocess button. */
function ImageIds({
  photo,
  catalog,
  pending,
  onReprocess,
}: {
  photo: Photo;
  catalog: readonly string[];
  pending: boolean;
  onReprocess: (photo: Photo) => void;
}) {
  const missing = new Set(missingImages(photo, catalog));
  // Normally a superset of the photo's images, but keep anything it doesn't know about.
  const ids = [...catalog, ...Object.keys(photo.images).filter((id) => !catalog.includes(id))];

  return (
    <div className="text-muted-foreground flex min-h-5 flex-wrap items-center gap-x-1 font-mono text-[11px] leading-4">
      {ids.length === 0 && <span className="text-destructive">no images</span>}
      {ids.map((id, i) => {
        const meta = photo.images[id];
        return (
          <Fragment key={id}>
            {i > 0 && <span aria-hidden>·</span>}
            {meta ? (
              <span title={`${id}: ${meta.width}×${meta.height} ${meta.ext}`}>{id}</span>
            ) : (
              <span className="text-destructive line-through" title={`${id}: not generated`}>
                {id}
              </span>
            )}
          </Fragment>
        );
      })}
      <Button
        variant="ghost"
        size="icon-xs"
        className={cn(
          "ml-0.5 size-5",
          // Out of the way unless it's needed (or the row is hovered / it's keyboard-focused).
          missing.size === 0 &&
            !pending &&
            "opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
        )}
        disabled={pending}
        title={
          pending
            ? "Reprocessing…"
            : missing.size > 0
              ? `Reprocess: generate ${[...missing].join(", ")}`
              : "Reprocess (generates images missing from the metadata)"
        }
        aria-label={`Reprocess ${photoTitle(photo)}`}
        // The row toggles the selection on click.
        onClick={(event) => {
          event.stopPropagation();
          onReprocess(photo);
        }}
      >
        <RefreshCwIcon className={cn("size-3", pending && "animate-spin")} />
      </Button>
    </div>
  );
}

const dateFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

function formatShotTime(photo: Photo) {
  if (photo.shot_datetime == null) return "Unknown date";
  const date = new Date(photo.shot_datetime);
  return Number.isNaN(date.getTime()) ? photo.shot_datetime : dateFormat.format(date);
}

function photoTitle(photo: Photo) {
  return photo.file_name_hint ?? photo.id;
}

/** Keeps shift-click from also selecting the page's text. */
function preventShiftSelection(event: React.MouseEvent) {
  if (event.shiftKey) event.preventDefault();
}

export function PhotoList({
  photos,
  selected,
  whitelistIndex,
  imageCatalog,
  reprocessing,
  onReprocess,
  onToggle,
}: PhotoViewProps) {
  const tags = useTagLabels();

  return (
    <div role="table" className="text-sm">
      <div
        role="row"
        className="text-muted-foreground bg-background sticky top-26 z-10 hidden grid-cols-[2rem_3.5rem_minmax(10rem,1.2fr)_10rem_minmax(12rem,2fr)_minmax(8rem,1fr)] gap-3 border-b px-4 py-2 text-xs font-medium md:grid"
      >
        <span />
        <span />
        <span role="columnheader">Photo</span>
        <span role="columnheader">Shot at</span>
        <span role="columnheader">Tags</span>
        <span role="columnheader">Whitelisted for</span>
      </div>
      {photos.map((photo, index) => {
        const isSelected = selected.has(photo.id);
        const entities = whitelistIndex?.get(photo.id) ?? [];
        return (
          <div
            key={photo.id}
            role="row"
            data-photo-id={photo.id}
            aria-selected={isSelected}
            onMouseDown={preventShiftSelection}
            onClick={(event) => onToggle(index, event)}
            className={cn(
              "group grid cursor-pointer grid-cols-[2rem_3.5rem_1fr] items-center gap-3 border-b px-4 py-2 transition-colors md:grid-cols-[2rem_3.5rem_minmax(10rem,1.2fr)_10rem_minmax(12rem,2fr)_minmax(8rem,1fr)]",
              isSelected ? "bg-primary/5 hover:bg-primary/10" : "hover:bg-muted/50",
            )}
          >
            <Checkbox
              checked={isSelected}
              // The row handles the click (with shift-range support).
              onClick={(event) => event.preventDefault()}
              aria-label={`Select ${photoTitle(photo)}`}
              tabIndex={-1}
            />
            <PhotoThumb photo={photo} className="size-14 rounded-md" />
            <div className="min-w-0">
              <p className="truncate font-medium">{photoTitle(photo)}</p>
              <p className="text-muted-foreground truncate font-mono text-xs">{photo.id}</p>
              <ImageIds
                photo={photo}
                catalog={imageCatalog}
                pending={reprocessing.has(photo.id)}
                onReprocess={onReprocess}
              />
              <p className="text-muted-foreground text-xs md:hidden">{formatShotTime(photo)}</p>
            </div>
            <span className="text-muted-foreground hidden text-xs md:block">
              {formatShotTime(photo)}
            </span>
            <div className="col-span-3 flex flex-wrap gap-1 md:col-span-1">
              {photo.tags.map((tag) => (
                <TagBadge key={tag} label={tags.label(tag)} />
              ))}
            </div>
            <div className="col-span-3 flex flex-wrap gap-1 md:col-span-1">
              {entities.map((entity) => (
                <Badge key={entity} variant="outline" className="font-normal">
                  <ShieldCheckIcon />
                  {entity}
                </Badge>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// The tile is itself a button, so reprocessing from the grid goes through the selection header.
export function PhotoGrid({
  photos,
  selected,
  whitelistIndex,
  imageCatalog,
  reprocessing,
  onToggle,
}: PhotoViewProps) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-2 p-4">
      {photos.map((photo, index) => {
        const isSelected = selected.has(photo.id);
        const entities = whitelistIndex?.get(photo.id) ?? [];
        const missing = missingImages(photo, imageCatalog);
        const pending = reprocessing.has(photo.id);
        return (
          <button
            key={photo.id}
            type="button"
            data-photo-id={photo.id}
            aria-pressed={isSelected}
            title={[
              photoTitle(photo),
              formatShotTime(photo),
              photo.tags.join(", "),
              `images: ${Object.keys(photo.images).join(", ") || "none"}`,
              missing.length > 0 && `missing: ${missing.join(", ")}`,
            ]
              .filter(Boolean)
              .join("\n")}
            onMouseDown={preventShiftSelection}
            onClick={(event) => onToggle(index, event)}
            className={cn(
              "group focus-visible:ring-ring relative aspect-square overflow-hidden rounded-lg outline-none focus-visible:ring-2",
              isSelected && "ring-primary ring-2 ring-offset-2 ring-offset-background",
            )}
          >
            <PhotoThumb
              photo={photo}
              className={cn("size-full transition-transform", isSelected && "scale-95 rounded-md")}
            />
            <span
              className={cn(
                "absolute top-1.5 left-1.5 flex size-5 items-center justify-center rounded-full border-2 border-white shadow transition-opacity",
                isSelected
                  ? "bg-primary text-primary-foreground opacity-100"
                  : "bg-black/20 opacity-0 group-hover:opacity-100",
              )}
            >
              {isSelected && <CheckIcon className="size-3" />}
            </span>
            <span className="absolute inset-x-1.5 bottom-1.5 flex flex-wrap gap-1">
              {photo.tags.length > 0 && (
                <Badge className="bg-black/60 px-1.5 text-white backdrop-blur-sm">
                  {photo.tags.length} tag{photo.tags.length === 1 ? "" : "s"}
                </Badge>
              )}
              {entities.length > 0 && (
                <Badge className="bg-black/60 px-1.5 text-white backdrop-blur-sm">
                  <ShieldCheckIcon />
                  {entities.length}
                </Badge>
              )}
              {(missing.length > 0 || pending) && (
                <Badge className="bg-destructive/80 px-1.5 text-white backdrop-blur-sm">
                  {pending ? <RefreshCwIcon className="animate-spin" /> : <ImageOffIcon />}
                  {missing.length}
                </Badge>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}

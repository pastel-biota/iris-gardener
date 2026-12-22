import {
  CameraIcon,
  CheckIcon,
  CircleAlertIcon,
  ImageOffIcon,
  Loader2Icon,
  RefreshCwIcon,
  UnplugIcon,
  XIcon,
} from "lucide-react";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import {
  camera,
  type CameraFile,
  type CameraListing,
  type CameraPhoto,
  cameraUnavailableReason,
  getImportedKeys,
  rememberImported,
  useCamera,
} from "~/lib/ptp/camera";
import { useIris } from "~/lib/session";
import { useUploadQueue, useUploads } from "~/lib/uploads";
import { cn } from "~/lib/utils";

const PAGE = 200;

/**
 * Picks photos from a camera connected over USB. Sits beside the page instead of on top of it, so
 * the photo list stays usable.
 */
export function CameraPanel({ onClose }: { onClose: () => void }) {
  const state = useCamera();
  const unavailable = cameraUnavailableReason();

  return (
    <aside
      aria-label="Camera"
      data-own-keys
      className="bg-background fixed top-14 right-0 bottom-0 z-20 flex w-88 max-w-full shrink-0 flex-col border-l text-sm shadow-lg xl:sticky xl:h-[calc(100svh-3.5rem)] xl:self-start xl:shadow-none"
    >
      <div className="flex h-12 shrink-0 items-center gap-1 border-b pr-2 pl-4">
        <CameraIcon className="mr-1 size-4 shrink-0" />
        <span className="min-w-0 flex-1 truncate font-medium">
          {state.status === "connected" ? state.model : "Camera"}
        </span>
        {state.status === "connected" && (
          <>
            <Button
              variant="ghost"
              size="icon-sm"
              title="Look for new photos on the camera"
              aria-label="Look for new photos on the camera"
              disabled={state.listing}
              onClick={() => void camera.refresh()}
            >
              <RefreshCwIcon className={cn(state.listing && "animate-spin")} />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              title="Disconnect"
              aria-label="Disconnect the camera"
              onClick={() => void camera.disconnect()}
            >
              <UnplugIcon />
            </Button>
          </>
        )}
        <Button variant="ghost" size="icon-sm" aria-label="Close the camera panel" onClick={onClose}>
          <XIcon />
        </Button>
      </div>

      {state.status === "connected" ? (
        <CameraPhotos
          photos={state.photos}
          rawOnlyCount={state.rawOnlyCount}
          listing={state.listing}
        />
      ) : (
        <div className="flex flex-col gap-4 p-4">
          {unavailable ? (
            <Alert>
              <CircleAlertIcon />
              <AlertTitle>Can't connect to a camera</AlertTitle>
              <AlertDescription>{unavailable}</AlertDescription>
            </Alert>
          ) : (
            <>
              {state.status === "disconnected" && state.error && (
                <Alert variant="destructive">
                  <CircleAlertIcon />
                  <AlertTitle>Not connected</AlertTitle>
                  <AlertDescription>{state.error}</AlertDescription>
                </Alert>
              )}
              <p className="text-muted-foreground">
                Connect the camera with a USB cable and turn it on. Its USB (PC connection) mode must
                not be the card reader one.
              </p>
              <Button disabled={state.status === "connecting"} onClick={() => void camera.connect()}>
                {state.status === "connecting" ? (
                  <Loader2Icon className="animate-spin" />
                ) : (
                  <CameraIcon />
                )}
                {state.status === "connecting" ? "Connecting…" : "Connect"}
              </Button>
              {state.status === "disconnected" && state.error && (
                <Button variant="ghost" onClick={() => void camera.connect({ choose: true })}>
                  Choose another device…
                </Button>
              )}
            </>
          )}
        </div>
      )}
    </aside>
  );
}

const dayFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

/** `20261222T120000` → a readable date */
function dayLabel(day: string) {
  const match = /^(\d{4})(\d{2})(\d{2})$/.exec(day);
  if (!match) return "Unknown date";
  return dayFormat.format(new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
}

function formatSize(bytes: number) {
  return bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.ceil(bytes / 1e6)} MB`;
}

const includeRawStorageKey = "iris-gardener:import-raw";

function useIncludeRaw() {
  const [includeRaw, setIncludeRaw] = useState(
    () => window.localStorage.getItem(includeRawStorageKey) !== "false",
  );
  return [
    includeRaw,
    (value: boolean) => {
      setIncludeRaw(value);
      window.localStorage.setItem(includeRawStorageKey, String(value));
    },
  ] as const;
}

type ImportStatus = "waiting" | "imported" | "raw-missing" | "new";

function CameraPhotos({
  photos,
  rawOnlyCount,
  listing,
}: CameraListing & { listing: boolean }) {
  const { origin } = useIris();
  const queue = useUploadQueue();
  const { uploads, counts } = useUploads(queue);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const anchor = useRef<string | null>(null);
  const [shown, setShown] = useState(PAGE);
  const [includeRaw, setIncludeRaw] = useIncludeRaw();
  const hasRaw = useMemo(() => photos.some(({ raw }) => raw), [photos]);

  // The RAW of a failed one may be all that is missing.
  const registered = counts.done + counts.duplicate + counts.failed;
  // Read again whenever a photo gets registered.
  const imported = useMemo(() => getImportedKeys(origin), [origin, registered]);
  const waiting = useMemo(() => {
    const active = uploads.filter(({ status }) => ["queued", "reading", "sending"].includes(status));
    return new Set(active.map(({ key }) => key));
  }, [uploads]);

  const statusOf = useCallback(
    ({ key, raw }: CameraPhoto): ImportStatus => {
      if (waiting.has(key)) return "waiting";
      if (!imported.has(key)) return "new";
      return includeRaw && raw && !imported.has(raw.key) ? "raw-missing" : "imported";
    },
    [imported, waiting, includeRaw],
  );
  // Ones imported without their RAW count too: importing them again adds just the RAW.
  const fresh = useMemo(
    () => photos.filter((photo) => ["new", "raw-missing"].includes(statusOf(photo))),
    [photos, statusOf],
  );
  const selectedPhotos = useMemo(
    () => photos.filter(({ key }) => selected.has(key)),
    [photos, selected],
  );
  const days = useMemo(() => {
    const groups = new Map<string, CameraPhoto[]>();
    for (const photo of photos.slice(0, shown)) {
      const day = photo.createdAt.slice(0, 8);
      const group = groups.get(day);
      if (group) group.push(photo);
      else groups.set(day, [photo]);
    }
    return [...groups];
  }, [photos, shown]);

  const onToggle = useCallback(
    (key: string, shiftKey: boolean) => {
      const from = photos.findIndex((photo) => photo.key === anchor.current);
      const to = photos.findIndex((photo) => photo.key === key);
      anchor.current = key;
      setSelected((current) => {
        const next = new Set(current);
        const range =
          shiftKey && from >= 0 ? photos.slice(Math.min(from, to), Math.max(from, to) + 1) : [];
        const select = !current.has(key);
        for (const target of [key, ...range.map((photo) => photo.key)]) {
          if (select) next.add(target);
          else next.delete(target);
        }
        return next;
      });
    },
    [photos],
  );

  const fileSource = (file: CameraFile) => ({
    name: file.fileName,
    size: file.size,
    read: (onProgress: (fraction: number) => void, signal: AbortSignal) =>
      camera.readFile(file, (received, total) => onProgress(received / total), signal),
    onRegistered: () => rememberImported(origin, file),
  });

  function importSelected() {
    // The camera gives the newest first; register in the order they were taken.
    queue.add(
      [...selectedPhotos].reverse().map((photo) => ({
        key: photo.key,
        ...fileSource(photo),
        raw: includeRaw && photo.raw ? fileSource(photo.raw) : undefined,
      })),
    );
    setSelected(new Set());
  }

  const sentinel = useRef<HTMLDivElement>(null);
  const hasMore = shown < photos.length;
  useEffect(() => {
    const element = sentinel.current;
    if (!element || !hasMore) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) setShown((current) => current + PAGE);
      },
      { rootMargin: "600px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
    // `shown`: observe again after each page, in case the sentinel is still in view.
  }, [hasMore, shown]);

  if (photos.length === 0) {
    return (
      <p className="text-muted-foreground flex items-center gap-2 p-4">
        {listing && <Loader2Icon className="size-4 animate-spin" />}
        {listing ? "Listing the photos…" : "No JPEG photos on this camera."}
      </p>
    );
  }

  return (
    <>
      <div className="text-muted-foreground flex shrink-0 items-center gap-2 border-b px-4 py-2 text-xs">
        <span className="flex-1 tabular-nums">
          {photos.length} photos, {fresh.length} new
        </span>
        <Button
          variant="outline"
          size="xs"
          disabled={fresh.length === 0}
          onClick={() => setSelected(new Set(fresh.map(({ key }) => key)))}
        >
          Select new
        </Button>
        <Button
          variant="ghost"
          size="xs"
          disabled={selected.size === 0}
          onClick={() => setSelected(new Set())}
        >
          Clear
        </Button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        {days.map(([day, group]) => (
          <section key={day}>
            <h3 className="bg-background sticky top-0 z-10 py-2 text-xs font-medium">
              {dayLabel(day)}
            </h3>
            <div className="grid grid-cols-3 gap-2">
              {group.map((photo) => (
                <CameraTile
                  key={photo.key}
                  photo={photo}
                  selected={selected.has(photo.key)}
                  status={statusOf(photo)}
                  onToggle={onToggle}
                />
              ))}
            </div>
          </section>
        ))}
        <div ref={sentinel} />
      </div>

      <div className="flex shrink-0 flex-col gap-3 border-t p-3">
        {hasRaw && (
          <label className="flex cursor-pointer items-center gap-2 select-none">
            <Checkbox
              checked={includeRaw}
              onCheckedChange={(checked) => setIncludeRaw(checked === true)}
            />
            Include RAW files
          </label>
        )}
        {rawOnlyCount > 0 && (
          <p className="text-muted-foreground text-xs">
            {rawOnlyCount} RAW {rawOnlyCount === 1 ? "file has" : "files have"} no JPEG and can't be
            imported.
          </p>
        )}
        <Button className="w-full" disabled={selectedPhotos.length === 0} onClick={importSelected}>
          {selectedPhotos.length === 0
            ? "Select photos to import"
            : `Import ${selectedPhotos.length} (${formatSize(
                selectedPhotos.reduce(
                  (sum, { size, raw }) => sum + size + (includeRaw && raw ? raw.size : 0),
                  0,
                ),
              )})`}
        </Button>
      </div>
    </>
  );
}

const STATUS_LABEL: Record<ImportStatus, string | null> = {
  waiting: "Importing",
  imported: "Imported",
  "raw-missing": "RAW not imported",
  new: null,
};

const CameraTile = memo(function CameraTile({
  photo,
  selected,
  status,
  onToggle,
}: {
  photo: CameraPhoto;
  selected: boolean;
  status: ImportStatus;
  onToggle: (key: string, shiftKey: boolean) => void;
}) {
  const element = useRef<HTMLButtonElement>(null);
  const [thumbnail, setThumbnail] = useState<string | "none">();

  useEffect(() => {
    if (!element.current || thumbnail) return;
    let request: AbortController | undefined;
    // Drop the request when the tile is scrolled away before its turn comes.
    const observer = new IntersectionObserver(([entry]) => {
      request?.abort();
      if (!entry?.isIntersecting) return;
      const { signal } = (request = new AbortController());
      camera.getThumbnail(photo.handle, signal).then(setThumbnail, () => {
        if (!signal.aborted) setThumbnail("none");
      });
    });
    observer.observe(element.current);
    return () => {
      observer.disconnect();
      request?.abort();
    };
  }, [photo.handle, thumbnail]);

  const label = STATUS_LABEL[status];
  return (
    <button
      ref={element}
      type="button"
      aria-pressed={selected}
      aria-label={[photo.fileName, photo.raw && "with RAW", label].filter(Boolean).join(", ")}
      title={photo.fileName}
      onMouseDown={(event) => event.shiftKey && event.preventDefault()}
      onClick={(event) => onToggle(photo.key, event.shiftKey)}
      className={cn(
        "bg-muted focus-visible:ring-ring relative aspect-square overflow-hidden rounded-md outline-none focus-visible:ring-2",
        selected && "ring-primary ring-offset-background ring-2 ring-offset-2",
      )}
    >
      {thumbnail === "none" ? (
        <ImageOffIcon className="text-muted-foreground mx-auto size-4" />
      ) : (
        thumbnail && (
          <img
            src={thumbnail}
            alt=""
            draggable={false}
            className={cn("size-full object-cover", (status === "imported" || status === "waiting") && "opacity-40")}
          />
        )
      )}
      {selected && (
        <span className="bg-primary text-primary-foreground absolute top-1 left-1 flex size-4 items-center justify-center rounded-full">
          <CheckIcon className="size-3" />
        </span>
      )}
      <span className="absolute inset-x-0 bottom-0 truncate bg-black/60 px-1 text-[0.65rem] text-white">
        {label ?? photo.fileName}
      </span>
      {photo.raw && (
        <span className="absolute top-1 right-1 rounded bg-black/60 px-1 text-[0.6rem] font-medium text-white">
          RAW
        </span>
      )}
    </button>
  );
});

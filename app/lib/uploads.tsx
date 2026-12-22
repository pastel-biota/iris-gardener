// Uploading photos in the background. The queue belongs to the signed-in console rather than to a
// page or a dialog, so everything else stays usable while it runs.

import { useQueryClient } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useMemo, useSyncExternalStore } from "react";

import { type IrisClient, IrisError, type UploadOptions } from "./iris/client";
import { errorMessage } from "./pool";
import { refreshPhotos } from "./queries";
import { useIris } from "./session";

// Iris decodes the image before it answers; don't make it hold too many at once. Two also let one
// photo be read from the camera while another is being sent.
const CONCURRENCY = 2;
const EMIT_INTERVAL_MS = 100;
// Iris generates the images after it answered, and its index catches up a few seconds later.
const REFRESH_DELAYS_MS = [5_000, 20_000];
const REFRESH_INTERVAL_MS = 20_000;

export interface UploadSource {
  /** Identifies the photo at its source, to tell what is in the queue already. */
  key?: string;
  name: string;
  size: number;
  /** Where to read the photo from. Resolves to the photo itself. */
  read: (onProgress: (fraction: number) => void, signal: AbortSignal) => Promise<Blob>;
  /** Called when the photo is in Iris, whether it was sent now or had been there already. */
  onRegistered?: () => void;
  /** The RAW file of the same shot, attached to the photo after it is registered. */
  raw?: Pick<UploadSource, "name" | "size" | "read" | "onRegistered">;
}

export type UploadStatus = "queued" | "reading" | "sending" | "done" | "duplicate" | "failed";

export interface Upload {
  id: number;
  key?: string;
  name: string;
  size: number;
  status: UploadStatus;
  /** 0 to 1, of the current status */
  progress: number;
  hasRaw: boolean;
  /** Whether `status` is about the RAW file rather than the photo itself. */
  onRaw: boolean;
  error?: string;
}

export interface UploadsSnapshot {
  uploads: readonly Upload[];
  counts: Record<UploadStatus, number>;
  /** Neither finished nor failed yet */
  remaining: number;
}

function snapshotOf(uploads: readonly Upload[]): UploadsSnapshot {
  const counts = { queued: 0, reading: 0, sending: 0, done: 0, duplicate: 0, failed: 0 };
  for (const upload of uploads) counts[upload.status] += 1;
  return { uploads, counts, remaining: counts.queued + counts.reading + counts.sending };
}

const EMPTY = snapshotOf([]);

export class UploadQueue {
  private readonly uploads = new Map<number, Upload>();
  private readonly sources = new Map<number, UploadSource>();
  private readonly listeners = new Set<() => void>();
  private snapshot = EMPTY;
  private emitTimer: number | undefined;
  private nextId = 1;
  private workers = 0;
  private abort = new AbortController();

  constructor(
    private readonly iris: IrisClient,
    private readonly onUploaded: () => void,
  ) {}

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  readonly getSnapshot = () => this.snapshot;

  add(sources: readonly UploadSource[]) {
    for (const source of sources) {
      const id = this.nextId++;
      this.sources.set(id, source);
      this.uploads.set(id, {
        id,
        key: source.key,
        name: source.name,
        size: source.size + (source.raw?.size ?? 0),
        hasRaw: source.raw !== undefined,
        onRaw: false,
        status: "queued",
        progress: 0,
      });
    }
    this.emit();
    this.start();
  }

  retryFailed() {
    for (const upload of this.uploads.values()) {
      if (upload.status === "failed") {
        this.update(upload.id, { status: "queued", progress: 0, error: undefined });
      }
    }
    this.start();
  }

  /**
   * Forgets the photos that aren't sent yet, including the ones on the way. The ones that Iris is
   * already processing get registered anyway, so they stay.
   */
  cancel() {
    this.abort.abort();
    this.abort = new AbortController();
    this.remove(
      ({ status, progress }) =>
        status === "queued" || status === "reading" || (status === "sending" && progress < 1),
    );
  }

  clearFinished() {
    this.remove((upload) => ["done", "duplicate", "failed"].includes(upload.status));
  }

  private remove(predicate: (upload: Upload) => boolean) {
    for (const upload of [...this.uploads.values()]) {
      if (!predicate(upload)) continue;
      this.uploads.delete(upload.id);
      this.sources.delete(upload.id);
    }
    this.emit();
  }

  private update(id: number, change: Partial<Upload>) {
    const upload = this.uploads.get(id);
    if (!upload) return; // canceled meanwhile
    this.uploads.set(id, { ...upload, ...change });
    this.emit();
  }

  /** Progress events come far more often than the screen needs. */
  private emit() {
    this.emitTimer ??= window.setTimeout(() => {
      this.emitTimer = undefined;
      this.snapshot = snapshotOf([...this.uploads.values()]);
      for (const listener of this.listeners) listener();
    }, EMIT_INTERVAL_MS);
  }

  private start() {
    while (this.workers < CONCURRENCY && this.nextQueued()) {
      this.workers += 1;
      void this.work();
    }
  }

  private nextQueued() {
    for (const upload of this.uploads.values()) if (upload.status === "queued") return upload;
  }

  private async work() {
    try {
      for (let next = this.nextQueued(); next; next = this.nextQueued()) {
        await this.upload(next.id, this.sources.get(next.id)!, this.abort.signal);
      }
    } finally {
      this.workers -= 1;
    }
  }

  private async upload(id: number, source: UploadSource, signal: AbortSignal) {
    const onProgress = (progress: number) => this.update(id, { progress });
    this.update(id, { status: "reading", progress: 0, onRaw: false });
    try {
      const photo = await source.read(onProgress, signal);
      if (signal.aborted) return;
      this.update(id, { status: "sending", progress: 0 });
      const isNew = await this.register(photo, source.name, { onProgress, signal });
      source.onRegistered?.();
      if (isNew) this.onUploaded();

      const { raw } = source;
      if (raw && !signal.aborted) {
        // By the hash rather than by the name: cameras reuse the names after a while.
        const hash = await sha256(photo);
        this.update(id, { status: "reading", progress: 0, onRaw: true });
        const rawFile = await raw.read(onProgress, signal);
        if (signal.aborted) return;
        this.update(id, { status: "sending", progress: 0 });
        await this.iris.attachRaw(hash, rawFile, raw.name, { onProgress, signal });
        raw.onRegistered?.();
        this.onUploaded();
      }
      this.update(id, { status: isNew || raw ? "done" : "duplicate", progress: 1 });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      this.update(id, { status: "failed", error: errorMessage(error) });
    }
  }

  /** Resolves to `false` when Iris had the photo already. */
  private async register(photo: Blob, name: string, opts: UploadOptions) {
    try {
      await this.iris.uploadPhoto(photo, name, opts);
      return true;
    } catch (error) {
      if (error instanceof IrisError && error.status === 409) return false;
      throw error;
    }
  }
}

async function sha256(blob: Blob) {
  const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Refreshes the photo lists so that new photos, and then their previews, show up. */
function createRefresher(refresh: () => void) {
  let timers: number[] = [];
  let last = Date.now();
  const refreshNow = () => {
    last = Date.now();
    refresh();
  };
  return {
    schedule() {
      const now = Date.now();
      if (timers.length === 0) last = now;
      timers.forEach((timer) => window.clearTimeout(timer));
      timers = REFRESH_DELAYS_MS.map((delay, i) =>
        window.setTimeout(() => {
          if (i === REFRESH_DELAYS_MS.length - 1) timers = [];
          refreshNow();
        }, delay),
      );
      // During a long run the timers above keep being postponed, so refresh now and then.
      if (now - last >= REFRESH_INTERVAL_MS) refreshNow();
    },
    stop() {
      timers.forEach((timer) => window.clearTimeout(timer));
    },
  };
}

const UploadQueueContext = createContext<UploadQueue | null>(null);

export function UploadQueueProvider({ children }: { children: React.ReactNode }) {
  const iris = useIris();
  const queryClient = useQueryClient();
  const { queue, refresher } = useMemo(() => {
    const refresher = createRefresher(
      () => refreshPhotos(queryClient, iris.origin),
    );
    return { queue: new UploadQueue(iris, refresher.schedule), refresher };
  }, [iris, queryClient]);

  // Signing out ends the uploads: they can't go on without the session.
  useEffect(
    () => () => {
      queue.cancel();
      refresher.stop();
    },
    [queue, refresher],
  );

  return (
    <UploadQueueContext.Provider value={queue}>
      <LeaveGuard queue={queue} />
      {children}
    </UploadQueueContext.Provider>
  );
}

/** Closing the tab would lose the photos that aren't sent yet, so let the browser ask first. */
function LeaveGuard({ queue }: { queue: UploadQueue }) {
  const busy = useUploads(queue).remaining > 0;
  useEffect(() => {
    if (!busy) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [busy]);
  return null;
}

export function useUploadQueue(): UploadQueue {
  const queue = useContext(UploadQueueContext);
  if (!queue) throw new Error("useUploadQueue() must be used within the logged-in layout");
  return queue;
}

export function useUploads(queue: UploadQueue): UploadsSnapshot {
  return useSyncExternalStore(queue.subscribe, queue.getSnapshot, () => EMPTY);
}

/** What Iris can decode. RAW files can't be registered on their own. */
export const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

export function fileSource(file: File): UploadSource {
  return { name: file.name, size: file.size, read: () => Promise.resolve(file) };
}

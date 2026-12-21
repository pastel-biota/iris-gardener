// Generated images (`photo.images`: icon, thumbnail, main, ...) and asking Iris to fill in the
// missing ones.
//
// Iris doesn't report its configured `[image.sizes]`, so "which images should exist" is inferred
// from the photos at hand: an image ID that any loaded photo has is expected on all of them.

import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";

import type { Photo } from "./iris/types";
import { errorMessage, runPool } from "./pool";
import { patchPhotosInCache } from "./queries";
import { useIris } from "./session";

const CONCURRENCY = 4;
const POLL_INTERVAL_MS = 2_000;
const POLL_TIMEOUT_MS = 60_000;

/** Every image ID seen on the photos, smallest first (by the largest size seen for it). */
export function imageCatalog(photos: readonly Photo[]): string[] {
  const pixels = new Map<string, number>();
  for (const photo of photos) {
    for (const [id, meta] of Object.entries(photo.images)) {
      pixels.set(id, Math.max(pixels.get(id) ?? 0, meta.width * meta.height));
    }
  }
  return [...pixels]
    .sort(([idA, a], [idB, b]) => a - b || idA.localeCompare(idB))
    .map(([id]) => id);
}

export function missingImages(photo: Photo, catalog: readonly string[]): string[] {
  return catalog.filter((id) => !Object.hasOwn(photo.images, id));
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function plural(count: number, noun: string) {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

/**
 * Reprocessing state shared by the row buttons and the bulk action.
 *
 * `reprocess` requests the jobs, then polls each photo (`GET /photos/{id}` reads the metadata
 * file, so it is fresh, unlike the list's index) and patches the cached lists as images appear.
 */
export function useReprocess() {
  const iris = useIris();
  const queryClient = useQueryClient();
  const inFlight = useRef(new Set<string>());
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());

  const reprocess = useCallback(
    async (photos: readonly Photo[], catalog: readonly string[]) => {
      const targets = photos.filter((photo) => !inFlight.current.has(photo.id));
      if (targets.length === 0) return;
      const ids = targets.map((photo) => photo.id);
      const update = (fn: (set: Set<string>) => void) => {
        fn(inFlight.current);
        setPending(new Set(inFlight.current));
      };
      update((set) => ids.forEach((id) => set.add(id)));

      const toastId = toast.loading(`Reprocessing ${plural(targets.length, "photo")}…`);
      try {
        const requested = await runPool(targets, CONCURRENCY, (photo) =>
          iris.reprocessPhoto(photo.id),
        );
        if (requested.failed.length > 0) {
          toast.error(
            `Couldn't request reprocessing for ${plural(requested.failed.length, "photo")}: ${errorMessage(requested.failed[0]!.error)}`,
          );
          update((set) => requested.failed.forEach(({ item }) => set.delete(item.id)));
        }

        let waiting = requested.succeeded.map(({ item }) => item);
        const deadline = Date.now() + POLL_TIMEOUT_MS;
        while (waiting.length > 0 && Date.now() < deadline) {
          await sleep(POLL_INTERVAL_MS);
          const polled = await runPool(waiting, CONCURRENCY, (photo) => iris.getPhoto(photo.id));
          const fresh = polled.succeeded.map(({ result }) => result);
          patchPhotosInCache(queryClient, iris.origin, fresh);
          const done = new Set(
            fresh.filter((photo) => missingImages(photo, catalog).length === 0).map((p) => p.id),
          );
          update((set) => done.forEach((id) => set.delete(id)));
          waiting = waiting.filter((photo) => !done.has(photo.id));
        }

        const finished = requested.succeeded.length - waiting.length;
        if (waiting.length > 0) {
          toast.warning(
            `${plural(waiting.length, "photo")} still missing images after ${POLL_TIMEOUT_MS / 1000}s`,
            {
              id: toastId,
              description:
                "Iris may still be working on them (reload later), or the job failed (check Iris' log).",
            },
          );
        } else if (finished > 0) {
          toast.success(`Reprocessed ${plural(finished, "photo")}`, { id: toastId });
        } else {
          toast.dismiss(toastId);
        }
      } finally {
        update((set) => ids.forEach((id) => set.delete(id)));
      }
    },
    [iris, queryClient],
  );

  return { pending, reprocess };
}

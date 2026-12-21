// Downloading a photo's related files (original image, RAW, ...) from
// `GET /photos/{id}/files/{name}`, which only administrators may call.
//
// The client authenticates with a bearer header, which a plain `<a href download>` can't send,
// so the file is fetched into a Blob and saved through a temporary object URL.

import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";

import { IrisError } from "./iris/client";
import type { Photo, PhotoRelatedFile, PhotoRelatedFileRole } from "./iris/types";
import { errorMessage } from "./pool";
import { useIris } from "./session";

const ROLE_ORDER: readonly PhotoRelatedFileRole[] = ["Original", "RAW"];

function roleRank(file: PhotoRelatedFile) {
  const ranks = file.role.map((role) => ROLE_ORDER.indexOf(role)).filter((rank) => rank >= 0);
  return ranks.length > 0 ? Math.min(...ranks) : ROLE_ORDER.length;
}

/** `photo.files` as `[name, file]`, originals first, then RAW files, then by name. */
export function relatedFiles(photo: Photo): [string, PhotoRelatedFile][] {
  return Object.entries(photo.files ?? {}).sort(
    ([nameA, a], [nameB, b]) => roleRank(a) - roleRank(b) || nameA.localeCompare(nameB),
  );
}

export function relatedFileLabel(file: PhotoRelatedFile) {
  return file.role.length > 0 ? file.role.join(" + ") : "File";
}

function downloadFailure(error: unknown): string {
  if (error instanceof IrisError) {
    switch (error.status) {
      case 401:
        return "Your session has expired; sign in again.";
      case 403:
        return "Only administrators can download original files.";
      case 404:
        return `Not found on Iris (${error.message}). An Iris without the file download API also answers 404.`;
    }
  }
  return errorMessage(error);
}

/** Saves a Blob under `fileName` through a temporary `<a download>`. */
function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  // Revoking synchronously can cancel the download in some browsers; free the Blob a bit later.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * Download state for one photo's related files, keyed by file name.
 *
 * A download keeps going when the caller unmounts (e.g. the preview is closed), so a large file
 * isn't thrown away halfway.
 */
export function useRelatedFileDownload(photoId: string) {
  const iris = useIris();
  const inFlight = useRef(new Set<string>());
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [errors, setErrors] = useState<ReadonlyMap<string, string>>(new Map());

  const download = useCallback(
    async (fileName: string) => {
      if (inFlight.current.has(fileName)) return;
      inFlight.current.add(fileName);
      setBusy(new Set(inFlight.current));
      setErrors((current) => {
        const next = new Map(current);
        next.delete(fileName);
        return next;
      });
      try {
        saveBlob(await iris.getRelatedFileBlob(photoId, fileName), fileName);
      } catch (error) {
        const message = downloadFailure(error);
        setErrors((current) => new Map(current).set(fileName, message));
        toast.error(`Couldn't download ${fileName}`, { description: message });
      } finally {
        inFlight.current.delete(fileName);
        setBusy(new Set(inFlight.current));
      }
    },
    [iris, photoId],
  );

  return { busy, errors, download };
}

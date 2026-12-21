import { CircleAlertIcon, DownloadIcon, Loader2Icon } from "lucide-react";

import type { Photo } from "~/lib/iris/types";
import { relatedFileLabel, relatedFiles, useRelatedFileDownload } from "~/lib/related-files";
import { cn } from "~/lib/utils";

/**
 * One download button per related file of the photo (original image, RAW, ...), styled to sit
 * on top of the preview image. Renders nothing when the photo has no related files.
 */
export function RelatedFileButtons({ photo, className }: { photo: Photo; className?: string }) {
  const files = relatedFiles(photo);
  const { busy, errors, download } = useRelatedFileDownload(photo.id);
  if (files.length === 0) return null;

  return (
    <div className={cn("pointer-events-none flex flex-wrap gap-2", className)}>
      {files.map(([name, file]) => {
        const pending = busy.has(name);
        const error = errors.get(name);
        const label = relatedFileLabel(file);
        return (
          <button
            key={name}
            type="button"
            disabled={pending}
            onClick={() => void download(name)}
            title={
              pending
                ? `Downloading ${name}…`
                : error !== undefined
                  ? `${error}\nClick to retry.`
                  : `Download ${name} (${label})`
            }
            aria-label={`Download ${label} file ${name}`}
            aria-busy={pending}
            className={cn(
              "pointer-events-auto flex h-8 max-w-full min-w-0 items-center gap-1.5 rounded-full px-3 text-xs text-white backdrop-blur-sm outline-none focus-visible:ring-2 focus-visible:ring-white disabled:cursor-progress",
              error !== undefined
                ? "bg-destructive/80 hover:bg-destructive"
                : "bg-black/60 hover:bg-black/80",
            )}
          >
            {pending ? (
              <Loader2Icon className="size-3.5 shrink-0 animate-spin" />
            ) : error !== undefined ? (
              <CircleAlertIcon className="size-3.5 shrink-0" />
            ) : (
              <DownloadIcon className="size-3.5 shrink-0" />
            )}
            <span className="shrink-0 font-medium">{label}</span>
            <span className="truncate font-mono opacity-80">{name}</span>
          </button>
        );
      })}
    </div>
  );
}

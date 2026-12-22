import {
  ChevronDownIcon,
  ChevronUpIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  CopyIcon,
  Loader2Icon,
  RotateCwIcon,
  XIcon,
} from "lucide-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import {
  type Upload,
  type UploadStatus,
  type UploadsSnapshot,
  useUploadQueue,
  useUploads,
} from "~/lib/uploads";
import { cn } from "~/lib/utils";

// The queue can hold thousands of photos; the rest is summarized in one line.
const MAX_ROWS = 100;

/** What needs attention, or is moving, comes first. */
const STATUS_ORDER: Record<UploadStatus, number> = {
  failed: 0,
  sending: 1,
  reading: 2,
  queued: 3,
  duplicate: 4,
  done: 5,
};

function summary({ counts, remaining, uploads }: UploadsSnapshot) {
  if (remaining > 0) return `Uploading ${uploads.length - remaining + 1} of ${uploads.length}`;
  const parts = [
    counts.done > 0 && `${counts.done} uploaded`,
    counts.duplicate > 0 && `${counts.duplicate} already in Iris`,
    counts.failed > 0 && `${counts.failed} failed`,
  ];
  return parts.filter(Boolean).join(", ");
}

/** Reading and sending each make up a half of one file, and the RAW file a half of the photo. */
function fractionOf(upload: Upload) {
  const fraction = fileFractionOf(upload);
  if (!upload.hasRaw || isFinished(upload)) return fraction;
  return upload.onRaw ? 0.5 + fraction / 2 : fraction / 2;
}

const isFinished = ({ status }: Upload) => ["done", "duplicate", "failed"].includes(status);

function fileFractionOf(upload: Upload) {
  switch (upload.status) {
    case "queued":
      return 0;
    case "reading":
      return upload.progress / 2;
    case "sending":
      return 0.5 + upload.progress / 2;
    default:
      return 1;
  }
}

/** The progress of the uploads, in a corner. Shown only while there is something to tell. */
export function UploadPanel() {
  const queue = useUploadQueue();
  const snapshot = useUploads(queue);
  const [expanded, setExpanded] = useState(false);
  const { uploads, counts, remaining } = snapshot;
  if (uploads.length === 0) return null;

  const percent = Math.floor(
    (uploads.reduce((sum, upload) => sum + fractionOf(upload), 0) / uploads.length) * 100,
  );
  const rows = [...uploads].sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]);

  return (
    // Bottom left: the toasts are at the bottom right.
    <section
      aria-label="Uploads"
      className="bg-popover text-popover-foreground ring-foreground/10 fixed bottom-20 left-4 z-40 flex w-80 max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-lg text-sm shadow-lg ring-1 sm:bottom-4"
    >
      <div className="flex items-center gap-2 py-2 pr-2 pl-3">
        {remaining > 0 ? (
          <Loader2Icon className="size-4 shrink-0 animate-spin" />
        ) : counts.failed > 0 ? (
          <CircleAlertIcon className="text-destructive size-4 shrink-0" />
        ) : (
          <CircleCheckIcon className="size-4 shrink-0" />
        )}
        <span role="status" className="min-w-0 flex-1 font-medium tabular-nums">
          {summary(snapshot)}
        </span>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-expanded={expanded}
          aria-label={expanded ? "Hide the upload details" : "Show the upload details"}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? <ChevronDownIcon /> : <ChevronUpIcon />}
        </Button>
        {remaining === 0 && (
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Dismiss"
            onClick={() => queue.clearFinished()}
          >
            <XIcon />
          </Button>
        )}
      </div>

      {remaining > 0 && (
        <div
          role="progressbar"
          aria-label="Upload progress"
          aria-valuenow={percent}
          aria-valuemin={0}
          aria-valuemax={100}
          className="bg-muted h-1"
        >
          <div className="bg-primary h-full transition-[width]" style={{ width: `${percent}%` }} />
        </div>
      )}

      {expanded && (
        <ul className="max-h-64 overflow-y-auto border-t py-1">
          {rows.slice(0, MAX_ROWS).map((upload) => (
            <UploadRow key={upload.id} upload={upload} />
          ))}
          {rows.length > MAX_ROWS && (
            <li className="text-muted-foreground px-3 py-1 text-xs">
              and {rows.length - MAX_ROWS} more
            </li>
          )}
        </ul>
      )}

      {(remaining > 0 || counts.failed > 0) && (expanded || counts.failed > 0) && (
        <div className="flex justify-end gap-2 border-t p-2">
          {counts.failed > 0 && (
            <Button variant="outline" size="xs" onClick={() => queue.retryFailed()}>
              <RotateCwIcon />
              Retry {counts.failed} failed
            </Button>
          )}
          {remaining > 0 && (
            <Button variant="ghost" size="xs" onClick={() => queue.cancel()}>
              Cancel remaining
            </Button>
          )}
        </div>
      )}
    </section>
  );
}

const STATUS_LABEL: Record<UploadStatus, string> = {
  queued: "Waiting",
  reading: "Reading",
  sending: "Uploading",
  done: "Uploaded",
  duplicate: "Already in Iris",
  failed: "Failed",
};

function UploadRow({ upload }: { upload: Upload }) {
  const active = upload.status === "reading" || upload.status === "sending";
  return (
    <li className="px-3 py-1">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate" title={upload.name}>
          {upload.name}
        </span>
        <span
          className={cn(
            "flex shrink-0 items-center gap-1 text-xs tabular-nums",
            upload.status === "failed" ? "text-destructive" : "text-muted-foreground",
          )}
        >
          {upload.status === "duplicate" && <CopyIcon className="size-3" />}
          {/* Everything is sent, but Iris still has to decode the image. */}
          {upload.status === "sending" && upload.progress === 1
            ? "Processing"
            : STATUS_LABEL[upload.status]}
          {active && upload.onRaw && " RAW"}
          {upload.status === "done" && upload.hasRaw && " with RAW"}
          {active && upload.progress < 1 && ` ${Math.floor(upload.progress * 100)}%`}
        </span>
      </div>
      {upload.error && (
        <p className="text-destructive text-xs break-words">
          {upload.onRaw && "RAW file: "}
          {upload.error}
        </p>
      )}
    </li>
  );
}

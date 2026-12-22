import { CameraIcon, ImagesIcon, UploadIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import { ACCEPTED_TYPES, fileSource, type UploadQueue, useUploadQueue } from "~/lib/uploads";

function addFiles(queue: UploadQueue, files: File[]) {
  const accepted = files.filter((file) => ACCEPTED_TYPES.includes(file.type));
  const skipped = files.length - accepted.length;
  if (skipped > 0) {
    toast.warning(`Skipped ${skipped} file${skipped === 1 ? "" : "s"}`, {
      description: "Only JPEG, PNG, WebP, and GIF images can be uploaded.",
    });
  }
  if (accepted.length > 0) queue.add(accepted.map(fileSource));
}

export function UploadMenu({ onOpenCamera }: { onOpenCamera: () => void }) {
  const queue = useUploadQueue();
  const input = useRef<HTMLInputElement>(null);

  return (
    <>
      <input
        ref={input}
        type="file"
        multiple
        accept={ACCEPTED_TYPES.join(",")}
        className="hidden"
        aria-label="Photos to upload"
        onChange={(event) => {
          addFiles(queue, [...(event.target.files ?? [])]);
          event.target.value = ""; // so that the same files can be chosen again
        }}
      />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm">
            <UploadIcon />
            Upload
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuItem onSelect={() => input.current?.click()}>
            <ImagesIcon />
            Choose files…
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={onOpenCamera}>
            <CameraIcon />
            From a camera…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}

const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files") ?? false;

/** Accepts photos dropped anywhere on the page. */
export function UploadDropTarget() {
  const queue = useUploadQueue();
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    // dragenter / dragleave also fire for every element the pointer crosses.
    let depth = 0;
    const onDragEnter = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      depth += 1;
      setDragging(true);
    };
    const onDragLeave = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const onDragOver = (event: DragEvent) => {
      if (hasFiles(event)) event.preventDefault(); // allows dropping
    };
    const onDrop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault(); // the browser would open the file
      depth = 0;
      setDragging(false);
      addFiles(queue, [...(event.dataTransfer?.files ?? [])]);
    };
    window.addEventListener("dragenter", onDragEnter);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragenter", onDragEnter);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("drop", onDrop);
    };
  }, [queue]);

  if (!dragging) return null;
  return (
    <div className="border-primary bg-background/80 pointer-events-none fixed inset-2 z-50 flex items-center justify-center rounded-xl border-2 border-dashed font-medium">
      <UploadIcon className="mr-2 size-5" />
      Drop the photos to upload
    </div>
  );
}

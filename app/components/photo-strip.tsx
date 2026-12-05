import type { Photo } from "~/lib/iris/types";
import { cn } from "~/lib/utils";

import { PhotoThumb } from "./photo-thumb";
import { ScrollArea, ScrollBar } from "./ui/scroll-area";

/**
 * A single row of thumbnails that scrolls horizontally, so a dialog can show which photos it
 * acts on without growing taller. Thumbnails still load lazily as they scroll into view.
 */
export function PhotoStrip({ photos, className }: { photos: Photo[]; className?: string }) {
  return (
    <ScrollArea className={cn("w-full rounded-md", className)}>
      <ul className="flex w-max gap-1.5 pb-2.5" aria-label={`${photos.length} affected photos`}>
        {photos.map((photo) => (
          <li key={photo.id} title={photo.file_name_hint ?? photo.id}>
            <PhotoThumb photo={photo} className="size-16 rounded-md" />
          </li>
        ))}
      </ul>
      <ScrollBar orientation="horizontal" />
    </ScrollArea>
  );
}

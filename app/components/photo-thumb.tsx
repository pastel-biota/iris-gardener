import { ImageOffIcon } from "lucide-react";

import type { Photo } from "~/lib/iris/types";
import { pickPreviewImage, useAuthedImage, useInView } from "~/lib/queries";
import { cn } from "~/lib/utils";

/** A lazily loaded, authenticated preview. The representative color fills in while loading. */
export function PhotoThumb({ photo, className }: { photo: Photo; className?: string }) {
  const [ref, inView] = useInView<HTMLDivElement>();
  const imageId = pickPreviewImage(photo);
  const image = useAuthedImage(photo.id, imageId, inView);

  return (
    <div
      ref={ref}
      className={cn("relative overflow-hidden", className)}
      style={{ backgroundColor: photo.representative_color }}
    >
      {image.data ? (
        <img
          src={image.data}
          alt={photo.file_name_hint ?? photo.id}
          className="size-full object-cover"
          draggable={false}
        />
      ) : (
        (image.isError || imageId === undefined) && (
          <div
            className="flex size-full items-center justify-center bg-black/20 text-white"
            title={
              imageId === undefined
                ? "Iris has no generated preview for this photo"
                : "Failed to load the preview"
            }
          >
            <ImageOffIcon className="size-4" />
          </div>
        )
      )}
    </div>
  );
}

import { ImageOffIcon, Loader2Icon, XIcon } from "lucide-react";
import { Dialog as DialogPrimitive } from "radix-ui";

import { Dialog, DialogContent, DialogTitle } from "~/components/ui/dialog";
import { RelatedFileButtons } from "~/components/related-file-buttons";
import type { Photo } from "~/lib/iris/types";
import { errorMessage } from "~/lib/pool";
import {
  pickLargestImage,
  pickPreviewImage,
  useAuthedImage,
  useAuthedImageUncached,
} from "~/lib/queries";

/** Full-size view of one photo (opened with Space on the hovered row), with its file downloads. */
export function PhotoPreview({
  photo,
  onOpenChange,
}: {
  photo: Photo | undefined;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={photo !== undefined} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        // Size comes from the image box below, not the dialog's default max-width.
        className="w-auto max-w-none bg-transparent p-0 ring-0 sm:max-w-none"
        aria-describedby={undefined}
      >
        {photo && <PreviewImage photo={photo} />}
      </DialogContent>
    </Dialog>
  );
}

function PreviewImage({ photo }: { photo: Photo }) {
  const largeId = pickLargestImage(photo);
  const large = useAuthedImageUncached(photo.id, largeId);
  // Already cached by the row's thumbnail; shown scaled up until the large image arrives.
  const thumb = useAuthedImage(photo.id, pickPreviewImage(photo), true);
  const title = photo.file_name_hint ?? photo.id;

  const meta = largeId ? photo.images[largeId] : undefined;
  const ratio = meta && meta.width > 0 && meta.height > 0 ? meta.width / meta.height : 3 / 2;

  return (
    <>
      <DialogTitle className="sr-only">{title}</DialogTitle>
      <div
        className="relative overflow-hidden rounded-lg shadow-2xl"
        style={{
          // Fit inside 95vw × 90vh while keeping the image's aspect ratio.
          width: `min(95vw, calc(90vh * ${ratio}))`,
          aspectRatio: ratio,
          backgroundColor: photo.representative_color,
        }}
      >
        {(large.url ?? thumb.data) && (
          <img
            src={large.url ?? thumb.data}
            alt={title}
            className="size-full object-contain"
            draggable={false}
          />
        )}
        {(large.error !== undefined || largeId === undefined) && !thumb.data ? (
          <div className="absolute inset-0 flex items-center justify-center text-white">
            <ImageOffIcon className="size-8" />
          </div>
        ) : large.error !== undefined ? (
          <p className="absolute bottom-3 left-3 rounded-md bg-black/60 px-2 py-1 text-xs text-white backdrop-blur-sm">
            Full-size image unavailable ({errorMessage(large.error)}); showing the thumbnail.
          </p>
        ) : (
          !large.url && (
            <Loader2Icon className="absolute bottom-3 left-3 size-5 animate-spin text-white drop-shadow" />
          )
        )}
        <DialogPrimitive.Close
          className="absolute top-3 right-3 flex size-9 items-center justify-center rounded-full bg-black/60 text-white backdrop-blur-sm outline-none hover:bg-black/80 focus-visible:ring-2 focus-visible:ring-white"
          aria-label="Close"
        >
          <XIcon className="size-5" />
        </DialogPrimitive.Close>
        {/* After the close button, so that the dialog's initial focus doesn't land on a download. */}
        <RelatedFileButtons photo={photo} className="absolute top-3 right-15 left-3" />
      </div>
    </>
  );
}

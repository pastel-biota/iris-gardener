import { ChevronDownIcon, DownloadIcon, Loader2Icon } from "lucide-react";

import { Button } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import type { Photo } from "~/lib/iris/types";
import { relatedFileLabel, relatedFiles, useRelatedFileDownload } from "~/lib/related-files";

/**
 * "Download" button for the selection header, opening a menu with one entry per related file of
 * the photo (original image, RAW, ...). Meant for a single selected photo.
 */
export function RelatedFileMenu({ photo }: { photo: Photo }) {
  const files = relatedFiles(photo);
  const { busy, download } = useRelatedFileDownload(photo.id);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="outline" aria-busy={busy.size > 0}>
          {busy.size > 0 ? <Loader2Icon className="animate-spin" /> : <DownloadIcon />}
          Download
          <ChevronDownIcon className="opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      {/* The shared content is as wide as its trigger; let it fit the file names instead. */}
      <DropdownMenuContent align="start" className="w-auto max-w-[min(36rem,calc(100vw-2rem))]">
        {files.length === 0 ? (
          <DropdownMenuItem disabled>No original or RAW file registered</DropdownMenuItem>
        ) : (
          files.map(([name, file]) => {
            const pending = busy.has(name);
            return (
              <DropdownMenuItem
                key={name}
                disabled={pending}
                onSelect={() => void download(name)}
                aria-label={`Download ${relatedFileLabel(file)} file ${name}`}
                title={name}
              >
                {pending ? <Loader2Icon className="animate-spin" /> : <DownloadIcon />}
                <span className="shrink-0 font-medium">{relatedFileLabel(file)}</span>
                <span className="text-muted-foreground min-w-0 truncate font-mono text-xs">
                  {name}
                </span>
              </DropdownMenuItem>
            );
          })
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

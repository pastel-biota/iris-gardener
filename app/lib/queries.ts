import {
  type InfiniteData,
  type QueryClient,
  useInfiniteQuery,
  useQuery,
} from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";

import { IrisError } from "./iris/client";
import type { Photo, PhotosPage, TagIdent } from "./iris/types";
import { useIris } from "./session";

export const PAGE_SIZE = 100;

export const queryKeys = {
  photos: (origin: string, tags: TagIdent[]) => ["photos", origin, tags] as const,
  allPhotos: (origin: string) => ["photos", origin] as const,
  tags: (origin: string) => ["tags", origin] as const,
  whitelist: (origin: string) => ["whitelist", origin] as const,
  image: (origin: string, photoId: string, imageId: string) =>
    ["image", origin, photoId, imageId] as const,
};

export function usePhotos(tags: TagIdent[]) {
  const iris = useIris();
  return useInfiniteQuery({
    queryKey: queryKeys.photos(iris.origin, tags),
    queryFn: ({ pageParam, signal }) =>
      iris.listPhotos({ cursor: pageParam, size: PAGE_SIZE, tags }, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor,
  });
}

export function useTagRegistry() {
  const iris = useIris();
  return useQuery({
    queryKey: queryKeys.tags(iris.origin),
    queryFn: () => iris.getTags(),
    staleTime: 5 * 60_000,
  });
}

export function useWhitelist() {
  const iris = useIris();
  return useQuery({
    queryKey: queryKeys.whitelist(iris.origin),
    queryFn: () => iris.getWhitelist(),
    // 403 (not an administrator) and 404/405 (Iris without the whitelist read API) won't fix
    // themselves by retrying.
    retry: (count, error) =>
      !(error instanceof IrisError && error.status !== null && error.status < 500) && count < 2,
  });
}

/** photo ID → entities the photo is whitelisted for */
export function useWhitelistIndex() {
  const whitelist = useWhitelist();
  const index = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const [entity, photoIds] of Object.entries(whitelist.data?.entities ?? {})) {
      for (const id of photoIds) {
        const entities = map.get(id);
        if (entities) entities.push(entity);
        else map.set(id, [entity]);
      }
    }
    for (const entities of map.values()) entities.sort();
    return map;
  }, [whitelist.data]);
  const entities = useMemo(
    () => Object.keys(whitelist.data?.entities ?? {}).sort(),
    [whitelist.data],
  );
  return { ...whitelist, index, entities };
}

const INDEX_LAG_MS = 5_000;
let lastPatchedAt = 0;
let refreshTimer: number | undefined;

/**
 * Refetches the photo lists for changes made in the background (uploads), but not before Iris'
 * index has caught up with the metadata written from this console.
 */
export function refreshPhotos(queryClient: QueryClient, origin: string) {
  window.clearTimeout(refreshTimer);
  const wait = lastPatchedAt + INDEX_LAG_MS - Date.now();
  if (wait > 0) {
    refreshTimer = window.setTimeout(() => refreshPhotos(queryClient, origin), wait);
    return;
  }
  void queryClient.invalidateQueries(
    { queryKey: queryKeys.allPhotos(origin) },
    { cancelRefetch: false },
  );
}

/**
 * Replaces photos in every cached list page with the given (freshly saved) versions.
 *
 * The photo list is served from Iris' SQLite index, which only catches up with metadata writes
 * after its file watcher fires, so refetching right after a write could show stale tags.
 */
export function patchPhotosInCache(queryClient: QueryClient, origin: string, photos: Photo[]) {
  lastPatchedAt = Date.now();
  // A refetch that is already running would bring the old versions back.
  if (queryClient.isFetching({ queryKey: queryKeys.allPhotos(origin) }) > 0) {
    refreshPhotos(queryClient, origin);
  }
  const byId = new Map(photos.map((photo) => [photo.id, photo]));
  queryClient.setQueriesData<InfiniteData<PhotosPage>>(
    { queryKey: queryKeys.allPhotos(origin) },
    (data) =>
      data && {
        ...data,
        pages: data.pages.map((page) => ({
          ...page,
          photos: page.photos.map((photo) => byId.get(photo.id) ?? photo),
        })),
      },
  );
}

export function pickPreviewImage(photo: Photo): string | undefined {
  for (const candidate of ["thumbnail", "icon", "main"]) {
    if (photo.images[candidate]) return candidate;
  }
  return Object.keys(photo.images)[0];
}

/** Loads an image through the authenticated client and exposes it as an object URL. */
export function useAuthedImage(photoId: string, imageId: string | undefined, enabled: boolean) {
  const iris = useIris();
  return useQuery({
    queryKey: queryKeys.image(iris.origin, photoId, imageId ?? ""),
    queryFn: async ({ signal }) =>
      URL.createObjectURL(await iris.getImageBlob(photoId, imageId!, signal)),
    enabled: enabled && imageId !== undefined,
    // Images are immutable; keep the object URLs for the whole session.
    staleTime: Infinity,
    gcTime: Infinity,
    retry: 1,
  });
}

export function useInView<T extends Element>(rootMargin = "200px") {
  const [element, setElement] = useState<T | null>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    if (!element || inView) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) setInView(true);
      },
      { rootMargin },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [element, inView, rootMargin]);
  return [setElement, inView] as const;
}

/** The image with the most pixels (usually `main`), for the full-size preview. */
export function pickLargestImage(photo: Photo): string | undefined {
  let best: string | undefined;
  let bestPixels = -1;
  for (const [id, meta] of Object.entries(photo.images)) {
    const pixels = meta.width * meta.height;
    if (pixels > bestPixels) [best, bestPixels] = [id, pixels];
  }
  return best;
}

/**
 * Like `useAuthedImage`, but not cached: full-size images are large, so the object URL is
 * revoked as soon as the caller unmounts or switches to another image.
 */
export function useAuthedImageUncached(photoId: string, imageId: string | undefined) {
  const iris = useIris();
  const [state, setState] = useState<{ url?: string; error?: unknown }>({});
  useEffect(() => {
    if (imageId === undefined) return;
    const controller = new AbortController();
    let url: string | undefined;
    setState({});
    iris.getImageBlob(photoId, imageId, controller.signal).then(
      (blob) => {
        url = URL.createObjectURL(blob);
        setState({ url });
      },
      (error) => {
        if (!controller.signal.aborted) setState({ error });
      },
    );
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [iris, photoId, imageId]);
  return state;
}

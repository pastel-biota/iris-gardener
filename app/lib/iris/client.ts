import type {
  IrisEnvelope,
  Photo,
  PhotosPage,
  TagIdent,
  TagRegistry,
  WhitelistConfig,
} from "./types";

export class IrisError extends Error {
  /** HTTP status, or `null` when the request never got a response (network / CORS failure). */
  readonly status: number | null;

  constructor(status: number | null, message: string) {
    super(message);
    this.name = "IrisError";
    this.status = status;
  }

  get isNetworkError() {
    return this.status === null;
  }
}

/** Normalizes user input like `iris.example.com/` into `https://iris.example.com`. */
export function normalizeOrigin(input: string): string {
  let value = input.trim();
  if (!/^https?:\/\//i.test(value)) {
    value = `https://${value}`;
  }
  const url = new URL(value);
  // Keep any path prefix (Iris may be mounted under a sub-path behind a proxy),
  // but drop the trailing slash so paths can be appended safely.
  return `${url.origin}${url.pathname}`.replace(/\/+$/, "");
}

type Query = Record<string, string | number | string[] | undefined | null>;

export class IrisClient {
  readonly origin: string;
  private readonly sessionKey: string | null;
  private readonly onUnauthorized?: () => void;

  constructor(opts: {
    origin: string;
    sessionKey?: string | null;
    onUnauthorized?: () => void;
  }) {
    this.origin = opts.origin;
    this.sessionKey = opts.sessionKey ?? null;
    this.onUnauthorized = opts.onUnauthorized;
  }

  url(path: string, query?: Query): string {
    const url = new URL(this.origin + path);
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value == null) continue;
      if (Array.isArray(value)) {
        // Iris uses axum_extra's Query: multi-values are repeated keys.
        for (const item of value) url.searchParams.append(key, item);
      } else {
        url.searchParams.set(key, String(value));
      }
    }
    return url.toString();
  }

  private async raw(
    method: string,
    path: string,
    opts: { query?: Query; body?: unknown; signal?: AbortSignal } = {},
  ): Promise<Response> {
    const headers: Record<string, string> = { accept: "application/json" };
    if (this.sessionKey) headers.authorization = `Bearer ${this.sessionKey}`;
    if (opts.body !== undefined) headers["content-type"] = "application/json";

    let response: Response;
    try {
      response = await fetch(this.url(path, opts.query), {
        method,
        headers,
        body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
        signal: opts.signal,
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") throw error;
      throw new IrisError(
        null,
        "Could not reach Iris. Check the origin URL, and that this console's origin is listed in Iris' [ingest].cors_origin.",
      );
    }

    if (response.status === 401 && this.sessionKey) {
      this.onUnauthorized?.();
    }
    return response;
  }

  private async request<T>(
    method: string,
    path: string,
    opts: { query?: Query; body?: unknown; signal?: AbortSignal } = {},
  ): Promise<T> {
    const response = await this.raw(method, path, opts);

    let envelope: IrisEnvelope<T> | null = null;
    try {
      envelope = (await response.json()) as IrisEnvelope<T>;
    } catch {
      // Not JSON (e.g. a proxy error page): fall through to the status-based error.
    }

    if (response.ok && envelope?.status === "okay") {
      return envelope.response;
    }
    const reason =
      envelope?.status === "error"
        ? envelope.reason
        : `Unexpected response from Iris (HTTP ${response.status})`;
    throw new IrisError(response.status, reason);
  }

  // --- auth ---------------------------------------------------------------

  login(username: string, password: string) {
    return this.request<{ session_key: string }>("POST", "/auth/login", {
      body: { username, password },
    });
  }

  me() {
    return this.request<{ name: string }>("GET", "/auth/me");
  }

  // --- photos -------------------------------------------------------------

  listPhotos(
    params: { cursor?: string | null; size?: number; tags?: TagIdent[] },
    signal?: AbortSignal,
  ) {
    return this.request<PhotosPage>("GET", "/photos", {
      query: {
        cursor: params.cursor,
        size: params.size,
        tags: params.tags?.length ? params.tags : undefined,
        order: "shot-time",
      },
      signal,
    });
  }

  async getPhoto(photoId: string, signal?: AbortSignal) {
    const { photo } = await this.request<{ photo: Photo }>(
      "GET",
      `/photos/${encodeURIComponent(photoId)}`,
      { signal },
    );
    return photo;
  }

  /** Replaces the photo's metadata. Returns the metadata as saved by Iris. */
  async updatePhotoMeta(photo: Photo) {
    const result = await this.request<{ photo: Photo }>("PUT", "/photos/meta", {
      body: photo,
    });
    return result.photo;
  }

  /**
   * Asks Iris to generate the photo's missing images (the `[image.sizes]` it has no entry for).
   * Iris only queues the jobs and answers right away; poll `getPhoto` to see the result.
   * Images that are listed in the metadata are skipped even if their file is gone.
   */
  async reprocessPhoto(photoId: string) {
    const response = await this.raw("PUT", `/photos/${encodeURIComponent(photoId)}/images`);
    // 201 = queued; Iris' docs also mention 204 (nothing to do), which has no body.
    if (response.ok) return;
    let reason = `Failed to request reprocessing (HTTP ${response.status})`;
    try {
      const envelope = (await response.json()) as IrisEnvelope<unknown>;
      if (envelope.status === "error") reason = envelope.reason;
    } catch {
      // Not JSON: keep the status-based message.
    }
    throw new IrisError(response.status, reason);
  }

  /** Fetches an image binary with the session attached (an <img src> can't send the bearer token). */
  async getImageBlob(photoId: string, imageId: string, signal?: AbortSignal) {
    const response = await this.raw(
      "GET",
      `/photos/${encodeURIComponent(photoId)}/images/${encodeURIComponent(imageId)}`,
      { signal },
    );
    if (!response.ok) {
      throw new IrisError(response.status, `Failed to load the image (HTTP ${response.status})`);
    }
    return response.blob();
  }

  /**
   * Fetches a related file (original image, RAW, ...) as-is. `fileName` is a key of `photo.files`.
   * Administrator only: 403 for other users. Files can be tens of MB.
   */
  async getRelatedFileBlob(photoId: string, fileName: string, signal?: AbortSignal) {
    const response = await this.raw(
      "GET",
      `/photos/${encodeURIComponent(photoId)}/files/${encodeURIComponent(fileName)}`,
      { signal },
    );
    if (response.ok) return response.blob();
    let reason = `Failed to download the file (HTTP ${response.status})`;
    try {
      const envelope = (await response.json()) as IrisEnvelope<unknown>;
      if (envelope.status === "error") reason = envelope.reason;
    } catch {
      // Not JSON (e.g. an Iris without this endpoint answers 404 with an empty body).
    }
    throw new IrisError(response.status, reason);
  }

  // --- tags ---------------------------------------------------------------

  getTags() {
    return this.request<TagRegistry>("GET", "/tags");
  }

  // --- whitelist ----------------------------------------------------------

  getWhitelist() {
    return this.request<WhitelistConfig>("GET", "/whitelists");
  }

  allowWhitelist(entity: string, photoIds: string[]) {
    return this.request<null>("PUT", "/whitelists", {
      body: { entity, photo: photoIds },
    });
  }

  revokeWhitelist(entity: string, photoIds: string[]) {
    return this.request<null>("POST", "/whitelists/revoke", {
      body: { entity, photo: photoIds },
    });
  }
}

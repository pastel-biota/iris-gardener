// Hand-written subset of Iris' OpenAPI schema (see `GET {origin}/openapi.json`).
// Only the fields the console actually reads are typed precisely; the photo
// scheme is otherwise round-tripped untouched when updating the metadata.

export type IrisEnvelope<T> =
  | { status: "okay"; response: T }
  | { status: "error"; reason: string };

/** `group/name`, e.g. `rating/5` */
export type TagIdent = string;

export interface ImageMeta {
  ext: string;
  mime: string;
  width: number;
  height: number;
}

export interface PhotoProperties {
  machine?: string | null;
  lens?: string | null;
  gps_lat_lng?: number[] | null;
  f_number?: number | null;
  shutter_speed?: number | null;
  shutter_speed_controlled?: boolean | null;
  iso?: number | null;
  focal?: number | null;
}

export interface Photo {
  id: string;
  federator?: string | null;
  original_sha256: string;
  images: Record<string, ImageMeta>;
  tags: TagIdent[];
  /** `null` when the original image doesn't tell when it was shot */
  shot_datetime?: string | null;
  representative_color: string;
  properties: PhotoProperties;
  file_name_hint?: string | null;
  /** file name → related file (original image, RAW, ...); download with `getRelatedFileBlob` */
  files: Record<string, PhotoRelatedFile>;
}

export type PhotoRelatedFileRole = "Original" | "RAW";

export interface PhotoRelatedFile {
  file_name: string;
  role: PhotoRelatedFileRole[];
}

export interface PhotosPage {
  total_count: number;
  next_cursor: string | null;
  photos: Photo[];
}

export interface TagDescription {
  ident: TagIdent;
  segments: [string, string];
  group_display: string | null;
  display: string;
  annotations: Record<string, unknown>;
}

export interface TagGroupDescription {
  name: string;
  display: string;
  annotations: Record<string, unknown>;
}

export interface TagRegistry {
  tags: TagDescription[];
  tag_groups: TagGroupDescription[];
}

export interface WhitelistConfig {
  /** entity name → whitelisted photo IDs */
  entities: Record<string, string[]>;
}

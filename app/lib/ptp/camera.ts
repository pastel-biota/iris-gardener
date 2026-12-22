// The connected camera, shared by the whole console: it stays connected (and keeps feeding the
// upload queue) while its panel is closed.

import { useSyncExternalStore } from "react";

import { errorMessage } from "../pool";
import {
  canListObjects,
  FORMAT_JPEG,
  isStillImageDevice,
  ObjectProp,
  type ProgressListener,
  PtpConnection,
  PtpResponseError,
} from "./ptp";

export interface CameraFile {
  handle: number;
  fileName: string;
  size: number;
  /** `YYYYMMDDThhmmss`, in the camera's clock. Can be minutes off from the EXIF on the X-T4. */
  createdAt: string;
  /**
   * Identifies the file across connections. It isn't known whether cameras reuse the persistent
   * UID after a format, so the other attributes are a part of the key too.
   */
  key: string;
}

/** A JPEG photo, and the RAW file of the same shot if there is one. */
export interface CameraPhoto extends CameraFile {
  raw?: CameraFile;
}

export interface CameraListing {
  photos: CameraPhoto[];
  /** RAW files without a JPEG. Iris can only attach a RAW file to a photo. */
  rawOnlyCount: number;
}

export type CameraState =
  | { status: "disconnected"; error?: string }
  | { status: "connecting" }
  | { status: "connected"; model: string; listing: boolean } & CameraListing;

class PhotoGoneError extends Error {
  constructor(fileName: string) {
    super(`${fileName} is not on the connected camera`);
    this.name = "PhotoGoneError";
  }
}

interface Task {
  run: (connection: PtpConnection) => Promise<void>;
  abandon: (error: Error) => void;
  signal?: AbortSignal;
}

export class Camera {
  private state: CameraState = { status: "disconnected" };
  private readonly listeners = new Set<() => void>();
  private connection: PtpConnection | null = null;
  private device: USBDevice | null = null;
  private watching = false;
  private running = false;
  /** Newest first: the thumbnails that just scrolled into view matter the most. */
  private readonly thumbnailTasks: Task[] = [];
  private readonly tasks: Task[] = [];
  private readonly thumbnails = new Map<number, string>();

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  readonly getState = () => this.state;

  private setState(state: CameraState) {
    this.state = state;
    for (const listener of this.listeners) listener();
  }

  /**
   * Must be called from a user gesture: the browser asks the user to pick a device, unless exactly
   * one that was picked before is connected (`choose` asks even then).
   */
  async connect({ choose = false } = {}) {
    if (!navigator.usb || this.state.status !== "disconnected") return;
    this.watchDisconnection(navigator.usb);

    let device: USBDevice;
    try {
      const permitted = (await navigator.usb.getDevices()).filter(isStillImageDevice);
      device =
        permitted.length === 1 && !choose
          ? permitted[0]!
          : await navigator.usb.requestDevice({ filters: [{ classCode: 6 }] });
    } catch (error) {
      // NotFoundError: the user closed the device picker.
      if (error instanceof DOMException && error.name === "NotFoundError") return;
      this.setState({ status: "disconnected", error: errorMessage(error) });
      return;
    }

    this.setState({ status: "connecting" });
    this.device = device;
    try {
      this.connection = await PtpConnection.open(device);
      const info = await this.enqueue(async (ptp) => {
        const info = await ptp.getDeviceInfo();
        await ptp.openSession();
        return info;
      });
      if (!canListObjects(info)) {
        throw new Error(`${info.model} doesn't support listing its photos (GetObjectPropList).`);
      }
      this.setState({ status: "connected", model: info.model, photos: [], rawOnlyCount: 0, listing: false });
      await this.refresh();
    } catch (error) {
      await this.drop(connectionErrorMessage(error));
    }
  }

  /** Lists the photos again, e.g. after taking more. */
  async refresh() {
    if (this.state.status !== "connected" || this.state.listing) return;
    this.setState({ ...this.state, listing: true });
    try {
      const found = await this.enqueue(listPhotos);
      if (this.state.status === "connected") {
        this.setState({ ...this.state, ...found, listing: false });
      }
    } catch (error) {
      await this.drop(connectionErrorMessage(error));
    }
  }

  async disconnect() {
    if (this.connection) {
      await this.enqueue((ptp) => ptp.closeSession()).catch(() => {});
    }
    await this.drop();
  }

  /** The photo's embedded thumbnail as an object URL, valid until disconnected. */
  async getThumbnail(handle: number, signal: AbortSignal): Promise<string> {
    const cached = this.thumbnails.get(handle);
    if (cached) return cached;
    const bytes = await this.enqueue((ptp) => ptp.getThumbnail(handle), {
      thumbnail: true,
      signal,
    });
    const url = URL.createObjectURL(new Blob([bytes], { type: "image/jpeg" }));
    this.thumbnails.set(handle, url);
    return url;
  }

  async readFile(
    file: CameraFile,
    onProgress: ProgressListener,
    signal: AbortSignal,
  ): Promise<Blob> {
    const bytes = await this.enqueue(
      (ptp) => {
        // Handles are only valid within a connection, and the camera may have been reconnected.
        const photos = this.state.status === "connected" ? this.state.photos : [];
        const current = photos
          .flatMap((photo) => (photo.raw ? [photo, photo.raw] : [photo]))
          .find(({ key }) => key === file.key);
        if (!current) throw new PhotoGoneError(file.fileName);
        return ptp.getObject(current.handle, onProgress);
      },
      { signal },
    );
    return new Blob([bytes]);
  }

  /** PTP handles one transaction at a time, so everything that talks to the camera waits here. */
  private enqueue<T>(
    run: (connection: PtpConnection) => Promise<T>,
    options: { thumbnail?: boolean; signal?: AbortSignal } = {},
  ): Promise<T> {
    if (!this.connection) return Promise.reject(new Error("The camera is not connected"));
    return new Promise<T>((resolve, reject) => {
      const task: Task = {
        run: async (connection) => resolve(await run(connection)),
        abandon: reject,
        signal: options.signal,
      };
      if (options.thumbnail) this.thumbnailTasks.unshift(task);
      else this.tasks.push(task);
      void this.work();
    });
  }

  private async work() {
    if (this.running) return;
    this.running = true;
    try {
      while (this.connection) {
        const task = this.thumbnailTasks.shift() ?? this.tasks.shift();
        if (!task) return;
        // A transaction can't be interrupted, so aborting only matters before it begins.
        if (task.signal?.aborted) {
          task.abandon(new DOMException("Canceled", "AbortError"));
          continue;
        }
        try {
          await task.run(this.connection);
        } catch (error) {
          task.abandon(error instanceof Error ? error : new Error(String(error)));
          // Anything but a proper refusal leaves the pipe in an unknown state.
          const usable = error instanceof PtpResponseError || error instanceof PhotoGoneError;
          if (!usable) await this.drop(connectionErrorMessage(error));
        }
      }
    } finally {
      this.running = false;
    }
  }

  private async drop(error?: string) {
    const connection = this.connection;
    this.connection = null;
    this.device = null;
    for (const task of [...this.thumbnailTasks.splice(0), ...this.tasks.splice(0)]) {
      task.abandon(new Error("The camera was disconnected"));
    }
    for (const url of this.thumbnails.values()) URL.revokeObjectURL(url);
    this.thumbnails.clear();
    // Keep the first reason: failing tasks end up here as well.
    if (this.state.status !== "disconnected") this.setState({ status: "disconnected", error });
    await connection?.close();
  }

  private watchDisconnection(usb: USB) {
    if (this.watching) return;
    this.watching = true;
    usb.addEventListener("disconnect", (event) => {
      if (event.device === this.device) void this.drop("The camera was disconnected.");
    });
  }
}

const RAW_EXTENSIONS = ["raf", "cr3", "cr2", "crw", "dng"]; // the ones that Iris knows

function splitName(fileName: string) {
  const dot = fileName.lastIndexOf(".");
  return dot < 0
    ? { stem: fileName, extension: "" }
    : { stem: fileName.slice(0, dot), extension: fileName.slice(dot + 1).toLowerCase() };
}

async function listPhotos(ptp: PtpConnection): Promise<CameraListing> {
  const formats = await ptp.getPropertyOfAllObjects(ObjectProp.Format);
  const fileNames = await ptp.getPropertyOfAllObjects(ObjectProp.FileName);
  const sizes = await ptp.getPropertyOfAllObjects(ObjectProp.Size);
  const dates = await ptp.getPropertyOfAllObjects(ObjectProp.DateCreated);
  const uids = await ptp.getPropertyOfAllObjects(ObjectProp.PersistentUid);
  const parents = await ptp.getPropertyOfAllObjects(ObjectProp.ParentObject);

  const photos: CameraPhoto[] = [];
  const raws = new Map<string, CameraFile[]>(); // by name without the extension
  for (const [handle, format] of formats) {
    const fileName = String(fileNames.get(handle) ?? `${handle}.jpg`);
    const { stem, extension } = splitName(fileName);
    const isRaw = RAW_EXTENSIONS.includes(extension);
    if (format !== FORMAT_JPEG && !isRaw) continue;

    const size = Number(sizes.get(handle) ?? 0);
    const createdAt = String(dates.get(handle) ?? "");
    const key = [uids.get(handle) ?? "", fileName, size, createdAt].join(":");
    const file = { handle, fileName, size, createdAt, key };
    if (isRaw) raws.set(stem, [...(raws.get(stem) ?? []), file]);
    else photos.push(file);
  }

  const paired = new Set<CameraFile>();
  for (const photo of photos) {
    // The name alone isn't enough, as the numbering wraps around. The folder differs if the camera
    // records RAW and JPEG to separate cards; the time is the same then.
    const candidates = raws.get(splitName(photo.fileName).stem) ?? [];
    photo.raw =
      candidates.find((raw) => parents.get(raw.handle) === parents.get(photo.handle)) ??
      candidates.find((raw) => raw.createdAt !== "" && raw.createdAt === photo.createdAt);
    if (photo.raw) paired.add(photo.raw);
  }

  photos.sort(
    (a, b) => b.createdAt.localeCompare(a.createdAt) || b.fileName.localeCompare(a.fileName),
  );
  return { photos, rawOnlyCount: [...raws.values()].flat().length - paired.size };
}

function connectionErrorMessage(error: unknown) {
  // SecurityError: the OS denied it. NetworkError: opening / claiming / transferring failed.
  if (
    error instanceof DOMException &&
    (error.name === "SecurityError" || error.name === "NetworkError")
  ) {
    return `Couldn't talk to the camera (${error.message}). Close other apps that may be using it (e.g. Photos, Image Capture), then reconnect the cable.`;
  }
  return errorMessage(error);
}

export const camera = new Camera();

const serverState: CameraState = { status: "disconnected" };

export function useCamera(): CameraState {
  return useSyncExternalStore(camera.subscribe, camera.getState, () => serverState);
}

/** Why the browser can't connect to a camera, or `null` if it can. */
export function cameraUnavailableReason(): string | null {
  if (typeof navigator === "undefined" || navigator.usb) return null;
  return window.isSecureContext
    ? "This browser doesn't support WebUSB. Use Chrome or Edge."
    : "Connecting to a camera needs HTTPS (or localhost).";
}

// --- already imported photos ----------------------------------------------
//
// Only a hint for selecting the new photos: Iris itself rejects a photo it already has.

const importedStorageKey = (origin: string) => `iris-gardener:imported:${origin}`;

export function getImportedKeys(origin: string): Set<string> {
  try {
    const raw = window.localStorage.getItem(importedStorageKey(origin));
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
}

export function rememberImported(origin: string, file: CameraFile) {
  const keys = getImportedKeys(origin);
  keys.add(file.key);
  try {
    window.localStorage.setItem(importedStorageKey(origin), JSON.stringify([...keys]));
  } catch {
    // Storage is full or blocked: the photo is just not marked as imported.
  }
}

// Minimal PTP (ISO 15740) over USB client on top of WebUSB: just enough to list and read the
// photos on a camera. The object list uses MTP's GetObjectPropList.
//
// Verified with a FUJIFILM X-T4 (firmware 2.12) on Chrome for macOS.

const ContainerType = { Command: 1, Data: 2, Response: 3 } as const;

const Op = {
  GetDeviceInfo: 0x1001,
  OpenSession: 0x1002,
  CloseSession: 0x1003,
  GetObject: 0x1009,
  GetThumb: 0x100a,
  GetObjectPropList: 0x9805,
} as const;

const RESPONSE_OK = 0x2001;
const RESPONSE_SESSION_ALREADY_OPEN = 0x201e;

const RESPONSE_NAMES: Record<number, string> = {
  0x2002: "GeneralError",
  0x2003: "SessionNotOpen",
  0x2005: "OperationNotSupported",
  0x2007: "IncompleteTransfer",
  0x2009: "InvalidObjectHandle",
  0x200f: "AccessDenied",
  0x2010: "NoThumbnailPresent",
  0x2013: "StoreNotAvailable",
  0x2019: "DeviceBusy",
};

/**
 * Object properties that the camera answers from its own index, in milliseconds for thousands of
 * objects.
 *
 * DO NOT request the width (0xdc87) or height (0xdc88) of every object, nor "all properties": the
 * camera opens each file for them, which took minutes and made the X-T4 unresponsive meanwhile.
 * A transaction can't be interrupted once sent, not even by reloading the page.
 */
export const ObjectProp = {
  Format: 0xdc02,
  Size: 0xdc04,
  FileName: 0xdc07,
  DateCreated: 0xdc08,
  ParentObject: 0xdc0b,
  PersistentUid: 0xdc41,
} as const;

export const FORMAT_JPEG = 0x3801;

const STILL_IMAGE_CLASS = 6;
const MASS_STORAGE_CLASS = 8;

const hex = (value: number) => `0x${value.toString(16).padStart(4, "0")}`;

/** The camera answered, but refused the operation. The connection is still usable. */
export class PtpResponseError extends Error {
  readonly code: number;

  constructor(operation: number, code: number) {
    super(`The camera refused ${hex(operation)}: ${RESPONSE_NAMES[code] ?? hex(code)}`);
    this.name = "PtpResponseError";
    this.code = code;
  }
}

class Reader {
  private readonly view: DataView;
  private offset = 0;

  constructor(bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  private advance(length: number) {
    const at = this.offset;
    this.offset += length;
    return at;
  }

  u8() {
    return this.view.getUint8(this.advance(1));
  }
  u16() {
    return this.view.getUint16(this.advance(2), true);
  }
  u32() {
    return this.view.getUint32(this.advance(4), true);
  }
  u64() {
    return this.view.getBigUint64(this.advance(8), true);
  }

  string() {
    const length = this.u8();
    let value = "";
    for (let i = 0; i < length; i++) {
      const code = this.u16();
      if (code !== 0) value += String.fromCharCode(code);
    }
    return value;
  }

  array16() {
    return Array.from({ length: this.u32() }, () => this.u16());
  }

  /** Reads a value of the PTP datatype. Only the unsigned ones and strings: see `ObjectProp`. */
  typed(type: number): string | number {
    switch (type) {
      case 0x0002:
        return this.u8();
      case 0x0004:
        return this.u16();
      case 0x0006:
        return this.u32();
      case 0x0008:
        return Number(this.u64());
      case 0x000a: {
        const low = this.u64();
        const high = this.u64();
        return ((high << 64n) | low).toString(16);
      }
      case 0xffff:
        return this.string();
      default:
        throw new Error(`Unknown PTP datatype ${hex(type)}`);
    }
  }
}

export interface DeviceInfo {
  operations: ReadonlySet<number>;
  manufacturer: string;
  model: string;
}

function parseDeviceInfo(bytes: Uint8Array): DeviceInfo {
  const reader = new Reader(bytes);
  reader.u16(); // standard version
  reader.u32(); // vendor extension ID
  reader.u16(); // vendor extension version
  reader.string(); // vendor extension description
  reader.u16(); // functional mode
  const operations = new Set(reader.array16());
  reader.array16(); // events
  reader.array16(); // device properties
  reader.array16(); // capture formats
  reader.array16(); // image formats
  return { operations, manufacturer: reader.string(), model: reader.string() };
}

export type ProgressListener = (received: number, total: number) => void;

const CHUNK = 1024 * 1024; // a multiple of any bulk max packet size

export function isStillImageDevice(device: USBDevice) {
  return device.configurations.some((configuration) =>
    configuration.interfaces.some((iface) =>
      iface.alternates.some((alternate) => alternate.interfaceClass === STILL_IMAGE_CLASS),
    ),
  );
}

/**
 * One PTP connection. PTP is a single pipe: the caller must not start a transaction before the
 * previous one has settled (see `Camera`, which queues them).
 */
export class PtpConnection {
  private transactionId = 0;
  private leftover = new Uint8Array(0);

  private constructor(
    private readonly device: USBDevice,
    private readonly interfaceNumber: number,
    private readonly endpointIn: number,
    private readonly endpointOut: number,
  ) {}

  /** Opens the USB device and claims its Still Image interface. */
  static async open(device: USBDevice): Promise<PtpConnection> {
    if (!device.opened) await device.open();
    if (!device.configuration) await device.selectConfiguration(1);

    const interfaces = device.configuration?.interfaces ?? [];
    for (const iface of interfaces) {
      const alternate = iface.alternates.find((a) => a.interfaceClass === STILL_IMAGE_CLASS);
      const bulk = (direction: "in" | "out") =>
        alternate?.endpoints.find((e) => e.type === "bulk" && e.direction === direction);
      const endpointIn = bulk("in");
      const endpointOut = bulk("out");
      if (!alternate || !endpointIn || !endpointOut) continue;

      try {
        await device.claimInterface(iface.interfaceNumber);
        if (alternate.alternateSetting !== 0) {
          await device.selectAlternateInterface(iface.interfaceNumber, alternate.alternateSetting);
        }
      } catch (error) {
        await device.close().catch(() => {});
        throw error;
      }
      return new PtpConnection(
        device,
        iface.interfaceNumber,
        endpointIn.endpointNumber,
        endpointOut.endpointNumber,
      );
    }

    await device.close();
    const isCardReader = interfaces.some((iface) =>
      iface.alternates.some((a) => a.interfaceClass === MASS_STORAGE_CLASS),
    );
    throw new Error(
      isCardReader
        ? "The camera is in the card reader mode. Change its USB (PC connection) mode, or choose the files on its card instead."
        : "This device can't transfer photos over PTP.",
    );
  }

  async close() {
    // The device may be gone already; there is nothing left to do then.
    await this.device.releaseInterface(this.interfaceNumber).catch(() => {});
    await this.device.close().catch(() => {});
  }

  /** command → (data) → response. Returns the data. */
  private async transaction(
    operation: number,
    params: number[] = [],
    onProgress?: ProgressListener,
  ): Promise<Uint8Array<ArrayBuffer>> {
    const length = 12 + 4 * params.length;
    const command = new DataView(new ArrayBuffer(length));
    command.setUint32(0, length, true);
    command.setUint16(4, ContainerType.Command, true);
    command.setUint16(6, operation, true);
    command.setUint32(8, ++this.transactionId, true);
    params.forEach((param, i) => command.setUint32(12 + 4 * i, param, true));

    const sent = await this.device.transferOut(this.endpointOut, command);
    if (sent.status !== "ok") throw new Error(`Failed to send to the camera (${sent.status})`);

    let data = new Uint8Array(0);
    let container = await this.readContainer(onProgress);
    if (container.type === ContainerType.Data) {
      data = container.payload;
      container = await this.readContainer();
    }
    if (container.type !== ContainerType.Response) {
      throw new Error(`Unexpected answer from the camera (container type ${container.type})`);
    }
    if (container.code !== RESPONSE_OK) throw new PtpResponseError(operation, container.code);
    return data;
  }

  private async readSome(length: number): Promise<Uint8Array<ArrayBuffer>> {
    if (this.leftover.byteLength > 0) {
      const bytes = this.leftover;
      this.leftover = new Uint8Array(0);
      return bytes;
    }
    for (;;) {
      const { data, status } = await this.device.transferIn(this.endpointIn, length);
      if (status === "stall") {
        await this.device.clearHalt("in", this.endpointIn);
        throw new Error("The camera stopped the transfer");
      }
      // Transfers that are a multiple of the packet size are followed by an empty packet.
      if (data && data.byteLength > 0) {
        return new Uint8Array(data.buffer as ArrayBuffer, data.byteOffset, data.byteLength);
      }
    }
  }

  private async readContainer(onProgress?: ProgressListener) {
    const first = await this.readSome(CHUNK);
    if (first.byteLength < 12) throw new Error("Unexpected answer from the camera (too short)");
    const header = new DataView(first.buffer, first.byteOffset, 12);
    const total = header.getUint32(0, true);
    const type = header.getUint16(4, true);
    const code = header.getUint16(6, true);

    const bytes = new Uint8Array(total);
    let received = 0;
    const take = (chunk: Uint8Array<ArrayBuffer>) => {
      const length = Math.min(chunk.byteLength, total - received);
      bytes.set(chunk.subarray(0, length), received);
      // One transfer may already contain the beginning of the next container.
      if (chunk.byteLength > length) this.leftover = chunk.slice(length);
      received += length;
      onProgress?.(received, total);
    };

    take(first);
    while (received < total) {
      take(await this.readSome(Math.min(CHUNK, Math.ceil((total - received) / 512) * 512)));
    }
    return { type, code, payload: bytes.subarray(12) };
  }

  async getDeviceInfo() {
    return parseDeviceInfo(await this.transaction(Op.GetDeviceInfo));
  }

  async openSession() {
    try {
      await this.transaction(Op.OpenSession, [1]);
    } catch (error) {
      // Left open by a page that was closed without disconnecting.
      if (error instanceof PtpResponseError && error.code === RESPONSE_SESSION_ALREADY_OPEN) return;
      throw error;
    }
  }

  async closeSession() {
    await this.transaction(Op.CloseSession);
  }

  /** The property of every object on the camera, by object handle. */
  async getPropertyOfAllObjects(property: number): Promise<Map<number, string | number>> {
    const everyObject = 0xffffffff;
    const reader = new Reader(
      await this.transaction(Op.GetObjectPropList, [everyObject, 0, property, 0, 0]),
    );
    const values = new Map<number, string | number>();
    const count = reader.u32();
    for (let i = 0; i < count; i++) {
      const handle = reader.u32();
      reader.u16(); // property code
      values.set(handle, reader.typed(reader.u16()));
    }
    return values;
  }

  getThumbnail(handle: number) {
    return this.transaction(Op.GetThumb, [handle]);
  }

  getObject(handle: number, onProgress?: ProgressListener) {
    return this.transaction(Op.GetObject, [handle], onProgress);
  }
}

export function canListObjects(info: DeviceInfo) {
  return info.operations.has(Op.GetObjectPropList);
}

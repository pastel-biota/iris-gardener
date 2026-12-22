// The subset of WebUSB (Chromium only) that the PTP client uses.
// https://wicg.github.io/webusb/

interface USBEndpoint {
  readonly endpointNumber: number;
  readonly direction: "in" | "out";
  readonly type: "bulk" | "interrupt" | "isochronous";
}

interface USBAlternateInterface {
  readonly alternateSetting: number;
  readonly interfaceClass: number;
  readonly endpoints: readonly USBEndpoint[];
}

interface USBInterface {
  readonly interfaceNumber: number;
  readonly alternates: readonly USBAlternateInterface[];
}

interface USBConfiguration {
  readonly interfaces: readonly USBInterface[];
}

interface USBDevice {
  readonly opened: boolean;
  readonly productName?: string;
  readonly configuration: USBConfiguration | null;
  readonly configurations: readonly USBConfiguration[];
  open(): Promise<void>;
  close(): Promise<void>;
  selectConfiguration(configurationValue: number): Promise<void>;
  claimInterface(interfaceNumber: number): Promise<void>;
  releaseInterface(interfaceNumber: number): Promise<void>;
  selectAlternateInterface(interfaceNumber: number, alternateSetting: number): Promise<void>;
  transferIn(
    endpointNumber: number,
    length: number,
  ): Promise<{ readonly data?: DataView; readonly status?: "ok" | "stall" | "babble" }>;
  transferOut(
    endpointNumber: number,
    data: BufferSource,
  ): Promise<{ readonly status?: "ok" | "stall" | "babble" }>;
  clearHalt(direction: "in" | "out", endpointNumber: number): Promise<void>;
}

interface USBConnectionEvent extends Event {
  readonly device: USBDevice;
}

interface USB extends EventTarget {
  getDevices(): Promise<USBDevice[]>;
  requestDevice(options: { filters: { classCode?: number; vendorId?: number }[] }): Promise<USBDevice>;
  addEventListener(
    type: "connect" | "disconnect",
    listener: (event: USBConnectionEvent) => void,
  ): void;
}

interface Navigator {
  /** Missing in non-Chromium browsers, and outside secure contexts. */
  readonly usb?: USB;
}

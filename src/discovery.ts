import { createSocket } from "node:dgram";
import { hasSerial, type JsonObject } from "./protocol.js";

// https://terneo-api.readthedocs.io/broadcast.html
const broadcastPort = 23_500;
// Any computer on the LAN can send packets. These limits control the memory that discovery uses.
const maxPacketBytes = 1024;
const maxDevices = 1000;

export interface DiscoveryOptions {
  /** The time to receive broadcast packets, in milliseconds. The default is 30000. */
  durationMs?: number;
  signal?: AbortSignal;
}

export interface DiscoveredDevice {
  readonly serialNumber: string;
  /** The HTTP origin of the device. Use this value for `baseUrl` in `TerneoClient`. */
  readonly baseUrl: string;
  readonly hardwareType?: string;
  readonly cloudEnabled?: boolean;
  /** The status code from the device. For example, `cloudCon` shows a connection to the cloud. */
  readonly connectionStatus?: string;
  readonly wifiSignalDbm?: number;
  /** The text on the device display. */
  readonly displayReading?: string;
  /** The last broadcast packet from the device. */
  readonly raw: Readonly<JsonObject>;
}

function parsePacket(packet: Buffer, address: string): DiscoveredDevice | undefined {
  if (packet.length > maxPacketBytes) return undefined;
  let raw: unknown;
  try {
    raw = JSON.parse(packet.toString());
  } catch {
    // Other applications can send different data to this port.
    return undefined;
  }
  if (!hasSerial(raw)) return undefined;
  const { sn, hw, cloud, connection, wifi, display } = raw;
  return {
    serialNumber: sn,
    baseUrl: `http://${address}`,
    ...(typeof hw === "string" && { hardwareType: hw }),
    ...((cloud === "true" || cloud === "false") && { cloudEnabled: cloud === "true" }),
    ...(typeof connection === "string" && { connectionStatus: connection }),
    ...(typeof wifi === "string" && /^-?\d{1,3}$/.test(wifi) && { wifiSignalDbm: Number(wifi) }),
    ...(typeof display === "string" && { displayReading: display }),
    raw,
  };
}

/** Receive broadcast packets for the specified time. Give one result for each serial number. */
export async function discoverDevices({ durationMs = 30_000, signal }: DiscoveryOptions = {}): Promise<DiscoveredDevice[]> {
  if (!Number.isInteger(durationMs) || durationMs < 1 || durationMs > 2_147_483_647) {
    throw new RangeError("Set durationMs to an integer from 1 to 2147483647.");
  }
  signal?.throwIfAborted();

  const devices = new Map<string, DiscoveredDevice>();
  const { promise: finished, resolve, reject } = Promise.withResolvers<void>();
  function onAbort(this: AbortSignal): void {
    reject(this.reason);
  }
  // Other applications on this computer can also receive packets on this port.
  const socket = createSocket({ type: "udp4", reuseAddr: true });
  socket.on("error", reject);
  socket.on("message", (packet, { address }) => {
    const device = parsePacket(packet, address);
    if (device && (devices.size < maxDevices || devices.has(device.serialNumber))) {
      devices.set(device.serialNumber, device);
    }
  });
  const timer = setTimeout(resolve, durationMs);
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    socket.bind(broadcastPort);
    await finished;
    return [...devices.values()];
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
    socket.close();
  }
}

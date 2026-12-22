import { TerneoProtocolError } from "./errors.js";

export type JsonObject = Record<string, unknown>;

export function isRecord(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function hasSerial(value: unknown): value is JsonObject & { sn: string } {
  return isRecord(value) && typeof value.sn === "string" && value.sn.trim() !== "";
}

export interface DeviceTime {
  readonly serialNumber: string;
  /** The device clock gives the number of seconds since January 1, 2000. */
  readonly secondsSince2000: number;
  readonly raw: Readonly<JsonObject>;
}

export function parseTime(raw: unknown): DeviceTime {
  if (!hasSerial(raw)) throw new TerneoProtocolError("The device time response must contain a serial number (sn).");
  const seconds = typeof raw.time === "string" && /^\d+$/.test(raw.time) ? Number(raw.time) : raw.time;
  if (typeof seconds !== "number" || !Number.isSafeInteger(seconds) || seconds < 0) {
    throw new TerneoProtocolError("The device time must be an integer of zero or more seconds since January 1, 2000.");
  }
  return { serialNumber: raw.sn, secondsSince2000: seconds, raw };
}

// After an acknowledgment, read the settings to make sure that the device has the specified values.
const acknowledgmentValues = new Set<unknown>([true, 1, "1", "true", "ok", "success"]);

export function isAcknowledgment(raw: unknown): boolean {
  return raw === undefined || (isRecord(raw) && acknowledgmentValues.has(raw.success));
}

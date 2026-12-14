import { hasSerial } from "./protocol.js";
import { TerneoProtocolError } from "./errors.js";

const celsius = (units: number) => units / 16;
const integer = (value: number) => value;

function bit(value: number): boolean | undefined {
  if (value === 0) return false;
  if (value === 1) return true;
  return undefined;
}

function choice<const T extends string>(choices: Readonly<Record<number, T>>) {
  return (value: number) => choices[value];
}

const fields = {
  internalTemperatureCelsius: ["t.0", celsius],
  floorTemperatureCelsius: ["t.1", celsius],
  airTemperatureCelsius: ["t.2", celsius],
  setpointTemperatureCelsius: ["t.5", celsius],
  microcontrollerTemperatureCelsius: ["t.7", celsius],

  controlType: ["m.0", choice({ 0: "floor", 1: "air", 2: "extended" })],
  mode: ["m.1", choice({ 0: "schedule", 3: "manual", 4: "away", 5: "temporary" })],
  currentSchedulePeriodIndex: ["m.2", integer],
  lockMode: ["m.3", choice({ 0: "none", 1: "cloud", 2: "lan", 3: "both" })],
  heatingMode: ["m.5", choice({ 0: "heating", 1: "cooling" })],

  wifiSignalDbm: ["o.0", integer],
  // Different hardware can use the same code for different causes.
  lastRebootReasonCode: ["o.1", integer],

  loadOn: ["f.0", bit],
  floorLimitActive: ["f.2", bit],
  floorSensorMissing: ["f.3", bit],
  floorSensorShorted: ["f.4", bit],
  airSensorMissing: ["f.5", bit],
  airSensorShorted: ["f.6", bit],
  preheatActive: ["f.7", bit],
  openWindowActive: ["f.8", bit],
  internalOverheating: ["f.9", bit],
  clockFault: ["f.11", bit],
  overheatControlUnavailable: ["f.12", bit],
  proportionalModeActive: ["f.13", bit],
  digitalFloorSensorInUse: ["f.14", bit],
  powerOff: ["f.16", bit],
  zeroCrossingSensorFault: ["f.21", bit],
} as const;

type TelemetryFields = {
  readonly [K in keyof typeof fields]?: Exclude<ReturnType<(typeof fields)[K][1]>, undefined>;
};

export interface Telemetry extends TelemetryFields {
  readonly serialNumber: string;
  /** The device response includes the fields for this model and firmware. */
  readonly raw: Readonly<Record<string, unknown>>;
}

export function parseTelemetry(raw: unknown): Telemetry {
  if (!hasSerial(raw)) {
    throw new TerneoProtocolError("The telemetry response must contain a device serial number (sn).");
  }
  const keys = Object.keys(raw);
  const hasReadings = Object.hasOwn(raw, "time")
    ? keys.some(key => /^[^.]+\.\d+$/.test(key))
    : keys.some(key => key !== "sn" && key !== "success");
  if (!hasReadings || Object.hasOwn(raw, "par") || Object.hasOwn(raw, "tt")) {
    throw new TerneoProtocolError("The response to the telemetry request must contain device readings.");
  }

  const readings: Record<string, string | number | boolean> = {};
  for (const [name, [key, decode]] of Object.entries(fields)) {
    if (!Object.hasOwn(raw, key)) continue;
    const value = raw[key];
    const units = typeof value === "string" && /^-?\d+$/.test(value) ? Number(value) : value;
    if (typeof units !== "number" || !Number.isSafeInteger(units)) {
      throw new TerneoProtocolError(`The telemetry field ${key} must contain an integer.`);
    }
    const reading = decode(units);
    if (reading !== undefined) readings[name] = reading;
  }
  return { serialNumber: raw.sn, ...readings, raw };
}

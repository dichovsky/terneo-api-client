import { hasSerial, isRecord } from "./protocol.js";
import { TerneoProtocolError } from "./errors.js";

const int8 = 1;
const uint8 = 2;
const uint16 = 4;
const uint32 = 6;
const bool = 7;

const wireRanges = {
  [int8]: [-128, 127],
  [uint8]: [0, 255],
  [uint16]: [0, 65_535],
  [uint32]: [0, 4_294_967_295],
  [bool]: [0, 1],
} as const;

type WireType = keyof typeof wireRanges;
interface Definition {
  id: number;
  type: WireType;
  alternateReadType?: WireType;
  unit?: "tenths" | "power";
  choices?: readonly (string | number)[];
  max?: number;
  readOnly?: true;
}

// https://terneo-api.readthedocs.io/parameters.html
// Some models use only some of these IDs. The array index of a choice is its protocol value.
const fields = {
  awayStartSecondsSince2000: { id: 0, type: uint32 },
  awayEndSecondsSince2000: { id: 1, type: uint32 },
  mode: { id: 2, type: uint8, choices: ["schedule", "manual"] },
  controlType: { id: 3, type: uint8, choices: ["floor", "air", "extended"] },
  manualAirTemperatureCelsius: { id: 4, type: int8 },
  manualFloorTemperatureCelsius: { id: 5, type: int8 },
  awayAirTemperatureCelsius: { id: 6, type: int8 },
  awayFloorTemperatureCelsius: { id: 7, type: int8 },
  minExtendedFloorTemperatureCelsius: { id: 14, type: uint8 },
  maxExtendedFloorTemperatureCelsius: { id: 15, type: uint8 },
  connectedPowerWatts: { id: 17, type: uint16, unit: "power" },
  sensorResistanceKiloohms: { id: 18, type: uint8, choices: [4.7, 6.8, 10, 12, 15, 33, 47] },
  hysteresisCelsius: { id: 19, type: uint8, unit: "tenths" },
  airCorrectionCelsius: { id: 20, type: int8, unit: "tenths" },
  floorCorrectionCelsius: { id: 21, type: int8, unit: "tenths" },
  brightness: { id: 23, type: uint8, max: 9 },
  proportionalOnMinutes: { id: 25, type: uint8, max: 30 },
  upperFloorLimitCelsius: { id: 26, type: int8 },
  lowerFloorLimitCelsius: { id: 27, type: int8 },
  // The maintainer identifies parameter 28 as read-only. See https://github.com/my-terneo/terneo-api/issues/2.
  maxSchedulePeriods: { id: 28, type: uint8, readOnly: true },
  // Some devices send a signed byte for these temperatures.
  temporaryTemperatureCelsius: { id: 29, type: uint8, alternateReadType: int8 },
  setpointTemperatureCelsius: { id: 31, type: uint8, alternateReadType: int8 },
  upperAirLimitCelsius: { id: 33, type: int8 },
  lowerAirLimitCelsius: { id: 34, type: int8 },
  nightBrightnessStartMinutes: { id: 52, type: uint16, max: 1439 },
  nightBrightnessEndMinutes: { id: 53, type: uint16, max: 1439 },
  automaticButtonLockDisabled: { id: 109, type: bool, readOnly: true },
  localControlBlocked: { id: 114, type: bool },
  cloudControlBlocked: { id: 115, type: bool },
  relayInverted: { id: 117, type: bool },
  coolingEnabled: { id: 118, type: bool },
  nightBrightnessEnabled: { id: 120, type: bool },
  preheatEnabled: { id: 121, type: bool },
  openWindowControlEnabled: { id: 122, type: bool },
  childLockEnabled: { id: 124, type: bool },
  powerOff: { id: 125, type: bool },
} as const satisfies Record<string, Definition>;

type Field = keyof typeof fields;
type Value<D extends Definition> = D extends { choices: readonly (infer Choice)[] } ? Choice
  : D["type"] extends typeof bool ? boolean : number;

type FieldValues = { [K in Field]: Value<(typeof fields)[K]> };
type WritableField = { [K in Field]: (typeof fields)[K] extends { readOnly: true } ? never : K }[Field];

/** Supply the settings that you want to change. Use the same units that the client gives for those settings. */
export type ParameterChanges = Partial<Pick<FieldValues, WritableField>>;

type RawTuple = readonly [id: number, type: number, value: string];

interface RawParameters extends Readonly<Record<string, unknown>> {
  readonly sn: string;
  readonly par: readonly RawTuple[];
}

export interface Parameters extends Readonly<Partial<FieldValues>> {
  readonly serialNumber: string;
  /** The device response includes the tuples for unknown IDs. */
  readonly raw: RawParameters;
}

type ParameterTuple = [id: number, type: WireType, value: string];
const fieldsById = new Map<number, [string, Definition]>(
  Object.entries(fields).map(([name, definition]) => [definition.id, [name, definition]]),
);

function isRawTuple(input: unknown): input is RawTuple {
  if (!Array.isArray(input) || input.length !== 3) return false;
  const [id, type, value] = input;
  return Number.isSafeInteger(id) && id >= 0 &&
    Number.isSafeInteger(type) && type >= 0 && typeof value === "string";
}

function isRawParameters(raw: unknown): raw is RawParameters {
  return hasSerial(raw) &&
    Array.isArray(raw.par) && raw.par.every(isRawTuple);
}

function inRange(value: number, type: WireType, definition: Definition): boolean {
  const [min, max] = wireRanges[type];
  return Number.isSafeInteger(value) && value >= min && value <= (definition.max ?? max);
}

function watts(raw: number): number {
  return raw <= 150 ? raw * 10 : 1500 + raw * 20;
}

function decode(name: string, definition: Definition, type: number, value: string): string | number | boolean | undefined {
  const readType = type === definition.type ? definition.type : definition.alternateReadType;
  if (readType !== type) {
    throw new TerneoProtocolError(`Parameter ${name} has an incorrect type code (${type}).`);
  }
  const raw = Number(value);
  if (!/^-?\d+$/.test(value) || !inRange(raw, readType, definition)) {
    throw new TerneoProtocolError(`The value for parameter ${name} is incorrect.`);
  }
  // A new firmware version can add codes. The raw.par field keeps the code that the device sends.
  if (definition.choices) return definition.choices[raw];
  if (definition.type === bool) return raw === 1;
  if (definition.unit === "tenths") return raw / 10;
  if (definition.unit === "power") return watts(raw);
  return raw;
}

export function parseParameters(raw: unknown): Parameters {
  if (!isRawParameters(raw)) {
    throw new TerneoProtocolError("The response must contain a serial number (sn) and an array (par) of [id, type, string value] tuples.");
  }
  const values: Record<string, number | boolean | string> = {};
  const seen = new Set<number>();
  for (const [id, type, value] of raw.par) {
    const field = fieldsById.get(id);
    if (field) {
      const [name, definition] = field;
      if (seen.has(id)) throw new TerneoProtocolError(`The response contains two or more entries for parameter ${name}.`);
      seen.add(id);
      const decoded = decode(name, definition, type, value);
      if (decoded !== undefined) values[name] = decoded;
    }
  }
  return { ...values, serialNumber: raw.sn, raw };
}

function encode(name: string, definition: Definition, value: unknown): number {
  if (definition.choices) {
    const index = definition.choices.findIndex(choice => choice === value);
    if (index === -1) throw new RangeError(`Use one of these values for ${name} (${definition.choices.join(", ")}).`);
    return index;
  }
  if (definition.type === bool) {
    if (typeof value !== "boolean") throw new TypeError(`Use a Boolean value for ${name}.`);
    return Number(value);
  }
  if (typeof value !== "number") throw new TypeError(`Use a number for ${name}.`);
  let raw = value;
  if (definition.unit === "tenths") raw = value * 10;
  if (definition.unit === "power") {
    raw = value <= 1500 ? value / 10 : (value - 1500) / 20;
    if (watts(raw) !== value) throw new RangeError(`The device cannot use ${value} W for connected power.`);
  }
  if (!inRange(raw, definition.type, definition)) throw new RangeError(`Use the specified range and precision for ${name}.`);
  return raw;
}

export function encodeParameters(changes: ParameterChanges): ParameterTuple[] {
  if (!isRecord(changes) || Object.keys(changes).length === 0) throw new TypeError("Supply one or more parameters to change.");
  return Object.entries(changes).map(([name, value]) => {
    if (!Object.hasOwn(fields, name)) throw new TypeError(`The parameter name ${name} is unknown.`);
    const definition: Definition = fields[name as Field];
    if (definition.readOnly) throw new TypeError(`Parameter ${name} is read-only.`);
    return [definition.id, definition.type, String(encode(name, definition, value))];
  });
}

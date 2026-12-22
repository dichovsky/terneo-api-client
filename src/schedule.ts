import { hasSerial, isRecord } from "./protocol.js";
import type { Parameters } from "./parameters.js";
import { TerneoProtocolError } from "./errors.js";

const weekdays = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;
export type Weekday = (typeof weekdays)[number];

export interface SchedulePeriod {
  readonly minuteOfDay: number;
  readonly temperatureCelsius: number;
}

export interface Schedule {
  readonly serialNumber: string;
  readonly days: Readonly<Record<Weekday, readonly SchedulePeriod[]>>;
  readonly raw: Readonly<Record<string, unknown>>;
}

function isMinuteOfDay(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value < 1440;
}

function isWirePeriod(pair: unknown): pair is [number, number] {
  return Array.isArray(pair) && pair.length === 2 && isMinuteOfDay(pair[0]) && Number.isSafeInteger(pair[1]);
}

export function hasSingleScheduleDay(raw: unknown, requestedDay?: Weekday): boolean {
  if (!isRecord(raw) || !isRecord(raw.tt)) return false;
  const tt = raw.tt;
  const days = weekdays.filter((_, index) => Object.hasOwn(tt, index));
  const [day] = days;
  if (day === undefined || days.length !== 1 || (requestedDay !== undefined && day !== requestedDay)) return false;
  const periods = tt[weekdays.indexOf(day)];
  return Array.isArray(periods) && periods.length > 0 && periods.every(isWirePeriod);
}

function parseDay(periods: unknown, day: Weekday): SchedulePeriod[] {
  if (!Array.isArray(periods) || periods.length === 0) {
    throw new TerneoProtocolError(`The schedule must contain one or more periods for ${day}.`);
  }
  return periods.map((pair: unknown) => {
    if (!isWirePeriod(pair)) {
      throw new TerneoProtocolError(`The schedule contains an incorrect period for ${day}.`);
    }
    return { minuteOfDay: pair[0], temperatureCelsius: pair[1] / 10 };
  });
}

export function parseSchedule(raw: unknown): Schedule {
  if (!hasSerial(raw) || !isRecord(raw.tt)) {
    throw new TerneoProtocolError("The response must contain the device serial number (sn) and the weekly schedule (tt).");
  }
  const week = raw.tt;
  const days = {} as Record<Weekday, SchedulePeriod[]>;
  for (const [index, day] of weekdays.entries()) {
    days[day] = parseDay(week[index], day);
  }
  return { serialNumber: raw.sn, days, raw };
}

export function encodeScheduleDay(
  day: Weekday,
  periods: readonly SchedulePeriod[],
): { tt: Record<string, [number, number][]>; expected: SchedulePeriod[] } {
  const index = weekdays.indexOf(day);
  if (index === -1) throw new TypeError("Use a weekday name in lowercase letters for day.");
  if (!Array.isArray(periods) || periods.length === 0) {
    throw new RangeError("Supply one or more periods for the day.");
  }
  const wire: [number, number][] = [];
  const expected: SchedulePeriod[] = [];
  for (const period of periods) {
    const minuteOfDay = isRecord(period) ? period.minuteOfDay : undefined;
    if (!isMinuteOfDay(minuteOfDay)) {
      throw new RangeError("Set minuteOfDay to an integer from 0 to 1439.");
    }
    const celsius = period.temperatureCelsius;
    if (typeof celsius !== "number" || !Number.isSafeInteger(celsius * 10) || (celsius * 10) / 10 !== celsius) {
      throw new RangeError("Set temperatureCelsius in units of 0.1 °C. Ten times the value must be a safe integer.");
    }
    wire.push([minuteOfDay, celsius * 10]);
    expected.push({ minuteOfDay, temperatureCelsius: celsius });
  }
  return { tt: { [index]: wire }, expected };
}

/** Compare the schedule periods with the limits for the active control type. */
export function validateScheduleLimits(periods: readonly SchedulePeriod[], settings: Parameters): void {
  const max = settings.maxSchedulePeriods;
  if (max !== undefined && periods.length > max) {
    throw new RangeError(`The device accepts a maximum of ${max} periods for each day.`);
  }
  let lower: number | undefined;
  let upper: number | undefined;
  if (settings.controlType === "floor") {
    lower = settings.lowerFloorLimitCelsius;
    upper = settings.upperFloorLimitCelsius;
  } else if (settings.controlType === "air") {
    lower = settings.lowerAirLimitCelsius ?? 5;
    upper = settings.upperAirLimitCelsius ?? 35;
  }
  for (const { temperatureCelsius } of periods) {
    if (lower !== undefined && temperatureCelsius < lower) {
      throw new RangeError(`The temperature is less than the device limit of ${lower} °C.`);
    }
    if (upper !== undefined && temperatureCelsius > upper) {
      throw new RangeError(`The temperature is more than the device limit of ${upper} °C.`);
    }
  }
}

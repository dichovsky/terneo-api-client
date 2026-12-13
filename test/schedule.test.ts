import { describe, expect, it } from "vitest";
import { TerneoProtocolError } from "../src/errors.js";
import { encodeScheduleDay, parseSchedule, validateScheduleLimits, type Weekday } from "../src/schedule.js";

const week = {
  0: [[0, 280]], 1: [[60, 180]], 2: [[120, 182]], 3: [[180, 190]], 4: [[240, 195]],
  5: [[300, -5]], 6: [[360, 170], [1439, 195]],
};

describe("parseSchedule", () => {
  it("The client reads each day, keeps its periods in sequence, and keeps unknown fields.", () => {
    const raw = { sn: "00001", tt: { ...week, future: [1] }, firmware: "2.5" };
    expect(parseSchedule(raw)).toEqual({
      serialNumber: "00001",
      days: {
        monday: [{ minuteOfDay: 0, temperatureCelsius: 28 }],
        tuesday: [{ minuteOfDay: 60, temperatureCelsius: 18 }],
        wednesday: [{ minuteOfDay: 120, temperatureCelsius: 18.2 }],
        thursday: [{ minuteOfDay: 180, temperatureCelsius: 19 }],
        friday: [{ minuteOfDay: 240, temperatureCelsius: 19.5 }],
        saturday: [{ minuteOfDay: 300, temperatureCelsius: -0.5 }],
        sunday: [{ minuteOfDay: 360, temperatureCelsius: 17 }, { minuteOfDay: 1439, temperatureCelsius: 19.5 }],
      },
      raw,
    });
  });

  it.each([
    ["a missing weekday", { 0: [[60, 200]] }],
    ["an incorrect response format", []],
    ["an empty day", { ...week, 0: [] }],
    ["a period with a single value", { ...week, 2: ["bad"] }],
    ["a short tuple", { ...week, 3: [[60]] }],
    ["an incorrect minute value", { ...week, 6: [[1440, 200]] }],
    ["a temperature code with a fractional part", { ...week, 6: [[60, 3.14]] }],
  ])("The client rejects %s.", (_name, tt) => {
    expect(() => parseSchedule({ sn: "1", tt })).toThrow(TerneoProtocolError);
  });

  it("The client rejects a response without a serial number.", () => {
    expect(() => parseSchedule({ tt: week })).toThrow(TerneoProtocolError);
  });
});

describe("encodeScheduleDay", () => {
  const period = { minuteOfDay: 480, temperatureCelsius: 18.2 };

  it("The client writes one day number and temperatures in units of 0.1 °C.", () => {
    expect(encodeScheduleDay("wednesday", [period, { minuteOfDay: 1439, temperatureCelsius: -0.5 }]))
      .toEqual({ "2": [[480, 182], [1439, -5]] });
  });

  it("The client rejects too many periods and accepts Monday and Sunday.", () => {
    expect(() => validateScheduleLimits([period, period], {serialNumber: "1", raw: {sn: "1", par: []}, maxSchedulePeriods: 1})).toThrow(RangeError);
    expect(encodeScheduleDay("monday", [period])).toEqual({ "0": [[480, 182]] });
    expect(encodeScheduleDay("sunday", [period])).toEqual({ "6": [[480, 182]] });
  });

  it("The client uses the temperature limits for the active control type.", () => {
    const limits = { serialNumber: "1", raw: { sn: "1", par: [] }, lowerAirLimitCelsius: 20, upperFloorLimitCelsius: 18 };
    expect(() => validateScheduleLimits([period], { ...limits, controlType: "air" })).toThrow(/less than/);
    expect(() => validateScheduleLimits([period], { ...limits, controlType: "floor" })).toThrow(/more than/);
    expect(() => validateScheduleLimits([period], { ...limits, controlType: "extended" })).not.toThrow();
  });

  it.each([-1, 1440, 4.25, NaN])("The client rejects the incorrect minute value %s.", (minuteOfDay) => {
    expect(() => encodeScheduleDay("friday", [{ ...period, minuteOfDay }])).toThrow(RangeError);
  });

  it.each([23.45, NaN, Infinity])("The client rejects the incorrect temperature value %s.", (temperatureCelsius) => {
    expect(() => encodeScheduleDay("thursday", [{ ...period, temperatureCelsius }])).toThrow(RangeError);
  });

  it("The client rejects an unknown weekday name and a day with no periods.", () => {
    expect(() => encodeScheduleDay("holiday" as Weekday, [period])).toThrow(TypeError);
    expect(() => encodeScheduleDay("tuesday", [])).toThrow(RangeError);
  });
});

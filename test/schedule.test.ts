import { afterEach, describe, expect, it, vi } from "vitest";
import { TerneoProtocolError } from "../src/errors.js";
import { TerneoClient } from "../src/index.js";
import { encodeScheduleDay, parseSchedule, validateScheduleLimits, type Weekday } from "../src/schedule.js";

const week = {
  0: [[0, 280]], 1: [[60, 180]], 2: [[120, 182]], 3: [[180, 190]], 4: [[240, 195]],
  5: [[300, -5]], 6: [[360, 170], [1439, 195]],
};

afterEach(() => vi.restoreAllMocks());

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

describe("Air control schedule limits", () => {
  const settings = { serialNumber: "1", raw: { sn: "1", par: [] }, controlType: "air" } as const;
  const period = (temperatureCelsius: number) => ({ minuteOfDay: 0, temperatureCelsius });

  it.each([
    { limits: "both limits are", reported: [], temperature: 4.9 },
    { limits: "both limits are", reported: [], temperature: 35.1 },
    { limits: "the lower limit is", reported: [[33, 1, "40"]], temperature: 4.9 },
    { limits: "the upper limit is", reported: [[34, 1, "0"]], temperature: 35.1 },
  ])("If $limits missing, the client rejects $temperature °C before the write.", async ({ reported, temperature }) => {
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      Response.json({ sn: "1", par: [[3, 2, "1"], ...reported] }));
    const client = new TerneoClient({ baseUrl: "http://device.test", serialNumber: "1" });

    await expect(client.setScheduleDay("monday", [period(temperature)])).rejects.toThrow(RangeError);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(await new Response(fetch.mock.calls[0]?.[1]?.body).text()).toBe('{"cmd":1}');
  });

  it("If both air limits are missing, the client accepts 5 °C and 35 °C.", () => {
    expect(() => validateScheduleLimits([period(5), period(35)], settings)).not.toThrow();
  });

  it("The client uses each air limit that the device supplies.", () => {
    expect(() => validateScheduleLimits([period(0)], { ...settings, lowerAirLimitCelsius: 0 })).not.toThrow();
    expect(() => validateScheduleLimits([period(40)], { ...settings, upperAirLimitCelsius: 40 })).not.toThrow();
  });
});

describe("setScheduleDay", () => {
  it("The client reads each period once and uses its values for the request and the response check.", async () => {
    const minute = vi.fn().mockReturnValueOnce(0).mockReturnValue(1440);
    const temperature = vi.fn().mockReturnValueOnce(28).mockReturnValue(40);
    const period = { get minuteOfDay() { return minute(); }, get temperatureCelsius() { return temperature(); } };
    const fetch = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json({ sn: "1", par: [[3, 2, "1"]] }))
      .mockResolvedValueOnce(Response.json({ sn: "1", tt: week }));
    const client = new TerneoClient({ baseUrl: "http://device.test", serialNumber: "1" });

    const result = await client.setScheduleDay("monday", [period]);
    expect(result.days.monday).toEqual([{ minuteOfDay: 0, temperatureCelsius: 28 }]);
    expect(await new Response(fetch.mock.calls[1]?.[1]?.body).json()).toEqual({ sn: "1", tt: { 0: [[0, 280]] } });
    expect(minute).toHaveBeenCalledTimes(1);
    expect(temperature).toHaveBeenCalledTimes(1);
  });

  it("The client rejects a period if its first temperature value exceeds the device limit.", async () => {
    const temperature = vi.fn().mockReturnValueOnce(40).mockReturnValue(28);
    const period = { minuteOfDay: 0, get temperatureCelsius() { return temperature(); } };
    const fetch = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json({ sn: "1", par: [[3, 2, "1"]] }))
      .mockResolvedValueOnce(Response.json({ sn: "1", tt: week }));
    const client = new TerneoClient({ baseUrl: "http://device.test", serialNumber: "1" });

    await expect(client.setScheduleDay("monday", [period])).rejects.toThrow(RangeError);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe("encodeScheduleDay", () => {
  const period = { minuteOfDay: 480, temperatureCelsius: 18.2 };

  it("The client writes one day number and temperatures in units of 0.1 °C.", () => {
    expect(encodeScheduleDay("wednesday", [period, { minuteOfDay: 1439, temperatureCelsius: -0.5 }]).tt)
      .toEqual({ "2": [[480, 182], [1439, -5]] });
  });

  it("The client rejects too many periods and accepts Monday and Sunday.", () => {
    expect(() => validateScheduleLimits([period, period], {serialNumber: "1", raw: {sn: "1", par: []}, maxSchedulePeriods: 1})).toThrow(RangeError);
    expect(encodeScheduleDay("monday", [period]).tt).toEqual({ "0": [[480, 182]] });
    expect(encodeScheduleDay("sunday", [period]).tt).toEqual({ "6": [[480, 182]] });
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

  it("The client rejects a null schedule period.", () => {
    expect(() => encodeScheduleDay("friday", JSON.parse("[null]"))).toThrow(RangeError);
  });

  it.each([23.45, NaN, Infinity])("The client rejects the incorrect temperature value %s.", (temperatureCelsius) => {
    expect(() => encodeScheduleDay("thursday", [{ ...period, temperatureCelsius }])).toThrow(RangeError);
  });

  it("The client rejects an unknown weekday name and a day with no periods.", () => {
    expect(() => encodeScheduleDay("holiday" as Weekday, [period])).toThrow(TypeError);
    expect(() => encodeScheduleDay("tuesday", [])).toThrow(RangeError);
  });
});

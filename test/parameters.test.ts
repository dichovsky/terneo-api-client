import { describe, expect, it } from "vitest";
import { TerneoProtocolError } from "../src/errors.js";
import { encodeParameters, parseParameters, type ParameterChanges } from "../src/parameters.js";

const sn = "058016000543464839373520000159";

// For the AX firmware 2.3 example, see https://terneo-api.readthedocs.io/parameters.html.
const deviceResponse = {
  sn,
  par: [
    [0, 6, "536112000"], [1, 6, "536112000"], [2, 2, "1"], [3, 2, "0"],
    [4, 1, "30"], [5, 1, "30"], [6, 1, "25"], [7, 1, "5"], [18, 2, "2"],
    [19, 2, "10"], [21, 1, "0"], [23, 2, "6"], [25, 2, "15"], [26, 1, "45"],
    [27, 1, "5"], [28, 2, "16"], [29, 1, "0"], [17, 4, "175"], [114, 7, "1"],
    [115, 7, "0"], [116, 7, "0"], [117, 7, "0"], [118, 7, "0"], [121, 7, "0"],
    [122, 7, "0"], [124, 7, "0"], [125, 7, "0"],
  ],
};

describe("Parameter response", () => {
  it("The client reads the AX 2.3 settings and keeps ID 116 in the raw response.", () => {
    expect(parseParameters(deviceResponse)).toEqual({
      serialNumber: sn,
      awayStartSecondsSince2000: 536112000, awayEndSecondsSince2000: 536112000,
      mode: "manual", controlType: "floor",
      manualAirTemperatureCelsius: 30, manualFloorTemperatureCelsius: 30,
      awayAirTemperatureCelsius: 25, awayFloorTemperatureCelsius: 5,
      sensorResistanceKiloohms: 10, hysteresisCelsius: 1, floorCorrectionCelsius: 0,
      brightness: 6, proportionalOnMinutes: 15, upperFloorLimitCelsius: 45,
      lowerFloorLimitCelsius: 5, maxSchedulePeriods: 16, temporaryTemperatureCelsius: 0,
      connectedPowerWatts: 5000, localControlBlocked: true, cloudControlBlocked: false,
      relayInverted: false, coolingEnabled: false, preheatEnabled: false,
      openWindowControlEnabled: false, childLockEnabled: false, powerOff: false,
      raw: deviceResponse,
    });
  });

  it("The client reads the available settings and keeps the other fields and tuples.", () => {
    const raw = { sn, firmware: 3, par: [[109, 7, "1"], [9876, 99, "new format"]] };
    expect(parseParameters(raw)).toEqual({ serialNumber: sn, automaticButtonLockDisabled: true, raw });
  });

  it.each([
    [1, -128, 127], [2, 0, 255],
  ] as const)("The client reads both temperature parameters with type code %i.", (type, low, high) => {
    const raw = { sn, par: [[29, type, String(low)], [31, type, String(high)]] };
    expect(parseParameters(raw)).toEqual({
      serialNumber: sn, temporaryTemperatureCelsius: low, setpointTemperatureCelsius: high, raw,
    });
  });

  it.each([
    [29, 1, "-129"], [31, 1, "128"], [29, 2, "-1"], [31, 2, "256"], [31, 4, "20"],
  ])("The client rejects parameter %i with type %i and value %s.", (id, type, value) => {
    expect(() => parseParameters({ sn, par: [[id, type, value]] })).toThrow(TerneoProtocolError);
  });

  it("The client keeps unknown choice codes and reads other settings.", () => {
    const raw = { sn, par: [[2, 2, "9"], [3, 2, "5"], [18, 2, "8"], [28, 2, "16"]] };
    const parameters = parseParameters(raw);
    expect(parameters).toEqual({ serialNumber: sn, maxSchedulePeriods: 16, raw });
    expect(parameters.raw.par).toBe(raw.par);
  });

  it.each([
    {}, { sn: 1234, par: [] }, { sn: " ", par: [] }, { sn, par: {} },
    { sn, par: [[5, 1]] }, { sn, par: [["5", 1, "23"]] }, { sn, par: [[5, 1, 23]] },
    { sn, par: [[-1, 2, "0"]] }, { sn, par: [[42, -1, "0"]] }, { sn, par: [[5, 1, "1.5"]] },
    { sn, par: [[2, 1, "1"]] }, { sn, par: [[125, 7, "2"]] }, { sn, par: [[2, 2, "256"]] },
    { sn, par: [[20, 1, "128"]] }, { sn, par: [[125, 7, "1"], [125, 7, "0"]] },
  ])("The client rejects incorrect device data in example %#.", raw => {
    expect(() => parseParameters(raw)).toThrow(TerneoProtocolError);
  });
});

describe("Parameter request", () => {
  it("The power and floor temperature fields agree with the protocol example.", () => {
    expect(encodeParameters({ powerOff: false, manualFloorTemperatureCelsius: 27 })).toEqual([
      [125, 7, "0"], [5, 1, "27"],
    ]);
  });

  it("The client uses unsigned bytes for changes to the temporary temperature and the setpoint.", () => {
    expect(encodeParameters({ temporaryTemperatureCelsius: 128, setpointTemperatureCelsius: 255 })).toEqual([
      [29, 2, "128"], [31, 2, "255"],
    ]);
    expect(() => encodeParameters({ temporaryTemperatureCelsius: -1 })).toThrow(RangeError);
    expect(() => encodeParameters({ setpointTemperatureCelsius: -1 })).toThrow(RangeError);
  });

  it("Each writable setting keeps its value and unit after conversion to the protocol format and back.", () => {
    const changes = {
      awayStartSecondsSince2000: 0, awayEndSecondsSince2000: 4_294_967_295,
      mode: "schedule", controlType: "extended", manualAirTemperatureCelsius: 0,
      manualFloorTemperatureCelsius: 30, awayAirTemperatureCelsius: -10, awayFloorTemperatureCelsius: 8,
      minExtendedFloorTemperatureCelsius: 8, maxExtendedFloorTemperatureCelsius: 38,
      connectedPowerWatts: 4520, sensorResistanceKiloohms: 4.7, hysteresisCelsius: 0.5,
      airCorrectionCelsius: -12.8, floorCorrectionCelsius: 12.7, brightness: 0, proportionalOnMinutes: 30,
      upperFloorLimitCelsius: 40, lowerFloorLimitCelsius: 5,
      temporaryTemperatureCelsius: 26, setpointTemperatureCelsius: 26, upperAirLimitCelsius: 45,
      lowerAirLimitCelsius: 5, nightBrightnessStartMinutes: 1439, nightBrightnessEndMinutes: 0,
      localControlBlocked: false, cloudControlBlocked: true, relayInverted: true, coolingEnabled: true,
      nightBrightnessEnabled: true, preheatEnabled: true, openWindowControlEnabled: true,
      childLockEnabled: true, powerOff: true,
    } satisfies ParameterChanges;
    const par = encodeParameters(changes);
    expect(par).toEqual([
      [0, 6, "0"], [1, 6, "4294967295"], [2, 2, "0"], [3, 2, "2"], [4, 1, "0"],
      [5, 1, "30"], [6, 1, "-10"], [7, 1, "8"], [14, 2, "8"], [15, 2, "38"],
      [17, 4, "151"], [18, 2, "0"], [19, 2, "5"], [20, 1, "-128"], [21, 1, "127"],
      [23, 2, "0"], [25, 2, "30"], [26, 1, "40"], [27, 1, "5"],
      [29, 2, "26"], [31, 2, "26"], [33, 1, "45"], [34, 1, "5"], [52, 4, "1439"],
      [53, 4, "0"], [114, 7, "0"], [115, 7, "1"], [117, 7, "1"], [118, 7, "1"],
      [120, 7, "1"], [121, 7, "1"], [122, 7, "1"], [124, 7, "1"], [125, 7, "1"],
    ]);
    const raw = { sn, par };
    expect(parseParameters(raw)).toEqual({ serialNumber: sn, ...changes, raw });
  });

  it("The client uses the correct power conversion on each side of the limit.", () => {
    for (const [connectedPowerWatts, wire] of [[0, 0], [1500, 150], [4520, 151], [1_312_200, 65_535]] as const) {
      expect(encodeParameters({ connectedPowerWatts })).toEqual([[17, 4, String(wire)]]);
    }
  });

  it("TypeScript and JavaScript reject changes to read-only parameters.", () => {
    // @ts-expect-error The button lock parameter is read-only.
    expect(() => encodeParameters({ automaticButtonLockDisabled: false })).toThrow(/read-only/);
    // @ts-expect-error The schedule period limit is read-only.
    expect(() => encodeParameters({ maxSchedulePeriods: 17 })).toThrow(/read-only/);
  });

  it.each([
    null, [], {}, { sn }, { raw: [] }, { powerOff: 1 }, { mode: "away" }, { controlType: 1 },
    { sensorResistanceKiloohms: 48 }, { airCorrectionCelsius: -12.9 }, { hysteresisCelsius: -0.1 },
    { floorCorrectionCelsius: 0.25 }, { brightness: 10 }, { brightness: 0.2 }, { brightness: NaN },
    { nightBrightnessEndMinutes: 1440 }, { proportionalOnMinutes: 31 }, { connectedPowerWatts: 1520 },
    { connectedPowerWatts: 4521 }, { connectedPowerWatts: 1_312_220 }, { awayStartSecondsSince2000: -1 },
    { awayEndSecondsSince2000: 4_294_967_296 }, { manualFloorTemperatureCelsius: "27" },
  ])("The client rejects the incorrect parameter change in example %#.", changes => {
    expect(() => encodeParameters(changes as ParameterChanges)).toThrow();
  });
});

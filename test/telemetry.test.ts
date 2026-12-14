import { once } from "node:events";
import { createServer, type RequestListener, type Server } from "node:http";
import { text } from "node:stream/consumers";
import { afterEach, describe, expect, it } from "vitest";
import { TerneoClient, TerneoHttpError, TerneoProtocolError } from "../src/index.js";
import { parseTelemetry } from "../src/telemetry.js";

const servers: Server[] = [];

async function device(handler: RequestListener): Promise<string> {
  const server = createServer(handler);
  servers.push(server);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("The test server must have a TCP port.");
  return `http://127.0.0.1:${address.port}`;
}

afterEach(async () => {
  for (const server of servers.splice(0)) {
    const closed = once(server, "close");
    server.close();
    server.closeAllConnections();
    await closed;
  }
});

describe("TerneoClient.getTelemetry", () => {
  it("The client sends command 4, converts the temperatures to Celsius, and keeps the device response.", async () => {
    const wire = {
      sn: "00001234",
      "t.0": "450",
      "t.1": "-17",
      "t.2": "0",
      "t.5": "480",
      "t.7": "512",
      "f.0": "1",
      "x.99": "unknown",
    };
    const requests: {
      method: string | undefined;
      path: string | undefined;
      contentType: string | undefined;
      body: string;
    }[] = [];
    const baseUrl = await device(async (request, response) => {
      requests.push({
        method: request.method,
        path: request.url,
        contentType: request.headers["content-type"],
        body: await text(request),
      });
      response.end(JSON.stringify(wire));
    });

    const result = await new TerneoClient({ baseUrl: new URL(baseUrl) }).getTelemetry();
    expect(requests).toEqual([{
      method: "POST",
      path: "/api.cgi",
      contentType: "application/json",
      body: '{"cmd":4}',
    }]);
    expect(result).toEqual({
      serialNumber: "00001234",
      internalTemperatureCelsius: 28.125,
      floorTemperatureCelsius: -1.0625,
      airTemperatureCelsius: 0,
      setpointTemperatureCelsius: 30,
      microcontrollerTemperatureCelsius: 32,
      loadOn: true,
      raw: wire,
    });
  });

  it("The result contains only the temperature fields that the device sends.", async () => {
    const wire = { sn: "0123", "o.0": "-59" };
    const baseUrl = await device((_request, response) => response.end(JSON.stringify(wire)));
    expect(await new TerneoClient({ baseUrl }).getTelemetry()).toEqual({ serialNumber: "0123", wifiSignalDbm: -59, raw: wire });
  });

  it.each([
    [{ "t.0": "480", "t.2": "432", "m.0": "1", "f.0": "0" }, { internalTemperatureCelsius: 30, airTemperatureCelsius: 27, controlType: "air", loadOn: false }],
    [{ "te.4": "418", "par.28": "16" }, {}],
    [{ "x.99": "42" }, {}],
  ])("The client reads a telemetry response with a time field in example %#.", async (groups, readings) => {
    const wire = { sn: "test", time: "1234", ...groups };
    const baseUrl = await device((_request, response) => response.end(JSON.stringify(wire)));
    expect(await new TerneoClient({ baseUrl }).getTelemetry()).toEqual({ serialNumber: "test", ...readings, raw: wire });
  });

  it.each([
    ["data with incorrect JSON syntax", "<html>"],
    ["a null response", "null"],
    ["an array", "[]"],
    ["a missing serial number", '{"t.1":"10"}'],
    ["a numeric serial number", '{"sn":123}'],
    ["a serial number that contains only spaces", '{"sn":" "}'],
    ["a response with only a serial number", '{"sn":"test"}'],
    ["an acknowledgment without telemetry", '{"sn":"test","success":"ok"}'],
    ["an incorrect temperature value", '{"sn":"1","t.1":"1.5"}'],
    ["a parameter response to command 4", '{"sn":"test","par":[[23,2,"1"]]}'],
    ["a schedule response to command 4", '{"sn":"test","tt":{"0":[[0,200]],"1":[[0,200]],"2":[[0,200]],"3":[[0,200]],"4":[[0,200]],"5":[[0,200]],"6":[[0,200]]}}'],
    ["a clock response to command 4", '{"sn":"test","time":"1234"}'],
  ])("The client gives a protocol error for %s.", async (_name, body) => {
    const baseUrl = await device((_request, response) => response.end(body));
    await expect(new TerneoClient({ baseUrl }).getTelemetry()).rejects.toBeInstanceOf(TerneoProtocolError);
  });

  it.each([307, 503])("The client gives HTTP status %i after one request.", async (status) => {
    let requests = 0;
    const baseUrl = await device((_request, response) => {
      requests++;
      response.writeHead(status, { Location: "/somewhere-else" }).end();
    });
    const result = new TerneoClient({ baseUrl }).getTelemetry();
    await expect(result).rejects.toBeInstanceOf(TerneoHttpError);
    await expect(result).rejects.toMatchObject({ status });
    expect(requests).toBe(1);
  });

  it("The client gives the reason that the caller supplied for cancellation.", async () => {
    const reason = new Error("The caller canceled the request.");
    const controller = new AbortController();
    const baseUrl = await device(() => controller.abort(reason));
    await expect(new TerneoClient({ baseUrl }).getTelemetry({ signal: controller.signal })).rejects.toBe(reason);
  });

  it("The time limit includes the time that the client takes to read the response.", async () => {
    const baseUrl = await device((_request, response) => response.write('{"sn":'));
    const client = new TerneoClient({ baseUrl, timeoutMs: 100 });
    await expect(client.getTelemetry()).rejects.toMatchObject({ name: "TimeoutError" });
  });

  it("The client rejects incorrect options before it sends a request.", () => {
    expect(() => new TerneoClient({ baseUrl: "ftp://device.test" })).toThrow(TypeError);
    expect(() => new TerneoClient({ baseUrl: "http://device.test/path" })).toThrow(TypeError);
    expect(() => new TerneoClient({ baseUrl: "http://device.test", timeoutMs: 0 })).toThrow(RangeError);
  });
});

describe("Telemetry fields", () => {
  it("The client reads the load status, faults, control flags, signal strength, and restart code.", () => {
    const wire = {
      sn: "012", "o.0": "-83", "o.1": "6", "m.2": "34",
      "f.0": "1", "f.2": "0", "f.3": "1", "f.4": "0", "f.5": "1", "f.6": "0",
      "f.7": "1", "f.8": "0", "f.9": "1", "f.11": "0", "f.12": "1", "f.13": "0",
      "f.14": "1", "f.16": "0", "f.21": "1",
    };
    expect(parseTelemetry(wire)).toEqual({
      serialNumber: "012", wifiSignalDbm: -83, lastRebootReasonCode: 6, currentSchedulePeriodIndex: 34,
      loadOn: true, floorLimitActive: false, floorSensorMissing: true, floorSensorShorted: false,
      airSensorMissing: true, airSensorShorted: false, preheatActive: true, openWindowActive: false,
      internalOverheating: true, clockFault: false, overheatControlUnavailable: true,
      proportionalModeActive: false, digitalFloorSensorInUse: true, powerOff: false, zeroCrossingSensorFault: true,
      raw: wire,
    });
  });

  it.each([
    [0, 0, 0, 0, "floor", "schedule", "none", "heating"],
    [1, 3, 1, 1, "air", "manual", "cloud", "cooling"],
    [2, 4, 2, 1, "extended", "away", "lan", "cooling"],
    [2, 5, 3, 1, "extended", "temporary", "both", "cooling"],
  ])("The client reads the mode codes %i, %i, %i, and %i.", (control, modeId, locks, heating, controlType, mode, lockMode, heatingMode) => {
    const wire = { sn: "1", "m.0": control, "m.1": modeId, "m.3": locks, "m.5": heating };
    expect(parseTelemetry(wire)).toEqual({ serialNumber: "1", controlType, mode, lockMode, heatingMode, raw: wire });
  });

  it("The raw response includes unknown codes, reserved fields, and other sensor values.", () => {
    const wire = { sn: "1", "m.0": "9", "m.1": "1", "m.4": "X", "f.0": "2", "f.15": "reserved", "te.4": "418", "par.28": "16" };
    expect(parseTelemetry(wire)).toStrictEqual({ serialNumber: "1", raw: wire });
  });

  it("The client keeps telemetry from an unknown group when the response has no known sensor.", () => {
    const wire = { sn: "test", "x.99": "42" };
    expect(parseTelemetry(wire)).toStrictEqual({ serialNumber: "test", raw: wire });
  });
});

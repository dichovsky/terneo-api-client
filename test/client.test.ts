import { once } from "node:events";
import { createServer, type Server } from "node:http";
import { text } from "node:stream/consumers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TerneoBlockedError, TerneoClient, TerneoProtocolError } from "../src/index.js";

const sn = "00001234";
const parameterState = { sn, par: [[5, 1, "27"], [125, 7, "0"], [28, 2, "4"]] };
const changes = { manualFloorTemperatureCelsius: 27, powerOff: false };
const parameterWrite = { sn, par: [[5, 1, "27"], [125, 7, "0"]] };
const periods = [{ minuteOfDay: 480, temperatureCelsius: 18.2 }];
const scheduleWrite = { sn, tt: { "2": [[480, 182]] } };
const week = { sn, tt: Object.fromEntries(Array.from({ length: 7 }, (_, day) => [day, [[480, 182]]])) };
const clock = { sn, time: "634929122" };
const base32 = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
const disconnected = Symbol("connection lost");
const servers: Server[] = [];

async function thermostat(...replies: unknown[]) {
  const bodies: string[] = [];
  const server = createServer(async (request, response) => {
    if (request.method !== "POST" || request.url !== "/api.cgi") {
      response.writeHead(404).end();
      return;
    }
    const body = await text(request);
    bodies.push(body);
    if (!replies.length) {
      response.writeHead(500).end();
      return;
    }
    const next = replies.shift();
    const reply = typeof next === "function" ? await next() : next;
    if (reply === disconnected) {
      request.socket.destroy();
      return;
    }
    response.setHeader("Content-Type", "application/json");
    response.end(JSON.stringify(reply));
  });
  servers.push(server);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("The test server must have a TCP port.");
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    bodies,
    get commands(): unknown[] { return bodies.map(body => JSON.parse(body)); },
  };
}

afterEach(async () => {
  vi.restoreAllMocks();
  for (const server of servers.splice(0)) {
    const closed = once(server, "close");
    server.close();
    server.closeAllConnections();
    await closed;
  }
});

describe("LAN commands", () => {
  it("The client reads settings, the weekly schedule, and device time with only the device address.", async () => {
    const device = await thermostat(parameterState, week, clock);
    const client = new TerneoClient({ baseUrl: device.baseUrl });
    expect(await client.getParameters()).toMatchObject({ serialNumber: sn, ...changes, raw: parameterState });
    expect((await client.getSchedule()).days.wednesday).toEqual(periods);
    expect(await client.getTime()).toEqual({ serialNumber: sn, secondsSince2000: 634929122, raw: clock });
    expect(device.commands).toEqual([{ cmd: 1 }, { cmd: 2 }, { cmd: 3 }]);
  });

  it("Without a serial number, the client rejects a change before it sends a request.", async () => {
    const device = await thermostat();
    const client = new TerneoClient({ baseUrl: device.baseUrl, totpKey: base32 });
    await expect(client.setParameters(changes)).rejects.toThrow(TypeError);
    await expect(client.setScheduleDay("wednesday", periods)).rejects.toThrow(TypeError);
    await expect(client.resetParameters()).rejects.toThrow(TypeError);
    await expect(client.resetSchedule()).rejects.toThrow(TypeError);
    expect(device.bodies).toEqual([]);
  });

  it.each(["-1", "123x", 1.25, null, undefined])("The client rejects the incorrect device time %s.", async time => {
    const device = await thermostat({ sn, time });
    const client = new TerneoClient({ baseUrl: device.baseUrl });
    await expect(client.getTime()).rejects.toBeInstanceOf(TerneoProtocolError);
  });

  it("The client rejects a response with a different serial number.", async () => {
    const device = await thermostat(parameterState);
    const client = new TerneoClient({ baseUrl: device.baseUrl, serialNumber: "other" });
    await expect(client.getParameters()).rejects.toBeInstanceOf(TerneoProtocolError);
    expect(device.commands).toEqual([{ cmd: 1 }]);
  });
});

describe.each([
  { method: "resetParameters", reset: 5, read: 1, state: parameterState },
  { method: "resetSchedule", reset: 6, read: 2, state: week },
] as const)("$method", ({ method, reset, read, state }) => {
  describe.each([
    { signing: "with a key", key: base32 },
    { signing: "without a key", key: undefined },
  ])("$signing", ({ key }) => {
    it.each([
      { name: "full data", replies: [state], reads: [] },
      { name: "full data with a success field", replies: [{ ...state, success: "ok" }], reads: [] },
      { name: "an acknowledgment", replies: [{ success: "ok" }, state], reads: [{ cmd: read }] },
      { name: "an empty body", replies: [undefined, state], reads: [{ cmd: read }] },
      { name: "a lock response", replies: [{ success: "block" }], reads: [] },
    ])("The client sends one reset when the device gives $name.", async ({ name, replies, reads }) => {
      vi.spyOn(Date, "now").mockReturnValue(30_000);
      const device = await thermostat(...(key ? [clock, ...replies] : replies));
      const client = new TerneoClient({ baseUrl: device.baseUrl, serialNumber: sn, ...(key && { totpKey: key }) });

      if (name === "a lock response") await expect(client[method]()).rejects.toBeInstanceOf(TerneoBlockedError);
      else expect((await client[method]()).raw).toMatchObject(state);

      const resetRequests = key
        ? [{ cmd: 3 }, { sn, time: clock.time, auth: "094287082", cmd: reset }]
        : [{ sn, cmd: reset }];
      expect(device.commands).toEqual([...resetRequests, ...reads]);
    });
  });
});

describe("Parameter changes", () => {
  it("Firmware 2.5 can give the new settings in the response to a change.", async () => {
    const device = await thermostat(parameterState);
    const client = new TerneoClient({ baseUrl: device.baseUrl, serialNumber: sn });
    const result = await client.setParameters(changes);
    expect(result).toMatchObject({ serialNumber: sn, ...changes });
    expect(device.commands).toEqual([parameterWrite]);
  });

  it.each([{ success: "ok" }, undefined])("After an acknowledgment or an empty response, the client reads the settings one time.", async ack => {
    const device = await thermostat(ack, parameterState);
    const client = new TerneoClient({ baseUrl: device.baseUrl, serialNumber: sn });
    expect((await client.setParameters(changes)).raw).toEqual(parameterState);
    expect(device.commands).toEqual([parameterWrite, { cmd: 1 }]);
  });

  it("The client uses the returned settings when the response also contains a success field.", async () => {
    const reply = { ...parameterState, success: true };
    const device = await thermostat(reply);
    const client = new TerneoClient({ baseUrl: device.baseUrl, serialNumber: sn });
    expect((await client.setParameters(changes)).raw).toEqual(reply);
    expect(device.commands).toEqual([parameterWrite]);
  });

  it("A different value after a change causes an error. The client sends only one change.", async () => {
    const device = await thermostat({ success: 1 }, { sn, par: [[5, 1, "20"], [125, 7, "0"]] });
    const client = new TerneoClient({ baseUrl: device.baseUrl, serialNumber: sn });
    await expect(client.setParameters(changes)).rejects.toBeInstanceOf(TerneoProtocolError);
    expect(device.commands).toEqual([parameterWrite, { cmd: 1 }]);
  });

  it("The client stops when the device gives an error.", async () => {
    const device = await thermostat({ success: "error" });
    const client = new TerneoClient({ baseUrl: device.baseUrl, serialNumber: sn });
    await expect(client.setParameters(changes)).rejects.toBeInstanceOf(TerneoProtocolError);
    expect(device.commands).toEqual([parameterWrite]);
  });

  it("If the device closes the connection, the client sends only one change.", async () => {
    const device = await thermostat(disconnected);
    const client = new TerneoClient({ baseUrl: device.baseUrl, serialNumber: sn });
    await expect(client.setParameters(changes)).rejects.toThrow();
    expect(device.commands).toEqual([parameterWrite]);
  });
});

describe("Authentication for changes", () => {
  it("The client reads the device clock and puts the authentication fields before the data.", async () => {
    const device = await thermostat(clock, parameterState, clock, week);
    const client = new TerneoClient({ baseUrl: device.baseUrl, serialNumber: sn, totpKey: base32 });
    // For counter 1, the value in RFC 4226 Appendix D gives the nine digits 094287082.
    vi.spyOn(Date, "now").mockReturnValue(30_000);
    await client.setParameters(changes);
    await client.resetSchedule();
    expect(device.bodies).toEqual([
      '{"cmd":3}',
      JSON.stringify({ sn, time: clock.time, auth: "094287082", par: parameterWrite.par }),
      '{"cmd":3}',
      JSON.stringify({ sn, time: clock.time, auth: "094287082", cmd: 6 }),
    ]);
  });

  it("The client compares the serial numbers before it sends a signed request.", async () => {
    const device = await thermostat({ sn: "other", time: clock.time });
    const client = new TerneoClient({ baseUrl: device.baseUrl, serialNumber: sn, totpKey: base32 });
    await expect(client.setParameters(changes)).rejects.toBeInstanceOf(TerneoProtocolError);
    expect(device.commands).toEqual([{ cmd: 3 }]);
  });

  it("The client reads the limits and the clock before it sends the signed request for one day.", async () => {
    const device = await thermostat(parameterState, clock, week);
    const client = new TerneoClient({ baseUrl: device.baseUrl, serialNumber: sn, totpKey: base32 });
    vi.spyOn(Date, "now").mockReturnValue(30_000);
    await client.setScheduleDay("wednesday", periods);
    expect(device.bodies).toEqual([
      '{"cmd":1}',
      '{"cmd":3}',
      JSON.stringify({ sn, time: clock.time, auth: "094287082", tt: scheduleWrite.tt }),
    ]);
  });
});

describe("Changes in the client queue", () => {
  it("The client reads the result of the first change before it sends the next change.", async () => {
    const arrived = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const secondState = { sn, par: [[5, 1, "28"]] };
    const device = await thermostat(async () => {
      arrived.resolve();
      await release.promise;
      return { success: "ok" };
    }, parameterState, secondState);
    const client = new TerneoClient({ baseUrl: device.baseUrl, serialNumber: sn });
    const first = client.setParameters(changes);
    await arrived.promise;
    const second = client.setParameters({ manualFloorTemperatureCelsius: 28 });
    release.resolve();
    const states = await Promise.all([first, second]);
    expect(states.map(state => state.manualFloorTemperatureCelsius)).toEqual([27, 28]);
    expect(device.commands).toEqual([parameterWrite, { cmd: 1 }, secondState]);
  });

  it("After a lock error, the client ignores the canceled request and sends the next request.", async () => {
    const arrived = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const device = await thermostat(async () => {
      arrived.resolve();
      await release.promise;
      return { success: "block" };
    }, week);
    const client = new TerneoClient({ baseUrl: device.baseUrl, serialNumber: sn });
    const blocked = expect(client.setParameters(changes)).rejects.toBeInstanceOf(TerneoBlockedError);
    await arrived.promise;
    const controller = new AbortController();
    const reason = new Error("Cancel the reset request in the queue.");
    const cancelled = expect(client.resetParameters({ signal: controller.signal })).rejects.toBe(reason);
    const next = client.resetSchedule();
    try {
      controller.abort(reason);
      await cancelled;
    } finally {
      release.resolve();
    }
    await blocked;
    expect((await next).raw).toEqual(week);
    expect(device.commands).toEqual([parameterWrite, { sn, cmd: 6 }]);
  });
});

describe("Schedule changes", () => {
  it("The client reads the period limit, sends one day, and reads the new weekly schedule.", async () => {
    const fullWeek = { sn, tt: { ...week.tt, firmwareExtension: true } };
    const device = await thermostat(parameterState, fullWeek);
    const client = new TerneoClient({ baseUrl: device.baseUrl, serialNumber: sn });
    const state = await client.setScheduleDay("wednesday", periods);
    expect(state.days.wednesday).toEqual(periods);
    expect(state.raw).toEqual(fullWeek);
    expect(device.commands).toEqual([{ cmd: 1 }, scheduleWrite]);
  });

  it("The client uses the returned week when the response also contains a success field.", async () => {
    const reply = { ...week, success: true };
    const device = await thermostat(parameterState, reply);
    const client = new TerneoClient({ baseUrl: device.baseUrl, serialNumber: sn });
    expect((await client.setScheduleDay("wednesday", periods)).raw).toEqual(reply);
    expect(device.commands).toEqual([{ cmd: 1 }, scheduleWrite]);
  });

  it.each([scheduleWrite, { ...scheduleWrite, success: true }, { success: 1 }, undefined])("After a single day, an acknowledgment, or an empty response, the client reads the weekly schedule.", async ack => {
    const device = await thermostat(parameterState, ack, week);
    const client = new TerneoClient({ baseUrl: device.baseUrl, serialNumber: sn });
    expect((await client.setScheduleDay("wednesday", periods)).raw).toEqual(week);
    expect(device.commands).toEqual([{ cmd: 1 }, scheduleWrite, { cmd: 2 }]);
  });

  it("The client reads the week after a response with the specified day and an unknown field in tt.", async () => {
    const reply = { sn, tt: { ...scheduleWrite.tt, firmwareExtension: true } };
    const device = await thermostat(parameterState, reply, week);
    const client = new TerneoClient({ baseUrl: device.baseUrl, serialNumber: sn });
    const state = await client.setScheduleDay("wednesday", periods);
    expect(state.days.wednesday).toEqual(periods);
    expect(state.raw).toEqual(week);
    expect(device.commands).toEqual([{ cmd: 1 }, scheduleWrite, { cmd: 2 }]);
  });

  it("The client reads the week when a reset response contains one day.", async () => {
    const device = await thermostat({ sn, tt: { "6": [[60, 200]] } }, week);
    const client = new TerneoClient({ baseUrl: device.baseUrl, serialNumber: sn });
    const state = await client.resetSchedule();
    expect(state.days.sunday).toEqual(periods);
    expect(state.raw).toEqual(week);
    expect(device.commands).toEqual([{ sn, cmd: 6 }, { cmd: 2 }]);
  });

  it("The client stops if the read after a reset also gives one day.", async () => {
    const device = await thermostat(scheduleWrite, scheduleWrite);
    const client = new TerneoClient({ baseUrl: device.baseUrl, serialNumber: sn });
    await expect(client.resetSchedule()).rejects.toBeInstanceOf(TerneoProtocolError);
    expect(device.commands).toEqual([{ sn, cmd: 6 }, { cmd: 2 }]);
  });

  it("The client rejects a write response with a different day.", async () => {
    const device = await thermostat(parameterState, { sn, success: true, tt: { "0": [[480, 182]] } }, week);
    const client = new TerneoClient({ baseUrl: device.baseUrl, serialNumber: sn });
    await expect(client.setScheduleDay("wednesday", periods)).rejects.toBeInstanceOf(TerneoProtocolError);
    expect(device.commands).toEqual([{ cmd: 1 }, scheduleWrite]);
  });

  describe.each(["setScheduleDay", "resetSchedule"] as const)("%s", method => {
    const setter = method === "setScheduleDay";
    const initialReplies = setter ? [parameterState] : [];
    const writeRequests = setter ? [{ cmd: 1 }, scheduleWrite] : [{ sn, cmd: 6 }];
    const change = (client: TerneoClient) => setter ? client.setScheduleDay("wednesday", periods) : client.resetSchedule();

    it.each([
      { name: "a matching serial number", readback: week, accepted: true },
      { name: "no serial number", readback: { tt: week.tt }, accepted: false },
      { name: "a different serial number", readback: { ...week, sn: "other" }, accepted: false },
    ])("After a day without a serial number, the client checks the week with $name in the response.", async ({ readback, accepted }) => {
      const device = await thermostat(...initialReplies, { tt: scheduleWrite.tt }, readback);
      const result = change(new TerneoClient({ baseUrl: device.baseUrl, serialNumber: sn }));
      if (accepted) expect((await result).raw).toEqual(week);
      else await expect(result).rejects.toBeInstanceOf(TerneoProtocolError);
      expect(device.commands).toEqual([...writeRequests, { cmd: 2 }]);
    });

    it.each([
      ["no weekday key", { sn, tt: { "02": [[480, 182]] } }],
      ["an incorrect day format", { sn, tt: { "2": false } }],
      ["an empty day", { sn, tt: { "2": [] } }],
      ["an incorrect period", { sn, tt: { "2": [[480, 182], [1440, 190]] } }],
      ["a different serial number", { sn: "other", tt: scheduleWrite.tt }],
      ["two days", { sn, tt: { ...scheduleWrite.tt, "6": [[600, 190]] } }],
    ])("The client rejects a schedule response with %s before it reads the week.", async (_name, reply) => {
      const device = await thermostat(...initialReplies, reply, week);
      const result = change(new TerneoClient({ baseUrl: device.baseUrl, serialNumber: sn }));
      await expect(result).rejects.toBeInstanceOf(TerneoProtocolError);
      expect(device.commands).toEqual(writeRequests);
    });
  });

  it("If the device gives different periods, the client rejects the result after one change.", async () => {
    const device = await thermostat(parameterState, scheduleWrite, { sn, tt: { ...week.tt, 2: [[481, 182]] } });
    const client = new TerneoClient({ baseUrl: device.baseUrl, serialNumber: sn });
    await expect(client.setScheduleDay("wednesday", periods)).rejects.toBeInstanceOf(TerneoProtocolError);
    expect(device.commands).toEqual([{ cmd: 1 }, scheduleWrite, { cmd: 2 }]);
  });

  it("The client rejects incorrect input before it sends a request.", async () => {
    const device = await thermostat();
    const client = new TerneoClient({ baseUrl: device.baseUrl, serialNumber: sn });
    await expect(client.setScheduleDay("wednesday", [{ minuteOfDay: 1440, temperatureCelsius: 25 }])).rejects.toThrow(RangeError);
    await expect(client.setParameters({ brightness: 20 })).rejects.toThrow(RangeError);
    expect(device.commands).toEqual([]);
  });

  it("The client rejects a day with more periods than the device limit.", async () => {
    const device = await thermostat({ sn, par: [[28, 2, "1"]] });
    const client = new TerneoClient({ baseUrl: device.baseUrl, serialNumber: sn });
    await expect(client.setScheduleDay("wednesday", [...periods, { minuteOfDay: 600, temperatureCelsius: 22 }])).rejects.toThrow(RangeError);
    expect(device.commands).toEqual([{ cmd: 1 }]);
  });

  it("In floor control mode, the client compares the temperature with the floor temperature limits before it changes the schedule.", async () => {
    const device = await thermostat({ sn, par: [[3, 2, "0"], [26, 1, "30"], [27, 1, "20"], [28, 2, "4"]] });
    const client = new TerneoClient({ baseUrl: device.baseUrl, serialNumber: sn });
    await expect(client.setScheduleDay("wednesday", periods)).rejects.toThrow(RangeError);
    expect(device.commands).toEqual([{ cmd: 1 }]);
  });

  it("If the device gives no period limit, the client reads the weekly schedule after the change.", async () => {
    const device = await thermostat({ sn, par: [] }, week);
    const client = new TerneoClient({ baseUrl: device.baseUrl, serialNumber: sn });
    expect((await client.setScheduleDay("wednesday", periods)).days.wednesday).toEqual(periods);
    expect(device.commands).toEqual([{ cmd: 1 }, scheduleWrite]);
  });
});

describe.each([
  { signing: "with a key", key: base32 },
  { signing: "without a key", key: undefined },
])("An empty response to a write $signing", ({ key }) => {
  it("The client sends one parameter write and one parameter read.", async () => {
    const device = await thermostat(...(key ? [clock] : []), undefined, parameterState);
    const client = new TerneoClient({ baseUrl: device.baseUrl, serialNumber: sn, ...(key && { totpKey: key }) });
    vi.spyOn(Date, "now").mockReturnValue(30_000);

    expect((await client.setParameters(changes)).raw).toEqual(parameterState);
    const write = key ? { ...parameterWrite, time: clock.time, auth: "094287082" } : parameterWrite;
    expect(device.commands).toEqual([...(key ? [{ cmd: 3 }] : []), write, { cmd: 1 }]);
  });

  it("The client sends one schedule write and one schedule read.", async () => {
    const device = await thermostat(parameterState, ...(key ? [clock] : []), undefined, week);
    const client = new TerneoClient({ baseUrl: device.baseUrl, serialNumber: sn, ...(key && { totpKey: key }) });
    vi.spyOn(Date, "now").mockReturnValue(30_000);

    expect((await client.setScheduleDay("wednesday", periods)).raw).toEqual(week);
    const write = key ? { ...scheduleWrite, time: clock.time, auth: "094287082" } : scheduleWrite;
    expect(device.commands).toEqual([{ cmd: 1 }, ...(key ? [{ cmd: 3 }] : []), write, { cmd: 2 }]);
  });
});

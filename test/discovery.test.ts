import { createSocket, Socket } from "node:dgram";
import { once } from "node:events";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { discoverDevices } from "../src/index.js";

// This example is from https://terneo-api.readthedocs.io/broadcast.html
const example = {
  sn: "058016000543464839373520000159",
  hw: "ax",
  cloud: "true",
  connection: "cloudCon",
  wifi: "-71",
  display: "23.0",
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** Use a free loopback port. Packets from devices on the LAN cannot change the test results. */
function useLoopback(port = 0) {
  const bind = Socket.prototype.bind;
  const ready = Promise.withResolvers<Socket>();
  const spy = vi.spyOn(Socket.prototype, "bind").mockImplementationOnce(function (this: Socket) {
    this.once("listening", () => ready.resolve(this));
    return bind.call(this, { port, address: "127.0.0.1" });
  });
  return { spy, ready: ready.promise };
}

async function send(receiver: Socket, packets: unknown[]): Promise<void> {
  const sender = createSocket("udp4");
  for (const packet of packets) {
    const received = once(receiver, "message");
    sender.send(typeof packet === "string" ? packet : JSON.stringify(packet), receiver.address().port, "127.0.0.1");
    await received;
  }
  sender.close();
}

it("Discovery gives the address and the fields of a broadcast packet.", async () => {
  const { spy, ready } = useLoopback();
  const result = discoverDevices({ durationMs: 300 });
  const socket = await ready;
  const closed = once(socket, "close");
  await send(socket, [example]);
  vi.advanceTimersByTime(300);

  expect(await result).toEqual([{
    serialNumber: example.sn,
    baseUrl: "http://127.0.0.1",
    hardwareType: "ax",
    cloudEnabled: true,
    connectionStatus: "cloudCon",
    wifiSignalDbm: -71,
    displayReading: "23.0",
    raw: example,
  }]);
  expect(spy).toHaveBeenCalledWith(23_500);
  await closed;
});

it("Discovery keeps the last packet for each serial number.", async () => {
  const { ready } = useLoopback();
  const result = discoverDevices({ durationMs: 300 });
  await send(await ready, [example, { sn: "002", cloud: "false" }, { ...example, display: "24.0" }]);
  vi.advanceTimersByTime(300);

  const devices = await result;
  expect(devices.map(device => [device.serialNumber, device.displayReading, device.cloudEnabled])).toEqual([
    [example.sn, "24.0", true],
    ["002", undefined, false],
  ]);
});

it("Discovery ignores packets that are not from a Terneo device.", async () => {
  const { ready } = useLoopback();
  const result = discoverDevices({ durationMs: 300 });
  await send(await ready, ["", "not JSON", "null", [], { hw: "ax" }, { sn: " " }, { sn: 1 }]);
  vi.advanceTimersByTime(300);
  expect(await result).toEqual([]);
});

it("Discovery keeps incorrect optional fields only in raw.", async () => {
  const { ready } = useLoopback();
  const result = discoverDevices({ durationMs: 300 });
  const packet = { sn: "001", hw: 1, cloud: "yes", connection: null, wifi: "weak", display: 23 };
  await send(await ready, [packet, { ...packet, sn: "002", wifi: -71 }, { sn: "003", wifi: "9".repeat(400) }]);
  vi.advanceTimersByTime(300);
  expect(await result).toEqual([
    { serialNumber: "001", baseUrl: "http://127.0.0.1", raw: packet },
    { serialNumber: "002", baseUrl: "http://127.0.0.1", raw: { ...packet, sn: "002", wifi: -71 } },
    { serialNumber: "003", baseUrl: "http://127.0.0.1", raw: { sn: "003", wifi: "9".repeat(400) } },
  ]);
});

it("A caller can cancel discovery.", async () => {
  const { ready } = useLoopback();
  const controller = new AbortController();
  const reason = new Error("The caller canceled discovery.");
  const add = vi.spyOn(controller.signal, "addEventListener");
  const remove = vi.spyOn(controller.signal, "removeEventListener");
  const result = discoverDevices({ signal: controller.signal });
  const closed = once(await ready, "close");
  controller.abort(reason);
  await expect(result).rejects.toBe(reason);
  await closed;
  expect(vi.getTimerCount()).toBe(0);
  expect(remove).toHaveBeenCalledWith("abort", add.mock.calls[0]?.[1]);
});

it("Discovery does not open the port after the caller cancels the operation.", async () => {
  const { spy } = useLoopback();
  const reason = new Error("The caller canceled discovery.");
  await expect(discoverDevices({ signal: AbortSignal.abort(reason) })).rejects.toBe(reason);
  expect(spy).not.toHaveBeenCalled();
});

it("Discovery gives the error when it cannot open the port.", async () => {
  const error = new Error("The port is not available.");
  vi.spyOn(Socket.prototype, "bind").mockImplementationOnce(function (this: Socket) {
    queueMicrotask(() => this.emit("error", error));
    return this;
  });
  const close = vi.spyOn(Socket.prototype, "close");
  await expect(discoverDevices()).rejects.toBe(error);
  expect(close).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

it.each([0, -1, 1.5, Number.NaN, 2_147_483_648])("Discovery rejects a duration of %s milliseconds.", async durationMs => {
  await expect(discoverDevices({ durationMs })).rejects.toBeInstanceOf(RangeError);
});

it("A caller can cancel discovery before the port opens.", async () => {
  useLoopback();
  const close = vi.spyOn(Socket.prototype, "close");
  const controller = new AbortController();
  const reason = new Error("The caller canceled discovery.");
  const result = discoverDevices({ signal: controller.signal });
  controller.abort(reason);
  await expect(result).rejects.toBe(reason);
  expect(close).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

it("Discovery stops after 30 seconds if the caller sets no duration.", async () => {
  const { ready } = useLoopback();
  const result = discoverDevices();
  await ready;
  vi.advanceTimersByTime(29_999);
  expect(vi.getTimerCount()).toBe(1);
  vi.advanceTimersByTime(1);
  expect(await result).toEqual([]);
});

it("Two discovery operations can use the same port.", async () => {
  const first = useLoopback();
  const firstResult = discoverDevices({ durationMs: 300 });
  const { port } = (await first.ready).address();
  vi.restoreAllMocks();
  const second = useLoopback(port);
  const secondResult = discoverDevices({ durationMs: 300 });
  await Promise.race([second.ready, secondResult]);
  vi.advanceTimersByTime(300);
  expect(await Promise.all([firstResult, secondResult])).toEqual([[], []]);
});

it("Discovery ignores a packet of more than 1024 bytes.", async () => {
  const { ready } = useLoopback();
  const result = discoverDevices({ durationMs: 300 });
  const accepted = JSON.stringify({ sn: "001" }).padEnd(1024);
  await send(await ready, [accepted, JSON.stringify({ sn: "002" }).padEnd(1025)]);
  vi.advanceTimersByTime(300);
  expect((await result).map(device => device.serialNumber)).toEqual(["001"]);
});

it("Discovery keeps a maximum of 1000 devices and continues to update them.", async () => {
  const { ready } = useLoopback();
  const result = discoverDevices({ durationMs: 300 });
  const packets = Array.from({ length: 1001 }, (_, index) => ({ sn: String(index) }));
  await send(await ready, [...packets, { sn: "0", display: "24.0" }]);
  vi.advanceTimersByTime(300);
  const devices = await result;
  expect(devices).toHaveLength(1000);
  expect(devices[0]?.displayReading).toBe("24.0");
  expect(devices.some(device => device.serialNumber === "1000")).toBe(false);
});

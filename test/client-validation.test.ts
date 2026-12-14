import { afterEach, expect, it, vi } from "vitest";
import { TerneoClient, TerneoProtocolError } from "../src/index.js";

const baseUrl = "http://device.test";
const serialNumber = "001";

afterEach(() => {
  vi.restoreAllMocks();
});

it("The client rejects a blank serial number.", () => {
  expect(() => new TerneoClient({ baseUrl, serialNumber: " " })).toThrow(TypeError);
});

it("The client rejects a clock response without a serial number.", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json({ time: "30" }));
  await expect(new TerneoClient({ baseUrl }).getTime()).rejects.toBeInstanceOf(TerneoProtocolError);
});

it("The client rejects a schedule response without the schedule data.", async () => {
  const fetch = vi.spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json({ sn: serialNumber, par: [] }))
    .mockResolvedValueOnce(Response.json({ sn: serialNumber }));
  const client = new TerneoClient({ baseUrl, serialNumber });

  await expect(client.setScheduleDay("monday", [{ minuteOfDay: 0, temperatureCelsius: 19 }]))
    .rejects.toBeInstanceOf(TerneoProtocolError);
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("The client keeps a copy of the key bytes.", async () => {
  const key = Buffer.from("12345678901234567890", "ascii");
  const client = new TerneoClient({ baseUrl, serialNumber, totpKey: key });
  key.fill(0);
  vi.spyOn(Date, "now").mockReturnValue(30_000);
  const fetch = vi.spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json({ sn: serialNumber, time: "30" }))
    .mockResolvedValueOnce(Response.json({ sn: serialNumber, par: [] }));

  await client.resetParameters();
  expect(await new Response(fetch.mock.calls[1]?.[1]?.body).text()).toBe(JSON.stringify({
    sn: serialNumber, time: "30", auth: "094287082", cmd: 5,
  }));
});

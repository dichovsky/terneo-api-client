import { signWrite } from "./auth.js";
import { TerneoBlockedError, TerneoHttpError, TerneoProtocolError } from "./errors.js";
import { encodeParameters, parseParameters, type ParameterChanges, type Parameters } from "./parameters.js";
import { isAcknowledgment, isRecord, parseTime, type JsonObject, type DeviceTime } from "./protocol.js";
import { encodeScheduleDay, parseSchedule, validateScheduleLimits, type Schedule, type SchedulePeriod, type Weekday } from "./schedule.js";
import { parseTelemetry, type Telemetry } from "./telemetry.js";
import { deviceDispatcher } from "./transport.js";

export interface TerneoClientOptions {
  /** The HTTP or HTTPS origin of the device. For example, `http://192.168.1.10`. */
  baseUrl: string | URL;
  /** Supply the serial number to change device settings. The client compares this number with each serial number in a device response. */
  serialNumber?: string;
  /** Use a Base32 key or the key bytes for authentication with firmware version 2.4 or higher. */
  totpKey?: string | Uint8Array;
  /** The time limit for one operation, in milliseconds. The default is 5000. */
  timeoutMs?: number;
}

export interface RequestOptions {
  signal?: AbortSignal;
}

function isDayEcho(raw: unknown, requested: Record<string, unknown>): boolean {
  if (!isRecord(raw) || !isRecord(raw.tt)) return false;
  const days = Object.keys(raw.tt);
  const day = days[0];
  return days.length === 1 && day !== undefined && Object.hasOwn(requested, day) && Array.isArray(raw.tt[day]);
}

export class TerneoClient {
  readonly #endpoint: URL;
  readonly #timeoutMs: number;
  readonly #serialNumber: string | undefined;
  readonly #key: string | Uint8Array | undefined;
  #previousMutation: Promise<void> = Promise.resolve();

  constructor({ baseUrl, timeoutMs = 5000, serialNumber, totpKey }: TerneoClientOptions) {
    const url = new URL(baseUrl);
    if (!["http:", "https:"].includes(url.protocol) || url.href !== url.origin + "/") {
      throw new TypeError("Use an HTTP or HTTPS origin for baseUrl. For example, http://192.168.1.10");
    }
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2_147_483_647) {
      throw new RangeError("Set timeoutMs to an integer from 1 to 2147483647.");
    }
    if (serialNumber !== undefined && (typeof serialNumber !== "string" || !serialNumber.trim())) {
      throw new TypeError("Set serialNumber to a string that contains a character other than whitespace.");
    }
    this.#endpoint = new URL("/api.cgi", url);
    this.#timeoutMs = timeoutMs;
    this.#serialNumber = serialNumber;
    this.#key = totpKey instanceof Uint8Array ? new Uint8Array(totpKey) : totpKey;
  }

  async getParameters(options: RequestOptions = {}): Promise<Parameters> {
    return parseParameters(await this.#post({ cmd: 1 }, this.#signal(options)));
  }

  async getSchedule(options: RequestOptions = {}): Promise<Schedule> {
    return parseSchedule(await this.#post({ cmd: 2 }, this.#signal(options)));
  }

  async getTime(options: RequestOptions = {}): Promise<DeviceTime> {
    return parseTime(await this.#post({ cmd: 3 }, this.#signal(options)));
  }

  async getTelemetry(options: RequestOptions = {}): Promise<Telemetry> {
    return parseTelemetry(await this.#post({ cmd: 4 }, this.#signal(options)));
  }

  async setParameters(changes: ParameterChanges, options: RequestOptions = {}): Promise<Parameters> {
    const expected = { ...changes };
    const par = encodeParameters(expected);
    return this.#mutate(options, async (sn, signal) => {
      const raw = await this.#write(sn, { par }, signal);
      const state = parseParameters(isAcknowledgment(raw) ? await this.#post({ cmd: 1 }, signal) : raw);
      for (const key of Object.keys(expected) as (keyof ParameterChanges)[]) {
        if (state[key] !== expected[key]) {
          throw new TerneoProtocolError(`The device response does not contain the specified value for ${key}.`);
        }
      }
      return state;
    });
  }

  async setScheduleDay(day: Weekday, periods: readonly SchedulePeriod[], options: RequestOptions = {}): Promise<Schedule> {
    const tt = encodeScheduleDay(day, periods);
    const expected = periods.map(({ minuteOfDay, temperatureCelsius }) => ({ minuteOfDay, temperatureCelsius }));
    return this.#mutate(options, async (sn, signal) => {
      const parameters = parseParameters(await this.#post({ cmd: 1 }, signal));
      validateScheduleLimits(expected, parameters);
      const raw = await this.#write(sn, { tt }, signal);
      const needsWeek = isAcknowledgment(raw) || isDayEcho(raw, tt);
      const state = parseSchedule(needsWeek ? await this.#post({ cmd: 2 }, signal) : raw);
      const actual = state.days[day];
      const matches = actual.length === expected.length && actual.every((period, i) => {
        const other = expected[i];
        return period.minuteOfDay === other?.minuteOfDay && period.temperatureCelsius === other.temperatureCelsius;
      });
      if (!matches) throw new TerneoProtocolError("The device response does not contain the specified periods for this day.");
      return state;
    });
  }

  async resetParameters(options: RequestOptions = {}): Promise<Parameters> {
    return this.#mutate(options, async (sn, signal) => {
      const raw = await this.#write(sn, { cmd: 5 }, signal);
      const needsRead = isAcknowledgment(raw) && !(isRecord(raw) && "par" in raw);
      return parseParameters(needsRead ? await this.#post({ cmd: 1 }, signal) : raw);
    });
  }

  async resetSchedule(options: RequestOptions = {}): Promise<Schedule> {
    return this.#mutate(options, async (sn, signal) => {
      const raw = await this.#write(sn, { cmd: 6 }, signal);
      const needsRead = isAcknowledgment(raw) && !(isRecord(raw) && "tt" in raw);
      return parseSchedule(needsRead ? await this.#post({ cmd: 2 }, signal) : raw);
    });
  }

  #signal({ signal }: RequestOptions): AbortSignal {
    const timeout = AbortSignal.timeout(this.#timeoutMs);
    return signal ? AbortSignal.any([signal, timeout]) : timeout;
  }

  async #mutate<T>(options: RequestOptions, perform: (sn: string, signal: AbortSignal) => Promise<T>): Promise<T> {
    const sn = this.#serialNumber;
    if (sn === undefined) throw new TypeError("Supply serialNumber to change device settings.");
    const signal = this.#signal(options);
    signal.throwIfAborted();

    // Complete the check of this change before the next request can change the same value.
    const result = this.#previousMutation.then(() => {
      signal.throwIfAborted();
      return perform(sn, signal);
    });
    this.#previousMutation = result.then(() => {}, () => {});

    // A caller can cancel a request in the queue. Other requests keep their sequence.
    const cancelled = Promise.withResolvers<never>();
    const onAbort = () => cancelled.reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
    try {
      return await Promise.race([result, cancelled.promise]);
    } finally {
      signal.removeEventListener("abort", onAbort);
    }
  }

  async #write(sn: string, data: JsonObject, signal: AbortSignal): Promise<unknown> {
    if (this.#key === undefined) return this.#post({ sn, ...data }, signal);
    const clock = parseTime(await this.#post({ cmd: 3 }, signal));
    const signature = signWrite(this.#key, clock.secondsSince2000);
    return this.#post({ sn, ...signature, ...data }, signal);
  }

  async #post(body: JsonObject, signal: AbortSignal): Promise<unknown> {
    const bytes = Buffer.from(JSON.stringify(body));
    const response = await fetch(this.#endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      // A stream prevents fetch from sending the write again after HTTP status 421.
      body: ReadableStream.from([bytes]),
      duplex: "half",
      dispatcher: deviceDispatcher(this.#endpoint, bytes.byteLength),
      redirect: "manual",
      signal,
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new TerneoHttpError(response.status);
    }
    const content = await response.text();
    if (!content.trim()) {
      if ("sn" in body) return undefined;
      throw new TerneoProtocolError(`The device sent an empty response to read command ${body.cmd}.`);
    }

    let data: unknown;
    try {
      data = JSON.parse(content);
    } catch (cause) {
      throw new TerneoProtocolError("The device sent incorrect JSON.", { cause });
    }
    if (isRecord(data)) {
      if (data.success === "block") throw new TerneoBlockedError();
      if ("success" in data && !isAcknowledgment(data)) throw new TerneoProtocolError("The device rejected the request.");
      if (this.#serialNumber !== undefined && "sn" in data && data.sn !== this.#serialNumber) {
        throw new TerneoProtocolError("The device sent a serial number that is different from serialNumber.");
      }
    }
    return data;
  }
}

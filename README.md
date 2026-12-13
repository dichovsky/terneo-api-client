# terneo-api-client

This Node.js 26.x client reads and controls a Terneo Wi-Fi thermostat on a local area network (LAN). The client uses the device address and the Node.js `fetch` function. The package contains ES modules and TypeScript declarations. It has no runtime dependencies. [Terneo LAN protocol](https://terneo-api.readthedocs.io/intro.html)

## Read the telemetry

1. Install Node.js 26.x.
2. In the repository directory, use `npm ci` to install the development dependencies.
3. Use `npm run build` to build the package.
4. In the example, replace the address with the origin of your device.
5. Start the example as an ES module in the repository directory.

```js
import { TerneoClient } from "terneo-api-client";

const client = new TerneoClient({ baseUrl: "http://192.168.1.42" });
const telemetry = await client.getTelemetry();

console.log(telemetry.serialNumber, telemetry.floorTemperatureCelsius);
console.log(telemetry.mode, telemetry.loadOn);
```

The available sensors and settings are different on some models. If the device does not supply a value, the related field has the value `undefined`. Each read gives the device serial number. The `raw` field contains the full device response as a JSON object. For example, if `telemetry.raw["t.1"]` is `"416"`, then `telemetry.floorTemperatureCelsius` is `26`. [Telemetry fields](https://terneo-api.readthedocs.io/telemetry.html)

## Client methods

| Method | Result |
| --- | --- |
| `getTelemetry()` | The available temperatures, relay state, modes, faults, and Wi-Fi signal strength |
| `getParameters()` | Device settings and limits, with a name for each known parameter |
| `getSchedule()` | The weekly schedule, from `days.monday` through `days.sunday` |
| `getTime()` | The device time in `secondsSince2000`, for firmware version 2.4 or higher |
| `setParameters(changes)` | The parameter values after the client makes sure that the device has the specified settings |
| `setScheduleDay(day, periods)` | The weekly schedule after the client makes sure that the specified day has the correct periods |
| `resetParameters()` | The device settings after a parameter reset |
| `resetSchedule()` | The weekly schedule after a schedule reset |

The `mode` parameter selects schedule control or manual control. The `mode` telemetry field can also show away mode or temporary mode. An editor with TypeScript completion can show the parameter names and types. [Parameters](https://terneo-api.readthedocs.io/parameters.html) · [Commands](https://terneo-api.readthedocs.io/commands.html)

## Change the device settings

1. Set `baseUrl` to the origin of your device.
2. Set `serialNumber` to the device serial number.
3. Keep all zeros at the start of the serial number.
4. For a device with a LAN lock and firmware version 2.4 or higher, supply its TOTP key.

The key can be a Base32 string or a byte array. If the LAN lock is off, the device accepts a write with only the serial number. Terneo gives instructions to get the key. [Authentication](https://terneo-api.readthedocs.io/safety.html) · [Device key](https://terneo-api.readthedocs.io/keyGet.html)

This example sets the manual floor temperature to 24 °C. It also replaces the schedule for Wednesday.

```js
import { TerneoClient } from "terneo-api-client";

const client = new TerneoClient({
  baseUrl: "http://192.168.1.42",
  serialNumber: "00001234", // Use the serial number on your device.
  totpKey: process.env.TERNEO_TOTP_KEY,
});

await client.setParameters({ mode: "manual", manualFloorTemperatureCelsius: 24 });

await client.setScheduleDay("wednesday", [
  { minuteOfDay: 480, temperatureCelsius: 23.5 },
  { minuteOfDay: 1320, temperatureCelsius: 19 },
]);
```

A schedule write changes one day. The client does a check of the minutes and the temperature precision. It also uses the period limit and the temperature limits that the device supplies for floor or air control. The firmware can have other limits. For example, the air temperature range for firmware 2.3 is 5 °C to 35 °C. [Schedule](https://terneo-api.readthedocs.io/schedule.html)

The client compares the specified values with the device response. If a write gives an empty response or a known acknowledgment, the client reads the values from the device. If the response contains only the changed day, the client reads the full week. One client completes the check before it sends the next write.

The connection can close after the device receives a write. If this occurs, read the device settings before you send the write again.

## Time limit and errors

The time limit for an operation is 5,000 milliseconds unless you set `timeoutMs`. This limit includes time in the queue, authentication, and the last read. To cancel an operation, supply an `AbortSignal` in `{ signal }` as the last argument.

| Error | Cause |
| --- | --- |
| `TerneoHttpError` | The device gave an HTTP error. The `error.status` field contains the status code. |
| `TerneoBlockedError` | The device lock prevented the operation. The LAN lock and the cloud lock together prevent all changes through the network. |
| `TerneoProtocolError` | The response had an incorrect format, a different serial number, or an incorrect value after a write. |
| `TypeError` or `RangeError` | The client received incorrect input. If the connection closes, `fetch` can also give a `TypeError`. |
| `TimeoutError` or the abort reason from the caller | The time limit stopped the operation, or the caller canceled it. |

## Authentication tests

The client reads the device clock before each write that uses a key. The client calculates a nine-digit token with HMAC-SHA1 and a counter that changes at 30-second intervals in Unix time. The tests use RFC test vectors and a local HTTP server. The Terneo examples do not give a key with its related test token.

The client read telemetry, parameters, schedules, and device time from RZX and SX thermostats. The RZX test used a signed write for the current display brightness. The device had an active LAN lock. The write completed without an error. A second read gave the same brightness. [Authentication tests and sources](.scratch/terneo-client/issues/04-authentication.md)

## Development

1. Install the development dependencies with `npm ci`.
2. Use `npm run check` to do all package checks.

The package checks include oxlint, TypeScript, Vitest with coverage, and the package build. The Husky pre-commit hook does the same checks. Use `npm run test:watch` to start Vitest in watch mode.

Use `npm run test:coverage` for the coverage report. The report gives the totals for statements, branches, functions, and lines in the client source files. Each total must be more than 98%.

All technical text in the repository must use ASD-STE100 Simplified Technical English, Issue 9. This includes documentation, comments, test descriptions, and error messages. [Writing standard](https://www.asd-ste100.org/about_STE.html) · [Glossary](GLOSSARY.md)

The plan and decision records give the requirements for the client. [Implementation plan](.scratch/terneo-client/spec.md) · [Wayfinder map](.scratch/terneo-client/map.md)

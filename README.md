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

## Find the devices

`discoverDevices()` finds the devices on the LAN. Each device sends a broadcast packet to UDP port 23500 several times each minute. The function only receives packets. [Device search](https://terneo-api.readthedocs.io/broadcast.html)

```js
import { discoverDevices, TerneoClient } from "terneo-api-client";

for (const { baseUrl, serialNumber } of await discoverDevices()) {
  const client = new TerneoClient({ baseUrl, serialNumber });
  console.log(serialNumber, (await client.getTelemetry()).floorTemperatureCelsius);
}
```

The function receives packets for 30,000 milliseconds unless you set `durationMs`. It then gives one result for each serial number. To cancel the operation, supply an `AbortSignal` in `signal`. The computer must be on the same network segment as the devices, and its firewall must permit the packets.

The packets have no authentication. A different computer on the LAN can send a packet with the serial number of your device. Thus, a correct serial number does not show that the address is correct. Before you use a result to change a device, compare `baseUrl` with the device address in your router.

The function ignores packets of more than 1,024 bytes. It gives a maximum of 1,000 devices. The `displayReading` field contains the text on the device display. This text is not always a number.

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

A schedule write changes one day. The client does a check of the minutes and the temperature precision. It also uses the period limit and the temperature limits that the device supplies for floor or air control. For air control, the client uses 5 °C if the lower limit is missing and 35 °C if the upper limit is missing. These are the limits for firmware 2.3. [Schedule](https://terneo-api.readthedocs.io/schedule.html)

The client compares the specified values with the device response. If a write returns the settings or the full week, the client uses those values. If the response is empty or contains only an acknowledgment, the client reads the values from the device. If the response contains only the changed day, the client reads the full week. One client completes the check before it sends the next write.

After an acknowledgment or an empty body, `resetParameters()` reads the parameters once and `resetSchedule()` reads the weekly schedule once. If a schedule reset returns one day, the client reads the full week once. A full response completes the reset. A lock response gives a lock error. The client sends one reset request in each case. [Reset tests](https://github.com/dichovsky/terneo-api-client/blob/main/.scratch/terneo-client/issues/05-protocol-parity.md#reset-tests)

The connection can close after the device receives a write. If this occurs, read the device settings before you send the write again.

## Time limit and errors

For the length header, some firmware accepts only the spelling `Content-Length`. Each built-in fetch request uses a dispatcher that sends this header with the size of the JSON body in bytes. An empty response to a read gives a protocol error with the command number. [Device measurements](https://github.com/dichovsky/terneo-api-client/blob/main/.scratch/terneo-client/issues/06-empty-response.md)

The time limit for an operation is 5,000 milliseconds unless you set `timeoutMs`. This limit includes time in the queue, authentication, and the last read. To cancel an operation, supply an `AbortSignal` in `{ signal }` as the last argument.

| Error | Cause |
| --- | --- |
| `TerneoHttpError` | The device gave an HTTP error. The `error.status` field contains the status code. |
| `TerneoBlockedError` | The device lock prevented the operation. The LAN lock and the cloud lock together prevent all changes through the network. |
| `TerneoProtocolError` | The response had an incorrect format, a different serial number, or an incorrect value after a write. |
| `TypeError` or `RangeError` | The client received incorrect input. If the connection closes, `fetch` can also give a `TypeError`. |
| `TimeoutError` or the abort reason from the caller | The time limit stopped the operation, or the caller canceled it. |

## Device tests

The client reads the device clock before each write that uses a key. The client calculates a nine-digit token with HMAC-SHA1 and a counter that changes at 30-second intervals in Unix time. The tests use RFC test vectors and a local HTTP server. The Terneo examples do not give a key with its related test token.

On December 14, 2026, the built package read telemetry, parameters, the weekly schedule, and device time directly from one thermostat on Node.js 26.15.0. Each read returned a serial number and raw data. This test used only reads. [Direct device test](https://github.com/dichovsky/terneo-api-client/blob/main/.scratch/terneo-client/issues/06-empty-response.md#direct-test-of-the-built-package)

An earlier test recorded on December 13, 2026, used a signed write on an RZX thermostat with an active LAN lock. A second read gave the same display brightness. [Earlier authentication test](https://github.com/dichovsky/terneo-api-client/blob/main/.scratch/terneo-client/issues/04-authentication.md#physical-test)

## Development

1. Install the development dependencies with `npm ci`.
2. Use `npm run check` to do all package checks.

The package checks include oxlint, TypeScript, Vitest with coverage, and the package build. The Husky pre-commit hook does the same checks. GitHub Actions does them for each pull request and for each push to `main`. Use `npm run test:watch` to start Vitest in watch mode.

Use `npm run test:coverage` for the coverage report. The report gives the totals for statements, branches, functions, and lines in the client source files. Each total must be more than 98%.

All technical text in the repository must use ASD-STE100 Simplified Technical English, Issue 9. This includes documentation, comments, test descriptions, and error messages. [Writing standard](https://www.asd-ste100.org/about_STE.html) · [Glossary](https://github.com/dichovsky/terneo-api-client/blob/main/GLOSSARY.md)

The plan and decision records give the requirements for the client. [Implementation plan](https://github.com/dichovsky/terneo-api-client/blob/main/.scratch/terneo-client/spec.md) · [Wayfinder map](https://github.com/dichovsky/terneo-api-client/blob/main/.scratch/terneo-client/map.md)

### Use Crew for development

Open a terminal in the repository. Run these commands with Node.js 26.

```sh
npm install --global @dichovsky/crew@0.1.1
crew init
crew setup claude-code --project
crew setup codex-cli --project
crew setup antigravity-cli --project
crew doctor
```

Open one terminal in the repository for each role. Start the application for that role. Enter the command in the last column. [Team configuration](https://github.com/dichovsky/terneo-api-client/blob/main/.crew/teams/dev.yaml) · [Crew instructions](https://github.com/dichovsky/crew)

| Role | Application | Command in the application |
| --- | --- | --- |
| Manager | `claude` | `/crew manager manager` |
| Worker | `codex` | `$crew worker worker` |
| Inspector | `agy` | `/crew inspector inspector` |

Run `crew agents` in a shell to check that all three agents joined. Give the development task to the manager in Claude. The manager assigns the task to the worker and selects the inspector for review.

For this team, check for messages with `crew pending`. When a message is ready, ask the agent in that terminal to run `crew receive <id>`. Use the ID from `crew agents`. Each agent can leave the team with `crew leave <id>` before you close its terminal.

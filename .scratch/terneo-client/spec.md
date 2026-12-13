# Implementation plan for the Terneo LAN client

## Requirements

Use Node.js 26.x for development, tests, and the package. Use TypeScript 7 and the built-in `fetch` function. Use Vitest for tests, oxlint for static analysis, and Husky for the Git pre-commit hook.

The client controls one Terneo thermostat at a known network address. The local HTTP protocol applies to firmware 2.3 through 2.5. Firmware 2.3 permits read operations and write operations on an unlocked device. To read the device clock or send an authenticated write request, use firmware 2.4 or higher. The caller supplies the authentication key. [Project decisions](map.md) · [Terneo protocol](https://terneo-api.readthedocs.io/intro.html)

### Rules for text

Use ASD-STE100 Issue 9 for all text that the project supplies to readers. This includes documents, plans, comments, test names, examples, messages, and package descriptions. Use the approved meaning and part of speech for each dictionary word. Use one technical term for each item. Record project terms in the glossary. [ASD-STE100 Issue 9](https://www.asd-ste100.org/assets/files/ASD-STE100_ISSUE9.pdf) · [Project glossary](../../GLOSSARY.md)

Give one instruction in each procedural sentence. Use a maximum of 20 words for a procedural sentence and 25 words for a descriptive sentence. Read each sentence to make sure that its meaning is clear. Keep the exact text of commands, API names, protocol values, and license notices.

### Test coverage

Use the V8 coverage provider for Vitest. Measure coverage for all files in `src/**/*.ts`. Include source files that the tests do not import. Calculate the total for each of the four measures in the table.

| Coverage measure | Minimum result for the package |
| --- | ---: |
| Statements | 98.01% |
| Branches | 98.01% |
| Functions | 98.01% |
| Lines | 98.01% |

Each result must be higher than 98%. If one result is 98.00% or less, the check must give an error. Use `npm run test:coverage` to see the results. The command `npm run check` does the same coverage check. [Vitest coverage settings](https://vitest.dev/config/coverage.html#coverage-thresholds)

## Device operations

| Method | Request data | Result |
| --- | --- | --- |
| `getParameters()` | `cmd: 1` | Get the named settings, the serial number, and the data from the device. Keep unknown parameter IDs. |
| `getSchedule()` | `cmd: 2` | Get the schedule for all seven days. Use minutes after midnight and degrees Celsius. |
| `getTime()` | `cmd: 3` | Get the device time in seconds since January 1, 2000. Keep the device response. |
| `getTelemetry()` | `cmd: 4` | Get the temperatures, modes, and status flags. Keep a value of zero if the device sends it. |
| `setParameters(changes)` | `sn`, optional signature, `par` | Send the changes. Make sure that the device has the requested values. |
| `setScheduleDay(day, periods)` | `sn`, optional signature, `tt` | Read the device limits. Change one day. Compare the new schedule with the specified periods. |
| `resetParameters()` | `sn`, optional signature, `cmd: 5` | Get the parameter values after the reset. |
| `resetSchedule()` | `sn`, optional signature, `cmd: 6` | Get the weekly schedule after the reset. |

## Implementation steps

1. Set the Node.js version in `.nvmrc` to 26. Set the package engine to `26.x`. Use the Node.js 26 type definitions. Build the ES module and its TypeScript declarations.
2. Send JSON requests to `/api.cgi` with the HTTP POST method. If the caller supplies a serial number, compare it with the number in the response. Use one time limit for the full operation. The time in the queue is part of this limit. A caller can cancel the operation. Reject HTTP redirects.
3. Read the device data. Calculate the temperature in degrees Celsius with the scale for each message type. Keep the data from the device in `raw`. Use integer seconds for the device clock. [Parameters](https://terneo-api.readthedocs.io/parameters.html) · [Schedule](https://terneo-api.readthedocs.io/schedule.html) · [Telemetry](https://terneo-api.readthedocs.io/telemetry.html)
4. Use the serial number in each write request. Use different requests for parameter changes and schedule changes. For a signed write, read the device clock first. Calculate the nine-digit token. Send each write request only one time. [Authentication](issues/04-authentication.md)
5. Compare the values in the device response with the specified values. If the device sends only an acknowledgment or an empty response, read the data one time. If the device sends only one day, read the full week. Complete this check before the next write operation on the same client. If the device lock prevents the change, give a lock error.
6. Use a local HTTP server for tests of all eight methods. Include tests for temperature scales, device limits, lock responses, incorrect data, timeouts, cancellation, and requests that share a queue. Include tokens with zeros at the start and tokens at the end of a 30-second interval.
7. Use the STE writing rules and dictionary to examine all project text. Use `npm run check` on Node.js 26. Install the package archive in a new project. Import the ES module. Compile a TypeScript example that uses the package.

## Verification record

On Node.js 26.15.0, all 156 tests passed. V8 measured 100% coverage for statements (288/288), branches (254/254), functions (56/56), and lines (250/250). In a copy of the project, an untested source file caused a coverage error.

The Husky pre-commit hook completed the lint check, the TypeScript check, the tests, and the build. A new project imported the ES module from the package archive. The TypeScript compiler accepted the package declarations.

Parameters 28 and 109 are read-only settings. The client rejects changes to these settings. [Parameter 28](https://github.com/my-terneo/terneo-api/issues/2) · [Parameter reference](https://terneo-api.readthedocs.io/parameters.html)

The tests use published examples and local HTTP responses. The Terneo reference gives a parameter response for firmware 2.5. [Parameter response](https://terneo-api.readthedocs.io/parameters.html) · [Authentication tests](issues/04-authentication.md)

The four read methods passed on one RZX and one SX thermostat. The serial numbers agreed with the device records. Both devices sent parameter 31 as a signed byte. The client also accepts the unsigned byte in the protocol specification. Tests cover both types. [Parameter reference](https://terneo-api.readthedocs.io/parameters.html)

The test used the client with a local HTTP relay. The relay used the system `curl` command for the connection to the device. A direct connection from Node.js on the test Mac gave `EHOSTUNREACH`. Both devices reported an active LAN lock.

The client used the key for the RZX thermostat in a signed write. It sent the current value for the display brightness. The write completed without an error. A new parameter request gave the same value. [Authentication test](issues/04-authentication.md#physical-test)

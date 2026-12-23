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

The `discoverDevices()` function is not a client method. It receives broadcast packets on UDP port 23500 and gives one result for each serial number. It sends no data. [Device discovery](issues/07-device-discovery.md)

## Implementation steps

1. Set the Node.js version in `.nvmrc` to 26. Set the package engine to `26.x`. Use the Node.js 26 type definitions. Build the ES module and its TypeScript declarations.
2. Send JSON requests to `/api.cgi` with the HTTP POST method. If the caller supplies a serial number, compare it with the number in the response. Use one time limit for the full operation. The time in the queue is part of this limit. A caller can cancel the operation. Reject HTTP redirects.
3. Read the device data. Calculate the temperature in degrees Celsius with the scale for each message type. Keep the data from the device in `raw`. Use integer seconds for the device clock. [Parameters](https://terneo-api.readthedocs.io/parameters.html) · [Schedule](https://terneo-api.readthedocs.io/schedule.html) · [Telemetry](https://terneo-api.readthedocs.io/telemetry.html)
4. Use the serial number in each write request. Use different requests for parameter changes and schedule changes. For a signed write, read the device clock first. Calculate the nine-digit token. Send each write request only one time. [Authentication](issues/04-authentication.md)
5. Compare the values in the device response with the specified values. If the device sends only an acknowledgment or an empty response, read the data one time. If the device sends only one day, read the full week. Complete this check before the next write operation on the same client. If the device lock prevents the change, give a lock error.
6. Use a local HTTP server for tests of all eight methods. Include tests for temperature scales, device limits, lock responses, incorrect data, timeouts, cancellation, and requests that share a queue. Include tokens with zeros at the start and tokens at the end of a 30-second interval.
7. Use the STE writing rules and dictionary to examine all project text. Use `npm run check` on Node.js 26. Install the package archive in a new project. Import the ES module. Compile a TypeScript example that uses the package.

## Verification record

### Crew tasks

Claude managed the first three tasks. Codex managed the one-day schedule response task. The table gives the Crew IDs and links to the results.

| Crew task ID | Scope | Worker | Reviewer | Evidence |
| --- | --- | --- | --- | --- |
| `76db5c38-ba53-4674-a491-79dea3196d6c` | Protocol comparison for eight operations, reset responses, and telemetry | Codex | agy | [Protocol comparison](issues/05-protocol-parity.md) |
| `e083979f-e35c-4a57-9f5d-1f4ca4df4502` | Empty responses, HTTP header correction, and one write per operation | Codex | agy | [Transport and device tests](issues/06-empty-response.md) |
| `1a9674ae-c861-4947-a572-1dc349934f4b` | Package installation, coverage checks, and the direct device test | Codex | agy | [Package checks](#package-checks) · [Physical tests](#physical-tests) |
| `4190d434-cb5e-47be-9f30-8258909fb73c` | Verification after a one-day schedule response | Codex | agy | [One-day responses](issues/05-protocol-parity.md#one-day-schedule-responses) |

### Package checks

On December 14, 2026, `npm run check` passed on Node.js 26.15.0. The command completed lint, TypeScript, all 234 tests, and the build. [Package scripts](../../package.json)

The second column gives coverage in the release. The third column gives coverage in a temporary copy with one additional source file. The tests did not import that file. [Coverage configuration](../../vitest.config.ts)

| Measure | Release | Copy with an untested file |
| --- | ---: | ---: |
| Statements | 100% (344/344) | 95.55% (344/360) |
| Branches | 100% (284/284) | 89.87% (284/316) |
| Functions | 100% (71/71) | 81.6% (71/87) |
| Lines | 100% (306/306) | 95.03% (306/322) |

All 234 tests also passed in the copy. Its coverage check included the 16 untested functions and gave exit code 1. All four totals were below 98.01%. [Coverage configuration](../../vitest.config.ts)

The `npm pack` command wrote the archive outside the repository. It contained nine JavaScript files, nine TypeScript declarations, `package.json`, `README.md`, `LICENSE`, and `.husky/install.mjs`. The archive inspection found only those 22 files. [Package file list](../../package.json)

In a new project, npm 12.2.3 installed the archive offline with scripts enabled. The project gave script permission to that archive. The installed package completed its `prepare` script. The installation contained zero runtime dependencies of the client. [Package configuration](../../package.json) · [Prepare script](../../.husky/install.mjs)

Node.js imported the installed ES module and constructed a `TerneoClient`. The project ran TypeScript 7.0.2 in strict mode on a consumer example. The compiler accepted all eight methods, nine exported types, and three error classes. [Public API](../../src/index.ts)

Both reset methods passed the local tests with and without a key. Each reset sent one write. An acknowledgment or an empty body caused one read. A full response or a lock response ended the operation. [Reset tests](issues/05-protocol-parity.md#reset-tests)

### Physical tests

On December 14, 2026, the project ran the built package in Ghostty with LAN access on Node.js 26.15.0. Before the correction, each of the four reads gave a `TerneoProtocolError`. After the correction, the client read telemetry, parameters, the weekly schedule, and device time directly from the same thermostat. Each result included a serial number and raw data. The project sent only reads during this test. [Direct device test](issues/06-empty-response.md#direct-test-of-the-built-package)

In the later control, default fetch gave HTTP status 200 with zero bytes. Node.js HTTP with `Content-Length` received 345 bytes of valid telemetry. The earlier measurement received 344 bytes. The project also reported successful loopback checks on Node.js 26.13.0, 26.13.1, 26.14.0, and 26.15.0. [Measurements](issues/06-empty-response.md)

An earlier test recorded on December 13, 2026, used a signed write on an RZX thermostat with an active LAN lock. A separate read gave the same display brightness. [Earlier authentication test](issues/04-authentication.md#physical-test)

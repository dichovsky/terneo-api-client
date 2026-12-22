# Protocol comparison for the eight LAN operations

Type: research
Status: resolved

## Question

Do the eight methods use the documented requests, responses, units, and limits?

## Answer

All eight methods send JSON to `/api.cgi` with HTTP POST. The table gives the request fields in the sequence that the client sends them. Each command number is an integer. Each device serial number is a string. [Introduction](https://terneo-api.readthedocs.io/intro.html)

Each write starts with `sn`. A signed write then has `time`, `auth`, and the data, in that sequence. The `time` and `auth` fields are strings. The client reads the device time with command 3. It calculates a nine-digit token with a 30-second interval and the supplied key. [Authentication](04-authentication.md) · [Safety](https://terneo-api.readthedocs.io/safety.html) · [Device key](https://terneo-api.readthedocs.io/keyGet.html)

All four writes use the same lock conditions. Firmware 2.3 accepts a LAN write only when the LAN lock is off. Firmware 2.4 and 2.5 accept authentication with the LAN lock on. The LAN lock and the cloud lock together prevent network changes. Reads use no key. All methods give a lock error for `{"success":"block"}`. If fetch gives the client a response with a status outside 200–299, the client gives an HTTP error. Incorrect response data gives a protocol error. [Safety](https://terneo-api.readthedocs.io/safety.html) · [Commands](https://terneo-api.readthedocs.io/commands.html)

| Method | Request and response | Units, limits, and firmware | Result and source |
| --- | --- | --- | --- |
| `getParameters` | Only `cmd: 1`. The response contains `sn` and `par`. Each tuple contains a numeric ID, a numeric type, and a string value. | The AX 2.3 example uses 1 °C for each setpoint unit and 0.1 °C for each hysteresis or correction unit. The client uses each field's type and limits. Unknown IDs stay in `raw`. | agrees. [Parameter table](https://terneo-api.readthedocs.io/parameters.html) |
| `getSchedule` | Only `cmd: 2`. The response contains `sn` and `tt`. The seven day keys go from `"0"` for Monday through `"6"` for Sunday. | Each day has at least one pair of integers. Time is 0–1439 minutes after midnight. Each temperature unit is 0.1 °C. The 2.3 limit is 16 periods per day. | agrees. [Schedule](https://terneo-api.readthedocs.io/schedule.html) |
| `getTime` | Only `cmd: 3`. The response contains `sn` and `time`. The example gives a decimal string. | Firmware 2.4 and 2.5 supply device time in seconds since January 1, 2000. The client accepts safe integers of zero or more. The reference gives no maximum. | agrees. [Commands](https://terneo-api.readthedocs.io/commands.html) |
| `getTelemetry` | Only `cmd: 4`. The response contains `sn` and model-specific fields. The 2.3 example gives decimal strings, including zero. | Each temperature unit is 1/16 °C. Flags use 0 or 1. Signal strength uses dBm. Mode codes include the lock state. Other fields stay in `raw`. | gap. The client accepted parameter, schedule, and time responses as telemetry. The device test found `time` with telemetry groups in the command 4 response. [Commands](https://terneo-api.readthedocs.io/commands.html) · [Telemetry](https://terneo-api.readthedocs.io/telemetry.html) |
| `setParameters` | Write fields, then `par` with the same tuples as command 1. Firmware 2.5 gives the list after the change. The client compares each requested value. | The read and write units agree. Brightness is 0–9. Parameters 28 and 109 are read-only. The reference gives no example of the response to an accepted write for 2.3 or 2.4. | agrees. [Parameters](https://terneo-api.readthedocs.io/parameters.html) · [Parameter 28](https://github.com/my-terneo/terneo-api/issues/2#issuecomment-2601687206) |
| `setScheduleDay` | Write fields, then `tt` with one day in command 2 format. The client reads the limits first. It compares the periods after the write. | Parameter 28 sets the period limit. Firmware 2.3 uses parameters 26 and 27 for floor limits and 5–35 °C for air. The client uses the limits that the device supplies. | agrees. The reference gives no example of the response to an accepted write. The client accepts a full week. If the response contains only one day, an acknowledgment, or an empty body, the client reads the full week. [Schedule](https://terneo-api.readthedocs.io/schedule.html) |
| `resetParameters` | Write fields, then `cmd: 5`. The reference shows `sn` and `par` as for command 1, or a lock response. | The response uses the same units and type limits as command 1. Firmware 2.3–2.5 uses the write lock conditions. | gap. After an acknowledgment or empty body, the client now sends command 1 one time, as specified in step 5. [Commands](https://terneo-api.readthedocs.io/commands.html) · [Implementation steps](../spec.md#implementation-steps) |
| `resetSchedule` | Write fields, then `cmd: 6`. The reference shows `sn` and the full `tt` week as for command 2, or a lock response. | The response uses the same units and period limits as command 2. Firmware 2.3–2.5 uses the write lock conditions. | gap. After an acknowledgment or empty body, the client now sends command 2 one time, as specified in step 5. [Commands](https://terneo-api.readthedocs.io/commands.html) · [Implementation steps](../spec.md#implementation-steps) |

## Telemetry tests

Three local HTTP tests sent the response for command 1, 2, or 3 to a telemetry request. Before the correction, the client accepted all three incorrect responses. The client now gives a protocol error for these responses. The client keeps unknown telemetry fields in `raw`. [Telemetry tests](../../../test/telemetry.test.ts)

On December 14, 2026, the project used command 4 to read telemetry from a physical thermostat. The response included `time`, `t.0`, `t.2`, `m.0`, and `f.0`. A regression test shows that the client keeps `time` in `raw` when the response contains telemetry groups. A device time response without telemetry groups gives a protocol error. [Command examples](https://terneo-api.readthedocs.io/commands.html) · [Telemetry tests](../../../test/telemetry.test.ts)

## Reset tests

Eight local HTTP tests showed the two reset gaps. Before the correction, an acknowledgment or an empty body caused a protocol error with or without a key. These reset responses on physical devices are **not confirmed**. The official examples show full data or a lock response. [Commands](https://terneo-api.readthedocs.io/commands.html)

The tests now count each request. When the device sends full data, the client uses that data, including data with a success field. A lock gives a lock error. Before a signed reset, the client reads the device time. In each test, the client sends one reset. [Client tests](../../../test/client.test.ts)

## One-day schedule responses

A local HTTP server sent a schedule response with one weekday and an extra field. After a write for that weekday, the client read the full week once. It compared the periods for that day with the requested periods.

After a reset, the client also read the full week when the server returned one weekday. A one-day response can contain only `tt`. The client checks the serial number in the full week. In each test, the server received one write. The Terneo examples for a schedule reset show a full week or a lock response. [Commands](https://terneo-api.readthedocs.io/commands.html) · [Client tests](../../../test/client.test.ts)

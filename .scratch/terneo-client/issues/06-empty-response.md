# Empty HTTP response from a device

Type: research
Status: resolved

## Question

Why did the original Node.js client receive HTTP status 200 with an empty body?

## Device measurements

On December 14, 2026, the project used command 4 to read telemetry from one physical thermostat. The test report gives no device model or firmware version.

| Request to the physical device | HTTP status | Response body |
| --- | ---: | --- |
| Node.js built-in fetch with its default dispatcher | 200 | 0 bytes |
| Node.js HTTP request with `Content-Length` | 200 | 344 bytes of valid telemetry JSON |
| Node.js HTTP request with `content-length` | 200 | 0 bytes |

The project compared the two header names in two tests. In both tests, `Content-Length` gave JSON and `content-length` gave zero bytes. The device also accepted a lowercase `host` header and a keep-alive connection. On this device, the spelling of the length header caused the difference in the response.

## Local measurements before the correction

The loopback tests used Node.js 26.15.0 with Undici 8.14.1 on macOS 27.2.1, arm64. A TCP server recorded the request bytes. It sent JSON only for the header name `Content-Length`.

| Fetch input | Length header supplied by the caller | Header on the connection | Result |
| --- | --- | --- | --- |
| String body with a plain headers object | None, title case, lowercase | `content-length: 9` for all three inputs | 200, 0 bytes |
| String body with a `Headers` object | Title case, lowercase | `content-length: 9` for both inputs | 200, 0 bytes |
| String body with header pairs | Title case | `content-length: 9` | 200, 0 bytes |
| A `Request` with a string body | Title case, none | `content-length: 9` for both inputs | 200, 0 bytes |
| `Uint8Array` body | None, title case | `content-length: 9` for both inputs | 200, 0 bytes |
| `Blob` body | None, title case | `content-length: 9` for both inputs | 200, 0 bytes |

All 12 requests sent the bytes in this example. The host value identifies the local test server. Each request line and header line has a CRLF at its end. A blank line comes before the nine body bytes.

```http
POST /api.cgi HTTP/1.1
host: <local test server>
connection: keep-alive
Content-Type: application/json
Accept: application/json
accept-language: *
sec-fetch-mode: cors
user-agent: node
accept-encoding: gzip, deflate
content-length: 9

{"cmd":3}
```

A second TCP test used the same request with different responses. Every response had HTTP status 200.

| Response from the local server | Body bytes received by fetch |
| --- | ---: |
| Close-delimited JSON, body and connection end in one server write | 13 |
| Close-delimited JSON, headers and body in separate server writes | 13 |
| Content-Length header, body and connection end in one server write | 13 |
| Connection reset 30 ms after the body, with or without a length | 13 for both responses |
| Mixed-case response headers with a tab after the colon | 13 |
| Empty body, with or without a Content-Length header set to zero | 0 for both responses |

## Correction

For each request, the client gives built-in fetch a dispatcher. The dispatcher uses the Node.js HTTP or HTTPS module to send the header name `Content-Length`. Its value is the number of UTF-8 bytes in the JSON body. Fetch reads the response. The abort signal can stop the operation. [Node.js custom dispatcher](https://nodejs.org/api/globals.html#custom-dispatcher) · [Dispatcher callbacks](https://raw.githubusercontent.com/nodejs/undici/v8.0.0/docs/docs/api/Dispatcher.md)

The client supplies the body as a stream. In a local test, the original client sent a second reset after HTTP status 421. After the correction, the client sent one reset and gave an HTTP error for status 421. A redirect also gives an HTTP error. [Transport tests](../../../test/transport.test.ts) · [HTTP status tests](../../../test/telemetry.test.ts)

An empty read response gives a protocol error with the command number. An empty write response causes one read of the device state. Tests count the requests for parameter writes, schedule writes, and both resets, with and without a key. [Client tests](../../../test/client.test.ts)

The corrected client read telemetry from the case-sensitive TCP server. A write containing a non-ASCII character had the correct byte count. The client closed the connection in two cancellation tests. One test canceled the request before the response headers arrived. The other canceled it during the response body. The time limit also stopped an incomplete response. The HTTPS test detected a TLS handshake before the request. The client rejected the plaintext HTTP response. [Transport tests](../../../test/transport.test.ts) · [Time limit test](../../../test/telemetry.test.ts)

## Direct test of the built package

On December 14, 2026, the project used the built package from a Ghostty session with LAN access. The test used Node.js 26.15.0. The client connected directly to the same thermostat for all four reads. Before the correction, each read gave a `TerneoProtocolError`.

| Public method | Direct result after the correction |
| --- | --- |
| `getTelemetry()` | Telemetry, a serial number, and `raw`. |
| `getParameters()` | Parameters, a serial number, and `raw`. |
| `getSchedule()` | The weekly schedule, a serial number, and `raw`. |
| `getTime()` | Device time, a serial number, and `raw`. |

In the same test, default fetch gave HTTP status 200 with zero bytes. A separate Node.js HTTP request with `Content-Length` received 345 bytes of valid telemetry. The first device test received 344 bytes. The physical test used only reads.

The project loopback checks gave the correct results on Node.js 26.13.0, 26.13.1, 26.14.0, and 26.15.0. The project used only Node.js 26.15.0 for the physical device test.

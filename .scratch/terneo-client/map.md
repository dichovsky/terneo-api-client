# Terneo LAN client decision map

Type: wayfinder:map

## Destination

The release includes a Node.js 26.x library and an implementation plan in this repository. The library reads and controls a Terneo device at a known network address. [Implementation plan](spec.md)

## Notes

Wayfinder keeps the decision records as Markdown files in this repository. The user selected the release scope, public units, and delivery requirements during the Grilling session.

## Decisions so far

- Each client uses a supplied device address. [Release scope](issues/01-release-scope.md)
- The public fields have names. The unit for public temperatures is the degree Celsius. [Public data model](issues/02-public-data-model.md)
- The release includes the eight LAN operations and the quality requirements. [Delivery scope](issues/03-delivery.md)
- A write with authentication has a device time field and a token field. [Authentication](issues/04-authentication.md)
- Both reset methods read the device state after an acknowledgment or an empty body. [Protocol comparison](issues/05-protocol-parity.md)
- The client sends the header name `Content-Length` with the length of the JSON body in bytes. [Device measurements](issues/06-empty-response.md)
- The `discoverDevices()` function receives broadcast packets and sends no data. [Device discovery](issues/07-device-discovery.md)

## Physical tests

On December 14, 2026, the built package completed all four reads directly on one thermostat. The physical test used Node.js 26.15.0 and only read the device. [Direct device test](issues/06-empty-response.md#direct-test-of-the-built-package) · [Release checks](spec.md#verification-record)

An earlier record from December 13, 2026, gives the result of a signed brightness write and a separate read on an RZX thermostat. [Earlier authentication test](issues/04-authentication.md#physical-test)

## Out of scope

Cloud account access, MQTT, and public package distribution.

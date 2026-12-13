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

## Physical tests

The four read methods passed on RZX and SX devices. A signed write and a subsequent read passed on the RZX device. [Test results](spec.md#verification-record)

## Out of scope

Cloud account access, device discovery through UDP, MQTT, and public package distribution.

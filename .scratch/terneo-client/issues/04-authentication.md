# Authentication

Type: research
Status: resolved

## Question

Which parts of a write with authentication can the tests examine?

## Answer

The device uses a time value in seconds from January 1, 2000, and a nine-digit token. Before each write with authentication, the client gets the device time with command 3. In the write, the serial number and authentication fields come before the command or the changed data. [Authentication](https://terneo-api.readthedocs.io/safety.html) · [Device time](https://terneo-api.readthedocs.io/commands.html)

The client accepts a Base32 string or key bytes. It calculates the token with HMAC-SHA1 and a counter that changes at 30-second intervals in Unix time. RFC 6238 and the Homebridge example use this counter. The example calculates the token independently of the device timestamp. [Homebridge example](https://github.com/MxmLtv/homebridge-terneo-heatfloor/blob/master/index.js#L314-L325) · [RFC 6238](https://www.rfc-editor.org/rfc/rfc6238)

Terneo publishes a key with some characters hidden. Its example does not give a full key and its correct token for the specified time. The tests use RFC test vectors and a local HTTP server. [Terneo key example](https://terneo-api.readthedocs.io/keyGet.html)

## Physical test

The RZX thermostat reported an active LAN lock. The serial number from the device agreed with the cloud record. The client read the display brightness and the device clock. It sent a signed write for the same brightness. The write completed without a lock error. An independent read gave the same brightness. [Test connection](../spec.md#verification-record)

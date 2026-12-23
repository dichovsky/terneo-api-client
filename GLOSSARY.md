# Terneo LAN client terms

**LAN (local area network).** The network that connects the client to the Terneo device.

**Broadcast packet.** A UDP message that a device sends to all computers on its network segment.

**Discovery.** An operation that receives broadcast packets to find the devices on the LAN.

**Origin.** The protocol, host, and optional port in a device address. For example, `http://192.168.1.42` is an origin.

**Telemetry.** The values that show the current temperatures, operating modes, and status of the device.

**Parameter.** A device setting with a number. Different hardware and firmware versions can have different parameters.

**Setpoint.** The specified temperature for the device to keep.

**Schedule period.** A start time and a setpoint for one day. Each day has one or more periods.

**Device time.** The number of seconds from January 1, 2000, on the device clock.

**Read.** An operation that gets data from the device.

**Write.** An operation that changes device settings or the schedule. A reset is also a write.

**Acknowledgment.** A device response that shows receipt of a write. The client reads the device state to make sure that the change is correct.

**LAN lock.** A device setting that makes authentication necessary for a write through the LAN. When the LAN lock and the cloud lock are on together, only the device buttons can change the settings.

**TOTP (time-based one-time password).** A token that the client calculates from a secret key and a time counter. The device uses the token for authentication.

**Dispatcher.** The part of Node.js fetch that sends an HTTP request and gives fetch the response.

**Header.** A name and a value in an HTTP request or response. The `Content-Length` header gives the body length in bytes.

**Body.** The data after the headers in an HTTP request or response.

**Loopback test.** A test in which the client connects to a server at a loopback address on the same computer.

**CRLF.** The carriage return and line feed bytes at the end of an HTTP/1.1 request line or header line.

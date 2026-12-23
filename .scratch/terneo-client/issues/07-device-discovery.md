# Device discovery

Type: research
Status: resolved

## Question

How does an application find the devices on the LAN?

## Answer

Each device sends a JSON broadcast packet to UDP port 23500 several times each minute. The packet contains the serial number, hardware type, cloud setting, connection status, Wi-Fi signal strength, and display text. [Device search](https://terneo-api.readthedocs.io/broadcast.html)

The `discoverDevices()` function receives packets for a specified time. The default is 30 seconds. The function gets the device address from the source address of the packet. If a device sends more than one packet, the function keeps the last packet.

The function ignores a packet that is not JSON or has no serial number. If an optional field has an incorrect format, the function keeps it only in `raw`. The function also ignores a packet of more than 1,024 bytes. It keeps a maximum of 1,000 devices.

The packets have no authentication. A different computer can send the serial number of a device from an incorrect address. The README tells the user to compare the address with the router data before a write.

The socket shares the port with other applications on the same computer.

## Tests

The local tests send packets to a free loopback port. [Discovery tests](../../../test/discovery.test.ts)

On December 22, 2026, the built package received packets for 45 seconds on a physical LAN. It found eight devices with the hardware types `rzx` and `sx`. All packets had the six documented fields. The client then read telemetry from each device. Each telemetry response had the same serial number as the packet. One device sent display text that was not a number.

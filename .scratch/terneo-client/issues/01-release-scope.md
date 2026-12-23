# Release scope

Type: grilling
Status: resolved

## Question

Which Terneo interfaces does the first release include?

## Answer

The client connects to a Terneo device at a specified LAN address. It uses commands 1 through 6. It also writes parameter changes and the schedule for one day. The caller can supply a key for writes that use authentication. Device discovery, cloud login, and MQTT use other interfaces. A later decision added device discovery. [Device discovery](07-device-discovery.md) [Terneo LAN API](https://terneo-api.readthedocs.io/index.html)

# Public data model

Type: grilling
Status: resolved
Blocked by: 01

## Question

Which field names and temperature units does an application use?

## Answer

The public fields have names. For each temperature field, the client calculates the value in degrees Celsius. The calculation uses the units for the message type. Each read includes the full device response in the `raw` field. This field includes data from the device firmware for which the client has no field name. [Telemetry](https://terneo-api.readthedocs.io/telemetry.html) · [Schedule](https://terneo-api.readthedocs.io/schedule.html)

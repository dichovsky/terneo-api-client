import { once } from "node:events";
import { createServer, type Socket } from "node:net";
import { expect, it, onTestFinished } from "vitest";
import { TerneoClient, TerneoProtocolError } from "../src/index.js";

async function listen(onConnection: (socket: Socket) => void): Promise<string> {
  const sockets = new Set<Socket>();
  const server = createServer(socket => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    onConnection(socket);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  onTestFinished(async () => {
    const closed = once(server, "close");
    server.close();
    for (const socket of sockets) socket.destroy();
    await closed;
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("The test server must have a TCP port.");
  return `http://127.0.0.1:${address.port}`;
}

interface RequestBytes {
  headers: string;
  body: Buffer;
}

async function device(reply: (request: RequestBytes, socket: Socket) => void): Promise<string> {
  return listen(socket => {
    let bytes = Buffer.alloc(0);
    function receive(data: Buffer): void {
      bytes = Buffer.concat([bytes, data]);
      const end = bytes.indexOf("\r\n\r\n");
      if (end === -1) return;
      const headers = bytes.toString("latin1", 0, end);
      const length = Number(/^Content-Length: (\d+)$/im.exec(headers)?.[1]);
      const body = bytes.subarray(end + 4);
      if (body.length < length) return;
      socket.off("data", receive);
      reply({ headers, body }, socket);
    }
    socket.on("data", receive);
  });
}

function firmwareResponse(socket: Socket, body: string): void {
  socket.write("HTTP/1.1 200 OK\r\nConnection: close\r\n", () => {
    socket.end("\r\n" + body);
  });
}

it("The client reads telemetry when the server accepts only the spelling Content-Length for the length header.", async () => {
  const requests: RequestBytes[] = [];
  const baseUrl = await device((request, socket) => {
    requests.push(request);
    const accepted = /^Content-Length: 9$/m.test(request.headers);
    firmwareResponse(socket, accepted ? '{"sn":"test","t.1":"336"}' : "");
  });
  const telemetry = await new TerneoClient({ baseUrl }).getTelemetry();
  expect(telemetry.floorTemperatureCelsius).toBe(21);
  expect(requests).toHaveLength(1);
  expect(requests[0]?.headers.split("\r\n")[0]).toBe("POST /api.cgi HTTP/1.1");
  expect(requests[0]?.body.toString()).toBe('{"cmd":4}');
});

it("Content-Length gives the number of UTF-8 bytes in the request body.", async () => {
  const serialNumber = "test-°";
  const expected = JSON.stringify({ sn: serialNumber, par: [[23, 2, "1"]] });
  const requests: RequestBytes[] = [];
  const baseUrl = await device((request, socket) => {
    requests.push(request);
    const accepted = request.headers.split("\r\n").includes(`Content-Length: ${Buffer.byteLength(expected)}`);
    firmwareResponse(socket, accepted ? expected : "");
  });
  const state = await new TerneoClient({ baseUrl, serialNumber }).setParameters({ brightness: 1 });
  expect(state.brightness).toBe(1);
  expect(requests.map(request => request.body)).toEqual([Buffer.from(expected)]);
});

it.each(["getParameters", "getSchedule", "getTime", "getTelemetry"] as const)(
  "%s gives a protocol error that identifies an empty response.",
  async method => {
    const baseUrl = await device((_request, socket) => firmwareResponse(socket, ""));
    const result = new TerneoClient({ baseUrl })[method]();
    await expect(result).rejects.toBeInstanceOf(TerneoProtocolError);
    await expect(result).rejects.toThrow(/empty/i);
  },
);

it.each(["before the headers", "during the response body"])(
  "The caller can cancel the request %s.",
  async stage => {
    const controller = new AbortController();
    const reason = new Error("The caller canceled the request.");
    const closed = Promise.withResolvers<void>();
    const baseUrl = await device((_request, socket) => {
      socket.once("close", () => closed.resolve());
      socket.once("error", (error: NodeJS.ErrnoException) => {
        if (error.code !== "ECONNRESET") closed.reject(error);
      });
      if (stage === "before the headers") {
        controller.abort(reason);
      } else {
        socket.write('HTTP/1.1 200 OK\r\nConnection: close\r\n\r\n{"sn":', () => setImmediate(() => controller.abort(reason)));
      }
    });
    await expect(new TerneoClient({ baseUrl }).getTelemetry({ signal: controller.signal })).rejects.toBe(reason);
    await closed.promise;
  },
);

it("The client sends one reset when the server gives HTTP status 421.", async () => {
  const requests: Buffer[] = [];
  const baseUrl = await device((request, socket) => {
    requests.push(request.body);
    socket.end("HTTP/1.1 421 Misdirected Request\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
  });
  const client = new TerneoClient({ baseUrl, serialNumber: "test" });
  await expect(client.resetParameters()).rejects.toMatchObject({ status: 421 });
  expect(requests.map(body => body.toString())).toEqual(['{"sn":"test","cmd":5}']);
});

it("The client rejects a protocol change.", async () => {
  const baseUrl = await device((_request, socket) => {
    socket.write("HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n");
  });
  await expect(new TerneoClient({ baseUrl }).getTelemetry()).rejects.toMatchObject({
    cause: { message: "The device sent HTTP status 101 to change the protocol." },
  });
});

it("The client rejects a response with fewer bytes than its Content-Length header specifies.", async () => {
  const baseUrl = await device((_request, socket) => {
    socket.end('HTTP/1.1 200 OK\r\nContent-Length: 99\r\nConnection: close\r\n\r\n{"sn":');
  });
  await expect(new TerneoClient({ baseUrl }).getTelemetry()).rejects.toThrow();
});

it("The client reads a response larger than the stream buffer.", async () => {
  const extra = "x".repeat(3_000_000);
  const baseUrl = await device((_request, socket) => firmwareResponse(socket, JSON.stringify({ sn: "test", extra })));
  const telemetry = await new TerneoClient({ baseUrl }).getTelemetry();
  expect(telemetry.raw.extra).toBe(extra);
});

it("The client starts TLS before it sends an HTTPS request.", async () => {
  let firstByte: number | undefined;
  const baseUrl = await listen(socket => {
    socket.once("data", (data: Buffer) => {
      firstByte = data[0];
      socket.end("HTTP/1.1 200 OK\r\nContent-Length: 0\r\n\r\n");
    });
  });
  const endpoint = new URL(baseUrl);
  endpoint.protocol = "https:";
  await expect(new TerneoClient({ baseUrl: endpoint }).getTelemetry()).rejects.toBeInstanceOf(TypeError);
  expect(firstByte).toBe(22); // TLS handshake record.
});

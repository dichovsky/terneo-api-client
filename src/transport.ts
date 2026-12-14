import { request as requestHttp, type IncomingMessage, type OutgoingHttpHeaders } from "node:http";
import { request as requestHttps } from "node:https";
import { pipeline } from "node:stream/promises";

type Dispatcher = NonNullable<RequestInit["dispatcher"]>;
type Handler = Parameters<Dispatcher["dispatch"]>[1];

/** Fetch supplies these callbacks and an async iterable of bytes for each JSON request. */
export function deviceDispatcher(endpoint: URL, byteLength: number): Dispatcher {
  const request = endpoint.protocol === "https:" ? requestHttps : requestHttp;
  const dispatcher: Pick<Dispatcher, "dispatch"> = {
    dispatch(options, handlers) {
      const handler = handlers as Required<Handler>;
      const outgoing = request(endpoint, {
        method: options.method,
        headers: options.headers as OutgoingHttpHeaders,
      });
      outgoing.setHeader("Content-Length", byteLength);

      let response: IncomingMessage;
      const controller = {
        aborted: false,
        paused: false,
        reason: null as Error | null,
        rawHeaders: [] as string[],
        rawTrailers: [] as string[],
        abort(reason: Error) {
          this.aborted = true;
          this.reason = reason;
          outgoing.destroy(reason);
        },
        pause() {
          this.paused = true;
          response.pause();
        },
        resume() {
          this.paused = false;
          response.resume();
        },
      };

      let settled = false;
      function fail(error: Error) {
        if (!settled) {
          settled = true;
          handler.onResponseError(controller, error);
        }
      }
      outgoing.on("error", fail);
      outgoing.on("upgrade", (_incoming, socket) => {
        socket.destroy();
        fail(new Error("The device sent HTTP status 101 to change the protocol."));
      });
      outgoing.on("response", (incoming) => {
        response = incoming;
        controller.rawHeaders = incoming.rawHeaders;
        handler.onResponseStart(controller, incoming.statusCode!, incoming.headers, incoming.statusMessage);
        incoming.on("data", (chunk: Buffer) => handler.onResponseData(controller, chunk));
        incoming.on("error", fail);
        incoming.on("end", () => {
          settled = true;
          controller.rawTrailers = incoming.rawTrailers;
          handler.onResponseEnd(controller, incoming.trailers);
        });
      });
      handler.onRequestStart(controller, null);
      void pipeline(options.body as AsyncIterable<Uint8Array>, outgoing).catch(fail);
      return true;
    },
  };
  // Built-in fetch calls only dispatch() on this object.
  return dispatcher as Dispatcher;
}

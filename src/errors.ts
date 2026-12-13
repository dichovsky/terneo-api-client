export class TerneoHttpError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(`The Terneo device sent HTTP status ${status}.`);
    this.name = "TerneoHttpError";
    this.status = status;
  }
}

export class TerneoProtocolError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "TerneoProtocolError";
  }
}

export class TerneoBlockedError extends TerneoProtocolError {
  constructor() {
    super("The device blocked the request.");
    this.name = "TerneoBlockedError";
  }
}

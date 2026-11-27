// There is no sign-in: the local service (src/local/service.ts) runs every
// dispatch as the fixed local owner.

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

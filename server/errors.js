// An error whose message is safe to show to the person who made the request.
export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export const bad = message => new HttpError(400, message);

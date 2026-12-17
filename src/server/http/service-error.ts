/** A business-rule refusal, worded for the person, with the status the PL/SQL error code used to map to. */
export class ServiceError extends Error {
  constructor(
    readonly status: 400 | 403 | 404 | 409,
    message: string,
  ) {
    super(message);
  }
}

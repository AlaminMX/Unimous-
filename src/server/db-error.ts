export class DbUnavailableError extends Error {
  public code?: string;

  constructor(message: string, code?: string) {
    super(message);
    this.name = 'DbUnavailableError';
    this.code = code;
    Object.setPrototypeOf(this, DbUnavailableError.prototype);
  }
}

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: Record<string, string[]>;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    details?: Record<string, string[]>,
  ) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    Object.setPrototypeOf(this, AppError.prototype);
  }
}

export function badRequest(
  message: string,
  code = 'VALIDATION_ERROR',
  details?: Record<string, string[]>,
): AppError {
  return new AppError(400, code, message, details);
}

export function unauthorized(message = 'Authentication required', code = 'UNAUTHORIZED'): AppError {
  return new AppError(401, code, message);
}

export function forbidden(
  message = 'You do not have permission to perform this action',
  code = 'FORBIDDEN',
): AppError {
  return new AppError(403, code, message);
}

export function notFound(message = 'Resource not found', code = 'NOT_FOUND'): AppError {
  return new AppError(404, code, message);
}

export function conflict(message: string, code = 'CONFLICT'): AppError {
  return new AppError(409, code, message);
}

export function tooManyRequests(message: string, code = 'TOO_MANY_REQUESTS'): AppError {
  return new AppError(429, code, message);
}

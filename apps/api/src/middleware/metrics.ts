import type { NextFunction, Request, Response } from 'express';

let requestsTotal = 0;
let serverErrorsTotal = 0;
let clientErrorsTotal = 0;

export function metricsMiddleware(_req: Request, res: Response, next: NextFunction): void {
  requestsTotal++;
  res.on('finish', () => {
    if (res.statusCode >= 500) {
      serverErrorsTotal++;
    } else if (res.statusCode >= 400) {
      clientErrorsTotal++;
    }
  });
  next();
}

export function getHttpMetricsSnapshot() {
  return {
    requestsTotal,
    clientErrorsTotal,
    serverErrorsTotal,
  };
}

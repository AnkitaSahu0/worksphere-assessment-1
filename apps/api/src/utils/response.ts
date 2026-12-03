import type { Response } from 'express';
import type { ApiMeta } from '@worksphere/shared';

export function sendOk<T>(res: Response, data: T, statusCode = 200, meta?: ApiMeta): void {
  res.status(statusCode).json({
    data,
    ...(meta ? { meta } : {}),
    requestId: res.req.requestId,
  });
}

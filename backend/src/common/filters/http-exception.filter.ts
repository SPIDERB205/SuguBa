import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const status =
      exception instanceof HttpException ? exception.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;

    const payload =
      exception instanceof HttpException
        ? exception.getResponse()
        : {
            statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
            message: 'Une erreur interne est survenue.',
            error: 'Internal Server Error',
          };

    const normalized =
      typeof payload === 'string'
        ? { message: payload }
        : payload;

    const logContext = `HTTP ${status} ${request.method} ${request.originalUrl}`;
    if (status >= 500) {
      this.logger.error(logContext, exception instanceof Error ? exception.stack : undefined);
    } else {
      const details = normalized && typeof normalized === 'object'
        ? JSON.stringify(normalized)
        : String(normalized);
      this.logger.warn(`${logContext} — ${details}`);
    }

    response.status(status).json({
      statusCode: status,
      timestamp: new Date().toISOString(),
      path: request.url,
      ...(typeof normalized === 'object' ? normalized : { message: normalized }),
    });
  }
}

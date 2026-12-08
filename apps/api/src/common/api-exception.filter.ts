import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { Response, Request } from 'express';
import { v4 as uuidv4 } from 'uuid';

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  catch(exception: any, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const requestId = (request.headers['x-request-id'] as string) || uuidv4();
    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let code = 'INTERNAL_ERROR';
    let message = 'An unexpected internal error occurred';
    let details: Record<string, any> = {};

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const res = exception.getResponse();

      if (typeof res === 'string') {
        message = res;
      } else if (typeof res === 'object' && res !== null) {
        const anyRes = res as any;
        message = anyRes.message || anyRes.error || exception.message;
        code = anyRes.code || this.mapStatusToCode(status);
        details = anyRes.details || (Array.isArray(anyRes.issues) ? { issues: anyRes.issues } : Array.isArray(anyRes.message) ? { validationErrors: anyRes.message } : {});
      }
    } else if (exception?.code === '23505') {
      // PostgreSQL unique_violation
      status = HttpStatus.CONFLICT;
      code = 'CONFLICT';
      message = 'A duplicate record or conflicting state already exists';
      details = {};
    } else if (exception?.code === '23503') {
      // PostgreSQL foreign_key_violation
      status = HttpStatus.UNPROCESSABLE_ENTITY;
      code = 'INVALID_STATE';
      message = 'Referenced entity does not exist or violates organization scope';
      details = {};
    } else if (exception?.code === '23514') {
      // PostgreSQL check_violation
      status = HttpStatus.UNPROCESSABLE_ENTITY;
      code = 'INVALID_STATE';
      message = 'Data check constraint violated';
      details = {};
    } else if (exception?.name === 'ZodError') {
      status = HttpStatus.BAD_REQUEST;
      code = 'BAD_REQUEST';
      message = 'Request validation failed';
      details = { issues: exception.issues };
    } else {
      console.error('Unhandled server exception:', { requestId, type: exception?.constructor?.name, code: exception?.code });
      // Internal storage/SQL paths and driver details must not reach clients.
    }

    if (status === HttpStatus.PAYLOAD_TOO_LARGE && request.path.startsWith('/api/v1/vehicles') &&
        typeof message === 'string' && /file too large/i.test(message)) {
      code = 'PHOTO_TOO_LARGE';
      message = 'Foto melebihi batas 5 MB';
      details = {};
    }

    if (status === HttpStatus.TOO_MANY_REQUESTS && details?.retryAfterSeconds) {
      response.setHeader('Retry-After', String(details.retryAfterSeconds));
    }

    response.status(status).json({
      error: {
        code,
        message: Array.isArray(message) ? message.join('; ') : message,
        requestId,
        details,
      },
    });
  }

  private mapStatusToCode(status: number): string {
    switch (status) {
      case HttpStatus.BAD_REQUEST:
        return 'BAD_REQUEST';
      case HttpStatus.UNAUTHORIZED:
        return 'UNAUTHENTICATED';
      case HttpStatus.FORBIDDEN:
        return 'FORBIDDEN';
      case HttpStatus.NOT_FOUND:
        return 'NOT_FOUND';
      case HttpStatus.CONFLICT:
        return 'CONFLICT';
      case HttpStatus.UNPROCESSABLE_ENTITY:
        return 'INVALID_STATE';
      case HttpStatus.TOO_MANY_REQUESTS:
        return 'RATE_LIMITED';
      default:
        return 'INTERNAL_ERROR';
    }
  }
}


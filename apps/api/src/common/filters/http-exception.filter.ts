import { ExceptionFilter, Catch, ArgumentsHost, HttpException, HttpStatus } from '@nestjs/common';
import { Response } from 'express';

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  catch(exception: any, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();

    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;

    let errorCode = 'INTERNAL_SERVER_ERROR';
    let message = 'An unexpected error occurred';

    if (exception instanceof HttpException) {
      const resBody: any = exception.getResponse();

      if (typeof resBody === 'object' && resBody !== null) {
        // If our custom exception structure already exists (e.g. { error: { code, message } })
        if (resBody.error) {
          return response.status(status).json(resBody);
        }

        // If it is a NestJS default ValidationPipe error: { statusCode, message: [...], error: "Bad Request" }
        if (status === HttpStatus.BAD_REQUEST && Array.isArray(resBody.message)) {
          errorCode = 'VALIDATION_FAILED';
          message = resBody.message.join(', ');
        } else {
          errorCode = resBody.error || errorCode;
          message = resBody.message || message;
        }
      } else if (typeof resBody === 'string') {
        message = resBody;
      }
    } else {
      // Log unexpected system/DB crashes (but hide details from public client payload for security)
      console.error('Unhandled server exception:', exception);
    }

    return response.status(status).json({
      error: {
        code: errorCode,
        message: message,
      },
    });
  }
}

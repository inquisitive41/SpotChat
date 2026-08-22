import { Injectable, CanActivate, ExecutionContext, HttpException, HttpStatus } from '@nestjs/common';

@Injectable()
export class RateLimiterGuard implements CanActivate {
  // Simple in-memory request store: key -> timestamps of requests (in milliseconds)
  private readonly requestsMap = new Map<string, number[]>();
  
  // Configuration: 100 requests per 60 seconds
  private readonly limit = 100;
  private readonly windowMs = 60 * 1000; 

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    
    // Key by authenticated userId or client IP
    const key = request.user?.id ? `user:${request.user.id}` : `ip:${request.ip || 'unknown'}`;
    const now = Date.now();

    let timestamps = this.requestsMap.get(key) || [];

    // Filter out timestamps outside the sliding window
    timestamps = timestamps.filter((t) => now - t < this.windowMs);

    if (timestamps.length >= this.limit) {
      throw new HttpException(
        {
          error: {
            code: 'TOO_MANY_REQUESTS',
            message: 'Too many requests. Please try again later.',
          },
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    // Record this request
    timestamps.push(now);
    this.requestsMap.set(key, timestamps);

    return true;
  }
}

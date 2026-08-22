import { RateLimiterGuard } from './rate-limiter.guard.js';
import { ExecutionContext, HttpException } from '@nestjs/common';

describe('RateLimiterGuard', () => {
  let guard: RateLimiterGuard;

  beforeEach(() => {
    guard = new RateLimiterGuard();
  });

  const createMockContext = (ip: string, userId?: number): ExecutionContext => {
    const request = {
      ip,
      user: userId ? { id: userId } : null,
    };
    return {
      switchToHttp: () => ({
        getRequest: () => request,
      }),
    } as unknown as ExecutionContext;
  };

  it('should allow requests within limits', () => {
    const context = createMockContext('127.0.0.1');
    expect(guard.canActivate(context)).toBe(true);
  });

  it('should throw HttpException with HttpStatus.TOO_MANY_REQUESTS when limit exceeded', () => {
    const context = createMockContext('192.168.1.1', 10);

    // Call guard 100 times (limit is 100)
    for (let i = 0; i < 100; i++) {
      guard.canActivate(context);
    }

    // 101st call should fail and throw
    expect(() => guard.canActivate(context)).toThrow(HttpException);
  });
});

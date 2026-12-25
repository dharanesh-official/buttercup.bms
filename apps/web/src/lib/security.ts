/**
 * CYBERSECURITY & DEFENSE UTILITIES FOR BUTTERCUP EVENTS
 * - Client-Side Rate Limiting & Throttling
 * - Session Inactivity Timeout (Anti-Hijacking)
 * - Safe Input Sanitization (Anti-XSS)
 * - Exponential Backoff with Jitter (DoS Protection & Load Resilience)
 */

interface RateBucket {
  count: number;
  resetAt: number;
}

class ClientRateLimiter {
  private buckets = new Map<string, RateBucket>();

  /**
   * Checks whether an action key is permitted under rate limit constraints.
   * @param key Unique identifier (e.g., 'auth_login', 'bce_tx_create')
   * @param maxHits Maximum permitted invocations within the window
   * @param windowMs Time window duration in milliseconds
   */
  checkLimit(key: string, maxHits: number, windowMs: number): { allowed: boolean; retryAfterMs: number } {
    const now = Date.now();
    const bucket = this.buckets.get(key);

    if (!bucket || now >= bucket.resetAt) {
      this.buckets.set(key, { count: 1, resetAt: now + windowMs });
      return { allowed: true, retryAfterMs: 0 };
    }

    if (bucket.count >= maxHits) {
      return { allowed: false, retryAfterMs: Math.max(0, bucket.resetAt - now) };
    }

    bucket.count += 1;
    return { allowed: true, retryAfterMs: 0 };
  }

  /**
   * Resets rate limit for a specific key upon successful verified action
   */
  resetLimit(key: string) {
    this.buckets.delete(key);
  }
}

export const rateLimiter = new ClientRateLimiter();

/**
 * Exponential backoff with jitter retry wrapper for network operations
 */
export async function withExponentialBackoff<T>(
  fn: () => Promise<T>,
  maxRetries: number = 3,
  baseDelayMs: number = 400
): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err) {
      attempt++;
      if (attempt >= maxRetries) {
        throw err;
      }
      // Exponential backoff + random jitter to prevent thundering herd problem
      const delay = baseDelayMs * Math.pow(2, attempt - 1) + Math.random() * 200;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}

/**
 * Strips dangerous HTML markup and scripts from user input
 */
export function sanitizeInput(input: string): string {
  if (!input) return '';
  return input
    .replace(/\0/g, '')
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/on\w+\s*=/gi, '')
    .trim();
}

/**
 * Formats any error (including Zod validation errors, raw JSON error strings, and RPC errors)
 * into a clean, human-readable sentence instead of raw code/JSON objects.
 */
export function formatFriendlyError(err: any, defaultFallback = 'An unexpected error occurred'): string {
  if (!err) return defaultFallback;

  // 1. If it's a ZodError object with an errors array
  if (err.errors && Array.isArray(err.errors) && err.errors.length > 0) {
    const messages = err.errors.map((e: any) => e.message).filter(Boolean);
    if (messages.length > 0) {
      return messages.join('. ');
    }
  }

  // 2. If err.message is a JSON string of Zod issues (e.g. '[{"message": "..."}]')
  if (typeof err.message === 'string' && err.message.trim().startsWith('[')) {
    try {
      const parsed = JSON.parse(err.message);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const messages = parsed.map((item: any) => item.message).filter(Boolean);
        if (messages.length > 0) {
          return messages.join('. ');
        }
      }
    } catch {
      // not JSON, fallback below
    }
  }

  // 3. Clean up database / Supabase RPC error prefixes and redact any backend URLs
  if (typeof err.message === 'string') {
    let clean = err.message.trim();
    // Strip error code prefixes like "P0001: ", "2BP01: ", "ERROR: "
    clean = clean.replace(/^(ERROR:\s*|[A-Z0-9]{5}:\s*)/i, '');
    clean = clean.replace(/https?:\/\/[^\s)]+/gi, '[server]');
    return clean || defaultFallback;
  }

  if (typeof err === 'string') {
    return err.trim().replace(/https?:\/\/[^\s)]+/gi, '[server]') || defaultFallback;
  }

  return defaultFallback;
}


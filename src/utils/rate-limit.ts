/**
 * Limitador de frecuencia en memoria por usuario (ventana deslizante).
 * -----------------------------------------------------------------------------
 * Archivo : src/utils/rate-limit.ts
 *
 * Protege las cuotas gratuitas de Groq (Whisper/Vision/LLM) y PostgreSQL cuando
 * el bot queda publicado con link abierto, sin sumar llamadas a la base.
 */

export interface RateLimitOptions {
  /** Maximo de mensajes permitidos dentro de la ventana por usuario. */
  readonly maxRequests: number;
  /** Duracion de la ventana deslizante en milisegundos. */
  readonly windowMs: number;
  /** Tiempo minimo entre avisos de bloqueo al mismo usuario (evita spam). */
  readonly notifyCooldownMs?: number;
  /** Reloj inyectable para tests deterministas. */
  readonly now?: () => number;
}

export interface RateLimitDecision {
  readonly allowed: boolean;
  readonly remaining: number;
  readonly retryAfterSec: number;
  /** True si corresponde responderle al usuario avisando del limite. */
  readonly notify: boolean;
}

interface UserBucket {
  timestamps: number[];
  lastNotifiedAt: number;
}

const DEFAULT_NOTIFY_COOLDOWN_MS = 60_000;
const PRUNE_THRESHOLD = 1_000;

export class UserRateLimiter {
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private readonly notifyCooldownMs: number;
  private readonly now: () => number;
  private readonly buckets = new Map<number, UserBucket>();

  constructor(options: RateLimitOptions) {
    this.maxRequests = options.maxRequests;
    this.windowMs = options.windowMs;
    this.notifyCooldownMs = options.notifyCooldownMs ?? DEFAULT_NOTIFY_COOLDOWN_MS;
    this.now = options.now ?? Date.now;
  }

  /** Registra un intento del usuario y decide si debe procesarse o bloquearse. */
  public check(userId: number): RateLimitDecision {
    const currentMs = this.now();
    const cutoff = currentMs - this.windowMs;

    if (this.buckets.size > PRUNE_THRESHOLD) {
      this.prune(cutoff);
    }

    let bucket = this.buckets.get(userId);
    if (bucket === undefined) {
      bucket = { timestamps: [], lastNotifiedAt: 0 };
      this.buckets.set(userId, bucket);
    }

    bucket.timestamps = bucket.timestamps.filter((ts) => ts > cutoff);

    if (bucket.timestamps.length < this.maxRequests) {
      bucket.timestamps.push(currentMs);
      return {
        allowed: true,
        remaining: this.maxRequests - bucket.timestamps.length,
        retryAfterSec: 0,
        notify: false,
      };
    }

    const oldest = bucket.timestamps[0] ?? currentMs;
    const retryAfterMs = Math.max(1_000, oldest + this.windowMs - currentMs);
    const shouldNotify =
      bucket.lastNotifiedAt === 0 || currentMs - bucket.lastNotifiedAt >= this.notifyCooldownMs;

    if (shouldNotify) {
      bucket.lastNotifiedAt = currentMs;
    }

    return {
      allowed: false,
      remaining: 0,
      retryAfterSec: Math.ceil(retryAfterMs / 1_000),
      notify: shouldNotify,
    };
  }

  private prune(cutoff: number): void {
    for (const [userId, bucket] of this.buckets) {
      const latest = bucket.timestamps[bucket.timestamps.length - 1];
      if (latest === undefined || latest <= cutoff) {
        this.buckets.delete(userId);
      }
    }
  }
}

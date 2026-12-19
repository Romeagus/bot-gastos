/**
 * Instancia de Telegraf y manejo global de errores.
 * -----------------------------------------------------------------------------
 * Archivo : src/bot/bot.ts
 *
 * Responsabilidad unica: construir el objeto `Telegraf` y configurar lo comun a
 * todos los handlers (manejo de errores). El registro de handlers vive en
 * `src/bot/handlers`.
 */

import { Telegraf } from 'telegraf';
import { env } from '../config/env.js';
import { createLogger } from '../utils/logger.js';
import { UserRateLimiter } from '../utils/rate-limit.js';

const log = createLogger('bot');

// Proteccion basica por usuario: 25 mensajes por hora alcanza de sobra para uso
// normal (incluso probando varias funciones seguidas) y frena abuso sobre Groq.
const MAX_MESSAGES_PER_HOUR = 25;
const ONE_HOUR_MS = 60 * 60 * 1_000;

/** Crea la instancia de Telegraf lista para registrar handlers. */
export function createBot(): Telegraf {
  const bot = new Telegraf(env.TELEGRAM_BOT_TOKEN);
  const limiter = new UserRateLimiter({
    maxRequests: MAX_MESSAGES_PER_HOUR,
    windowMs: ONE_HOUR_MS,
  });

  // Se limitan solo mensajes entrantes (texto/audio/foto); los botones inline
  // de confirmacion (callback_query) pasan siempre para no trabar flujos abiertos.
  bot.use(async (ctx, next) => {
    if (ctx.message !== undefined && ctx.from !== undefined) {
      const decision = limiter.check(ctx.from.id);
      if (!decision.allowed) {
        log.warn('Rate limit por usuario alcanzado', {
          telegramId: ctx.from.id,
          retryAfterSec: decision.retryAfterSec,
        });
        if (decision.notify) {
          const waitMin = Math.max(1, Math.ceil(decision.retryAfterSec / 60));
          await ctx.reply(
            `Llegaste al límite temporal de ${MAX_MESSAGES_PER_HOUR} mensajes por hora para cuidar el servicio. Probá de nuevo en ~${waitMin} min.`,
          );
        }
        return;
      }
    }
    await next();
  });

  // Sin este catch, una excepcion dentro de un handler se propaga sin control
  // y el usuario no recibe respuesta.
  bot.catch((error: unknown, ctx) => {
    log.error('Error no controlado en un handler', {
      updateType: ctx.updateType,
      error: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
    });
  });

  return bot;
}

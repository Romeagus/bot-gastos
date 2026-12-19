import assert from 'node:assert/strict';
import test from 'node:test';
import { UserRateLimiter } from '../src/utils/rate-limit.js';

test('permite hasta maxRequests dentro de la ventana y bloquea el siguiente', () => {
  const now = 1_000_000;
  const limiter = new UserRateLimiter({
    maxRequests: 3,
    windowMs: 60_000,
    now: () => now,
  });

  assert.equal(limiter.check(10).allowed, true);
  assert.equal(limiter.check(10).allowed, true);
  const third = limiter.check(10);
  assert.equal(third.allowed, true);
  assert.equal(third.remaining, 0);

  const blocked = limiter.check(10);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.notify, true);
  assert.equal(blocked.retryAfterSec, 60);
});

test('aisla el cupo entre distintos usuarios de Telegram', () => {
  const limiter = new UserRateLimiter({
    maxRequests: 1,
    windowMs: 60_000,
    now: () => 500_000,
  });

  assert.equal(limiter.check(1).allowed, true);
  assert.equal(limiter.check(1).allowed, false);
  assert.equal(limiter.check(2).allowed, true);
});

test('libera cupo automaticamente cuando expira la ventana', () => {
  let now = 1_000_000;
  const limiter = new UserRateLimiter({
    maxRequests: 2,
    windowMs: 60_000,
    now: () => now,
  });

  assert.equal(limiter.check(7).allowed, true);
  now += 10_000;
  assert.equal(limiter.check(7).allowed, true);
  assert.equal(limiter.check(7).allowed, false);

  // Pasados 60s desde el primer mensaje, se libera un lugar.
  now += 50_001;
  const reopened = limiter.check(7);
  assert.equal(reopened.allowed, true);
});

test('no spamea el aviso de bloqueo durante el cooldown de notificacion', () => {
  let now = 2_000_000;
  const limiter = new UserRateLimiter({
    maxRequests: 1,
    windowMs: 300_000,
    notifyCooldownMs: 60_000,
    now: () => now,
  });

  assert.equal(limiter.check(99).allowed, true);
  assert.equal(limiter.check(99).notify, true);

  now += 5_000;
  assert.equal(limiter.check(99).notify, false);

  now += 60_000;
  assert.equal(limiter.check(99).notify, true);
});

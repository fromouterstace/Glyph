import { setTimeout as delay } from 'node:timers/promises';

export function smokeOrigin(value) {
  const url = new URL(value);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    (!local && url.protocol !== 'https:') ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  )
    throw new Error(
      'Use an HTTPS origin, or a local HTTP origin, without credentials or a path.',
    );
  return url.origin;
}

function validateProbeBudgets(values) {
  for (const value of values) {
    if (!Number.isFinite(value) || value <= 0)
      throw new Error(
        'Health probe time budgets must be positive finite numbers.',
      );
  }
}

async function waitForProbe(
  {
    base,
    fetchImpl = fetch,
    now = Date.now,
    sleep = delay,
    budgetMs = 15_000,
    attemptTimeoutMs = 3_000,
    intervalMs = 250,
  },
  { path, expectedStatus, label },
) {
  const origin = smokeOrigin(base);
  validateProbeBudgets([budgetMs, attemptTimeoutMs, intervalMs]);
  const deadline = now() + budgetMs;
  let outcome = 'unreachable';
  while (now() < deadline) {
    try {
      const response = await fetchImpl(`${origin}${path}`, {
        redirect: 'manual',
        signal: AbortSignal.timeout(
          Math.max(1, Math.min(attemptTimeoutMs, deadline - now())),
        ),
      });
      outcome = `HTTP ${response.status}`;
      if (
        response.status === 200 &&
        (await response.json()).status === expectedStatus
      )
        return;
    } catch {
      outcome = 'unreachable or invalid health response';
    }
    const remaining = deadline - now();
    if (remaining > 0) await sleep(Math.min(intervalMs, remaining));
  }
  throw new Error(
    `API ${label} preflight timed out after ${budgetMs}ms (${outcome}).`,
  );
}

export function waitForHealth(options) {
  return waitForProbe(options, {
    path: '/api/healthz',
    expectedStatus: 'ok',
    label: 'health',
  });
}

/** Retry only startup readiness, never security assertions or provider writes. */
export function waitForReadiness(options) {
  return waitForProbe(options, {
    path: '/api/readyz',
    expectedStatus: 'ready',
    label: 'readiness',
  });
}

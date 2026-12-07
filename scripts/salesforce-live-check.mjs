import { setTimeout as sleep } from 'node:timers/promises';
import { pool } from '@workspace/db';
import {
  createSalesforceConnectionCheck,
  SALESFORCE_CHECK_INTERVAL_MS,
} from '../artifacts/api-server/src/lib/salesforce-connection-check.ts';

// Separate from public smoke and default CI. No credentials are printed or copied.
const enabled = process.env.GLYPH_SALESFORCE_LIVE_CHECK === '1';
const watch = process.argv.slice(2).includes('--watch');
const check = createSalesforceConnectionCheck();
const stop = new AbortController();
process.once('SIGTERM', () => stop.abort());
process.once('SIGINT', () => stop.abort());
try {
  do {
    const result = await check(enabled);
    console.log(JSON.stringify(result));
    if (!watch || !enabled) {
      process.exitCode =
        result.status === 'verified' ? 0 : result.status === 'not_run' ? 2 : 1;
      break;
    }
    await sleep(SALESFORCE_CHECK_INTERVAL_MS, undefined, {
      signal: stop.signal,
    }).catch(() => {});
  } while (!stop.signal.aborted);
} catch {
  console.error(
    'Salesforce connection check could not run. No live acceptance was established.',
  );
  process.exitCode = 1;
} finally {
  await pool.end();
}

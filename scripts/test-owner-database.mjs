import test from 'node:test';
import assert from 'node:assert/strict';
import { PgDialect } from 'drizzle-orm/pg-core';
import { createOwnerTransactionRunner } from '../artifacts/api-server/src/lib/owner-database.ts';

function fixture(initialOwner = null) {
  const queries = [];
  const transactions = [];
  const database = {
    transaction: async (work) => {
      let owner = initialOwner;
      const transaction = {
        execute: async (query) => {
          const compiled = new PgDialect().sqlToQuery(query);
          queries.push(compiled);
          if (compiled.sql.includes('set_config')) owner = compiled.params[0];
          return { rows: [{ owner }] };
        },
        transaction: async (nested) => nested(transaction),
      };
      transactions.push(transaction);
      return work(transaction);
    },
  };
  return { run: createOwnerTransactionRunner(database), queries, transactions };
}

test('owner context is parameter-bound and local to the real work transaction', async () => {
  const f = fixture();
  const owner = "owner'quoted";
  const result = await f.run(owner, async (transaction) => {
    assert.equal(transaction, f.transactions[0]);
    return 42;
  });
  assert.equal(result, 42);
  assert.match(f.queries[1].sql, /set_config\('glyph.owner_id', \$1, true\)/);
  assert.deepEqual(f.queries[1].params, [owner]);
  assert.doesNotMatch(f.queries[1].sql, /quoted/);
  assert.deepEqual(f.queries[2].params, ['']);
});

test('invalid owner context is rejected before any database connection', async () => {
  const f = fixture();
  for (const owner of [
    null,
    undefined,
    '',
    ' ',
    ' owner',
    'owner ',
    'x'.repeat(256),
    'x\u0000',
    'x\u007f',
    'x\n',
  ])
    await assert.rejects(
      f.run(owner, async () => {}),
      /valid trusted/,
    );
  assert.equal(f.transactions.length, 0);
});

test('nested owner context uses the existing transaction and cannot switch owners', async () => {
  const f = fixture();
  await f.run('first', async (outer) => {
    await f.run('first', async (inner) => assert.equal(inner, outer));
    await assert.rejects(
      f.run('second', async () => {}),
      /cannot switch owners/,
    );
  });
  await f.run('second', async () => {});
  assert.equal(f.transactions.length, 2);
});

test('a pre-existing foreign database context cannot be silently replaced', async () => {
  const f = fixture('foreign');
  await assert.rejects(
    f.run('other', async () => {}),
    /cannot switch owners/,
  );
  assert.equal(f.queries.length, 1);
  assert.doesNotMatch(f.queries[0].sql, /set_config/);
});

test('parallel owners and failed operations never retain another transaction scope', async () => {
  const f = fixture();
  const seen = await Promise.all(
    ['first', 'second'].map((owner) =>
      f.run(owner, async () => {
        await new Promise((resolve) => setTimeout(resolve, 1));
        return f.run(owner, async (transaction) => transaction);
      }),
    ),
  );
  assert.notEqual(seen[0], seen[1]);
  await assert.rejects(
    f.run('failed', async () => {
      throw new Error('rollback');
    }),
    /rollback/,
  );
  await f.run('after-failure', async () => {});
  assert.equal(f.transactions.length, 4);
});

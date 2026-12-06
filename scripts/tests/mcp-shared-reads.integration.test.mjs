import { createHash, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import {
  aliceBookingId,
  aliceLead,
  aliceOpportunity,
  appRequest,
  bobBookingId,
  bobLead,
  bobOpportunity,
  h,
  insertSequence,
  insertSequenceEnrollees,
  issueTokens,
  mcpRequest,
  ownerOne,
  ownerTwo,
  resource,
  sequenceOne,
  setupMcpTestContext,
  teardownMcpTestContext,
  tokensOne,
  tokensTwo,
  tokensTwoActivity,
} from './helpers/mcp-test-context.mjs';

beforeAll(setupMcpTestContext);
afterAll(teardownMcpTestContext);

test('Streamable HTTP initializes and rejects malformed and oversized requests', async () => {
  const stream = await appRequest('/api/mcp', {
    headers: {
      authorization: `Bearer ${tokensTwo.access_token}`,
      accept: 'text/event-stream',
      'MCP-Protocol-Version': '2025-06-18',
    },
  });
  expect(stream.status).toBe(405);
  expect(stream.headers.get('allow')).toBe('POST');
  expect(stream.headers.get('cache-control')).toBe('no-store');

  const initialized = await mcpRequest(
    tokensTwo.access_token,
    10,
    'initialize',
    {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'Glyph contract client', version: '1.0.0' },
    },
  );
  expect(initialized.response.status).toBe(200);
  expect(initialized.body.result.serverInfo.name).toBe('Glyph');
  expect(initialized.body.result.capabilities.tools).toBeDefined();
  expect(initialized.response.headers.get('mcp-session-id')).toBeNull();

  const malformed = await appRequest('/api/mcp', {
    method: 'POST',
    body: { notJsonRpc: true },
    headers: {
      authorization: `Bearer ${tokensTwo.access_token}`,
      accept: 'application/json, text/event-stream',
    },
  });
  expect(malformed.status).toBe(400);
  const oversized = await appRequest('/api/mcp', {
    method: 'POST',
    body: { payload: 'x'.repeat(513 * 1024) },
    headers: { authorization: `Bearer ${tokensTwo.access_token}` },
  });
  expect(oversized.status).toBe(413);
});

test('MCP bounds wide objects and arrays before tool schema validation', async () => {
  const shapes = [
    Array(10_000).fill(0),
    Object.fromEntries(
      Array.from({ length: 10_000 }, (_, index) => [`field${index}`, 0]),
    ),
  ];
  for (const extra of shapes) {
    const rejected = await mcpRequest(
      tokensTwo.access_token,
      11,
      'tools/call',
      { name: 'search_contacts', arguments: { extra } },
    );
    expect(rejected.response.status).toBe(200);
    expect(rejected.body.result.isError).toBe(true);
    expect(JSON.stringify(rejected.body.result.content)).toMatch(
      /maximum of 10000 elements/,
    );
  }
  const allowed = await mcpRequest(tokensTwo.access_token, 12, 'tools/call', {
    name: 'search_contacts',
    arguments: {
      query: 'no-fixture-matches-this',
      extra: Array(9_998).fill(0),
    },
  });
  expect(allowed.response.status).toBe(200);
  expect(allowed.body.error).toBeUndefined();
  expect(allowed.body.result.isError).not.toBe(true);
});

test('MCP refuses otherwise valid tokens issued for another resource', async () => {
  const tokens = await issueTokens(ownerTwo);
  const hash = createHash('sha256').update(tokens.access_token).digest('hex');
  for (const wrongResource of [
    'https://other.example/api/mcp',
    'https://glyph.example/api/other',
    `${resource}?audience=other`,
  ]) {
    await h.sql(
      'UPDATE glyph_mcp_tokens SET resource=$1 WHERE access_token_hash=$2',
      [wrongResource, hash],
    );
    for (const method of ['POST', 'GET', 'DELETE']) {
      const rejected = await appRequest('/api/mcp', {
        method,
        headers: {
          authorization: `Bearer ${tokens.access_token}`,
          accept: 'application/json, text/event-stream',
        },
        ...(method === 'POST'
          ? { body: { jsonrpc: '2.0', id: 13, method: 'tools/list' } }
          : {}),
      });
      expect(rejected.status).toBe(401);
      expect(rejected.headers.get('www-authenticate')).toContain(
        'invalid_token',
      );
    }
  }
  await h.sql(
    'UPDATE glyph_mcp_tokens SET resource=$1 WHERE access_token_hash=$2',
    [resource, hash],
  );
  const accepted = await mcpRequest(tokens.access_token, 14, 'tools/list');
  expect(accepted.response.status).toBe(200);
  expect(accepted.body.result.tools.length).toBeGreaterThan(0);
});

test('Shared MCP business reads preserve private opportunity and sequence boundaries', async () => {
  const sharedLeads = await mcpRequest(
    tokensOne.access_token,
    2,
    'tools/call',
    {
      name: 'search_leads',
      arguments: { query: 'lead' },
    },
  );
  const leadText = sharedLeads.body.result.content[0].text;
  expect(leadText).toContain(aliceLead.email);
  expect(leadText).toContain(bobLead.email);
  expect(leadText).not.toContain('private note');
  expect(leadText).not.toContain('Fixture body');

  const privateOpportunities = await mcpRequest(
    tokensOne.access_token,
    3,
    'tools/call',
    {
      name: 'search_my_opportunities',
      arguments: { query: 'opportunity', ownerId: ownerTwo },
    },
  );
  const opportunityText = privateOpportunities.body.result.content[0].text;
  expect(opportunityText).toContain(aliceOpportunity.email);
  expect(opportunityText).not.toContain(bobOpportunity.email);

  const sharedSequences = await mcpRequest(
    tokensOne.access_token,
    4,
    'tools/call',
    {
      name: 'list_sequences',
      arguments: { query: 'shared' },
    },
  );
  const sequenceText = sharedSequences.body.result.content[0].text;
  expect(sequenceText).toContain('Alice shared sequence');
  expect(sequenceText).toContain('Bob shared sequence');
  expect(sequenceText).not.toContain('private.snapshot@secret.example');
  expect(sequenceText).not.toContain('PRIVATE SNAPSHOT BODY');

  const sequenceCopy = await mcpRequest(
    tokensOne.access_token,
    5,
    'tools/call',
    { name: 'get_sequence_copy', arguments: { id: sequenceOne } },
  );
  expect(sequenceCopy.body.result.content[0].text).toContain(
    'Generic Alice template',
  );
  expect(sequenceCopy.body.result.content[0].text).not.toContain(
    'PRIVATE SNAPSHOT BODY',
  );
});

test('MCP enrollee reads expose only shared identity to scoped clients', async () => {
  const sequenceEnrollees = await mcpRequest(
    tokensTwo.access_token,
    40,
    'tools/call',
    {
      name: 'list_sequence_enrollments',
      arguments: { sequenceId: sequenceOne },
    },
  );
  const enrollmentText = sequenceEnrollees.body.result.content[0].text;
  expect(enrollmentText).toContain('Private Snapshot');
  expect(enrollmentText).toContain('private.snapshot@secret.example');
  expect(enrollmentText).toContain('"status":"active"');
  expect(enrollmentText).not.toContain('sender@acme.example');
  expect(enrollmentText).not.toContain('PRIVATE SNAPSHOT BODY');
});

test('MCP enrollee pages stay bounded and do not repeat rows', async () => {
  const sequence = await insertSequence(
    ownerOne,
    'MCP paged sequence',
    'Generic',
  );
  await insertSequenceEnrollees(ownerOne, sequence, 51);
  const firstPage = await mcpRequest(tokensTwo.access_token, 41, 'tools/call', {
    name: 'list_sequence_enrollments',
    arguments: { sequenceId: sequence },
  });
  const first = JSON.parse(firstPage.body.result.content[0].text);
  expect(first.enrollments).toHaveLength(50);
  expect(first.hasMore).toBe(true);

  const secondPage = await mcpRequest(
    tokensTwo.access_token,
    42,
    'tools/call',
    {
      name: 'list_sequence_enrollments',
      arguments: { sequenceId: sequence, offset: 50 },
    },
  );
  const second = JSON.parse(secondPage.body.result.content[0].text);
  expect(second.enrollments).toHaveLength(1);
  expect(second.hasMore).toBe(false);
  expect(first.enrollments.map((row) => row.email)).not.toContain(
    second.enrollments[0].email,
  );
});

test('shared contact identities are readable without revealing mailbox content', async () => {
  const searched = await mcpRequest(tokensTwo.access_token, 11, 'tools/call', {
    name: 'search_contacts',
    arguments: { query: 'alice.lead' },
  });
  expect(searched.body.result.content[0].text).toContain(aliceLead.email);
  const detail = await mcpRequest(tokensTwo.access_token, 12, 'tools/call', {
    name: 'get_contact',
    arguments: { id: aliceLead.id },
  });
  const contact = JSON.parse(detail.body.result.content[0].text);
  expect(Object.keys(contact).sort()).toEqual(
    ['id', 'firstName', 'lastName', 'email', 'company'].sort(),
  );
  expect(contact.email).toBe(aliceLead.email);
});

test('MCP activity reads stay account-bound and omit correspondence and tracking secrets', async () => {
  const own = await mcpRequest(tokensOne.access_token, 30, 'tools/call', {
    name: 'search_my_email_activity',
    arguments: {
      recipientEmail: aliceLead.email,
      since: new Date(Date.now() - 86_400_000).toISOString(),
    },
  });
  const result = JSON.parse(own.body.result.content[0].text);
  expect(result.total).toBe(3);
  expect(result.items.map((item) => item.type).sort()).toEqual([
    'click',
    'open',
    'reply',
  ]);
  expect(
    result.items.every((item) => item.recipientEmail === aliceLead.email),
  ).toBe(true);
  expect(result.items.find((item) => item.type === 'open')).toMatchObject({
    automated: true,
    signalConfidence: 'approximate',
    recipientAttribution: 'single_recipient',
  });
  const serialized = JSON.stringify(result);
  expect(serialized).not.toContain('Fixture body');
  expect(serialized).not.toContain('Fixture subject');
  expect(serialized).not.toContain('private-click-token');
  const otherOwner = await mcpRequest(
    tokensTwoActivity.access_token,
    31,
    'tools/call',
    {
      name: 'search_my_email_activity',
      arguments: { recipientEmail: aliceLead.email },
    },
  );
  expect(JSON.parse(otherOwner.body.result.content[0].text).total).toBe(0);
  const invalidWindow = await mcpRequest(
    tokensOne.access_token,
    32,
    'tools/call',
    {
      name: 'search_my_email_activity',
      arguments: {
        since: '2026-01-02T00:00:00Z',
        until: '2026-01-01T00:00:00Z',
      },
    },
  );
  expect(invalidWindow.body.result.isError).toBe(true);
});

test('MCP booked-meeting reads match guest email and remain account-bound', async () => {
  const own = await mcpRequest(tokensOne.access_token, 33, 'tools/call', {
    name: 'search_my_booked_meetings',
    arguments: { guestEmail: aliceLead.email },
  });
  const result = JSON.parse(own.body.result.content[0].text);
  expect(result.total).toBe(1);
  expect(result.items[0]).toMatchObject({
    id: aliceBookingId,
    timezone: 'America/Los_Angeles',
    durationMinutes: 30,
    guestEmail: aliceLead.email,
  });
  expect(result.items[0].startsAt).toBeTruthy();
  expect(result.items[0].endsAt).toBeTruthy();
  expect(JSON.stringify(result)).not.toContain('google-event-');
  const otherOwner = await mcpRequest(
    tokensTwoActivity.access_token,
    34,
    'tools/call',
    {
      name: 'search_my_booked_meetings',
      arguments: { guestEmail: aliceLead.email },
    },
  );
  expect(JSON.parse(otherOwner.body.result.content[0].text).total).toBe(0);
  const ownerTwoOwnBooking = await mcpRequest(
    tokensTwoActivity.access_token,
    35,
    'tools/call',
    { name: 'search_my_booked_meetings', arguments: {} },
  );
  const ownerTwoResult = JSON.parse(
    ownerTwoOwnBooking.body.result.content[0].text,
  );
  expect(ownerTwoResult.items.map((item) => item.id)).toEqual([bobBookingId]);
  expect(ownerTwoResult.items[0].guestEmail).toBeNull();
});

test('Library reads exclude private attachments and sanitize dependency failures', async () => {
  const libraryId = randomUUID();
  const privateId = randomUUID();
  await h.sql(
    `INSERT INTO glyph_attachments
     (id,owner_id,name,size,content_type,object_path,generation,library_category)
     VALUES ($1,$2,'Shared MCP guide',100,'text/plain','/fixture/shared','1','sales'),
            ($3,$2,'Private email attachment',100,'text/plain','/fixture/private','1',null)`,
    [libraryId, ownerOne, privateId],
  );
  const searched = await mcpRequest(tokensTwo.access_token, 13, 'tools/call', {
    name: 'search_library_documents',
    arguments: {},
  });
  expect(searched.body.result.content[0].text).toContain('Shared MCP guide');
  expect(searched.body.result.content[0].text).not.toContain(
    'Private email attachment',
  );
  const privateRead = await mcpRequest(
    tokensTwo.access_token,
    14,
    'tools/call',
    {
      name: 'read_library_document',
      arguments: { id: privateId },
    },
  );
  expect(privateRead.body.result.content[0].text).toContain('not found');
  const library = await import('../../artifacts/api-server/src/lib/library.ts');
  const download = vi.spyOn(library, 'downloadSharedLibraryFile');
  try {
    download.mockResolvedValue({ content: Buffer.from('Shared MCP text') });
    const readable = await mcpRequest(
      tokensTwo.access_token,
      15,
      'tools/call',
      {
        name: 'read_library_document',
        arguments: { id: libraryId },
      },
    );
    expect(readable.body.result.content[0].text).toContain('Shared MCP text');
    download.mockRejectedValue(
      new Error('private dependency credential details'),
    );
    const unavailable = await mcpRequest(
      tokensTwo.access_token,
      16,
      'tools/call',
      {
        name: 'read_library_document',
        arguments: { id: libraryId },
      },
    );
    expect(unavailable.body.result.isError).toBe(true);
    expect(unavailable.body.result.content[0].text).not.toContain('credential');
    expect(unavailable.body.result.content[0].text).toContain(
      'Glyph could not complete this read',
    );
  } finally {
    download.mockRestore();
  }
});

test('MCP refuses deletion requests and leaves all fixture business records intact', async () => {
  const snapshot = () =>
    h.sql(`
    SELECT
      (SELECT jsonb_agg(to_jsonb(c) ORDER BY id) FROM glyph_contacts c) AS contacts,
      (SELECT jsonb_agg(to_jsonb(c) ORDER BY owner_id,contact_email) FROM glyph_crm_records c) AS crm,
      (SELECT jsonb_agg(to_jsonb(s) ORDER BY id) FROM glyph_sequences s) AS sequences,
      (SELECT jsonb_agg(to_jsonb(e) ORDER BY id) FROM glyph_sequence_enrollments e) AS enrollments,
      (SELECT jsonb_agg(to_jsonb(a) ORDER BY id) FROM glyph_attachments a) AS attachments,
      (SELECT jsonb_agg(to_jsonb(m) ORDER BY id) FROM glyph_messages m) AS messages`);
  const before = await snapshot();
  const denied = await appRequest('/api/mcp', {
    method: 'DELETE',
    headers: { authorization: `Bearer ${tokensTwo.access_token}` },
  });
  expect(denied.status).toBe(405);
  expect(denied.headers.get('allow')).toBe('POST');
  for (const name of [
    'delete_contact',
    'delete_sequence',
    'delete_library_document',
  ]) {
    const attempt = await mcpRequest(
      tokensTwo.access_token,
      110,
      'tools/call',
      {
        name,
        arguments: { id: aliceLead.id },
      },
    );
    expect(attempt.body.result.isError).toBe(true);
    expect(attempt.body.result.content[0].text).toContain(
      `Tool ${name} not found`,
    );
  }
  const after = await snapshot();
  expect(after.rows).toEqual(before.rows);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { uploadFilePolicyError } from '../artifacts/api-server/src/lib/upload-file-policy.ts';
import { inspectUploadContent } from '../artifacts/api-server/src/lib/upload-content-inspection.ts';
import { inspectOfficeUpload } from '../artifacts/api-server/src/lib/upload-office-inspection.ts';
import { officeFixture, zipFixture } from './lib/upload-security-fixtures.mjs';

const input = (name, contentType = 'application/octet-stream') => ({
  name,
  contentType,
});

test('server file policy rejects executables, macros, archives and obscured names', () => {
  for (const name of [
    'payload.exe',
    'invoice.EXE.pdf',
    'data.js.txt',
    'macro.docm',
    'macro.xlsm',
    'macro.pptm',
    'legacy.doc',
    'legacy.xls',
    'legacy.ppt',
    'vector.svg',
    'page.html',
    'archive.zip',
    'script.ps1',
    'script.com',
    'invoice\u202efdp.exe',
    'invoice\u200b.pdf',
    'invoice.pdf.',
    'invoice.pdf ',
  ])
    assert.equal(typeof uploadFilePolicyError(input(name)), 'string', name);
  assert.equal(
    uploadFilePolicyError(input('Report.PDF', 'APPLICATION/PDF')),
    null,
  );
  assert.equal(
    uploadFilePolicyError(input('notes.txt', 'application/pdf'))?.includes(
      'match',
    ),
    true,
  );
  assert.equal(uploadFilePolicyError(input('notes.txt', 'text/plain')), null);
});

test('byte inspection rejects renamed binaries, HTML, malformed UTF-8 and mismatched content', async () => {
  for (const [name, value] of [
    ['payload.exe', 'anything'],
    ['fake.pdf', 'plain text'],
    ['notes.txt', '<script>alert(1)</script>'],
    ['notes.txt', '#!/bin/sh\nnot executed'],
    ['notes.txt', Buffer.from([0xff, 0xfe])],
    ['notes.txt', Buffer.from([77, 90, 0, 0, 0])],
    ['notes.csv', 'a,\u0000b'],
    ['image.png', 'bad'],
  ])
    assert.equal(
      typeof (await inspectUploadContent(input(name), Buffer.from(value))),
      'string',
    );
  assert.equal(
    await inspectUploadContent(input('notes.txt'), Buffer.from('abc')),
    null,
  );
  assert.equal(
    await inspectUploadContent(input('data.csv'), Buffer.from('a,b\n1,2')),
    null,
  );
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jBqkAAAAASUVORK5CYII=',
    'base64',
  );
  assert.equal(
    typeof (await inspectUploadContent(input('photo.txt'), png)),
    'string',
  );
  assert.equal(await inspectUploadContent(input('photo.png'), png), null);
});

test('OOXML package structure is checked for each supported Office format', async () => {
  for (const ext of ['.docx', '.xlsx', '.pptx'])
    assert.equal(
      await inspectUploadContent(input(`document${ext}`), officeFixture(ext)),
      null,
    );
  await assert.rejects(inspectOfficeUpload(Buffer.from('bad'), '.docx'));
  await assert.rejects(inspectOfficeUpload(Buffer.from('bad'), '.doc'));
  await assert.rejects(
    inspectOfficeUpload(zipFixture([['other.xml', 'x']]), '.docx'),
  );
});

test('renamed macro, embedded object, encrypted and unsafe Office packages stay blocked', async () => {
  for (const extras of [
    [['word/vbaProject.bin', 'not real code']],
    [['word/activeX/control.xml', 'x']],
    [['word/embeddings/object.bin', 'x']],
    [['word/externalLinks/link.xml', 'x']],
    [['word/secret.xml', 'x', { flags: 1 }]],
    [['word/link.xml', 'x', { attributes: 0xa0000000 }]],
    [['word/document.xml', 'duplicate']],
    [['../escape.xml', 'x']],
    [['word/large.xml', 'x', { expanded: 11 * 1024 * 1024 }]],
    [['word/bomb.xml', 'x'.repeat(2 * 1024 * 1024)]],
  ]) {
    const result = await inspectUploadContent(
      input('guide.docx'),
      officeFixture('.docx', extras),
    );
    assert.equal(typeof result, 'string');
  }
});

test('Office XML declarations cannot smuggle active content or unbounded metadata', async () => {
  for (const value of [
    '<Types>wordprocessingml.document.main+xml macroEnabled</Types>',
    '<!DOCTYPE doc><Types>wordprocessingml.document.main+xml</Types>',
    'x'.repeat(65537),
  ]) {
    const bytes = zipFixture([
      ['[Content_Types].xml', value],
      ['word/document.xml', '<x/>'],
    ]);
    assert.equal(
      typeof (await inspectUploadContent(input('guide.docx'), bytes)),
      'string',
    );
  }
});

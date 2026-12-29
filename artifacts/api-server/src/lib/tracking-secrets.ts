import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  hkdfSync,
  randomBytes,
} from 'node:crypto';

function key(purpose: 'encrypt' | 'match') {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) return null;
  return Buffer.from(hkdfSync('sha256', secret, 'glyph-tracking', purpose, 32));
}

/** AES-256-GCM, bound to the event so ciphertext cannot be moved between rows. */
export function sealValue(value: string, eventId: string) {
  const secret = key('encrypt');
  if (!secret || !value) return null;
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', secret, iv);
  cipher.setAAD(Buffer.from(eventId));
  const body = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
}

export function openValue(sealed: string | null, eventId: string) {
  const secret = key('encrypt');
  if (!secret || !sealed) return null;
  const bytes = Buffer.from(sealed, 'base64');
  const decipher = createDecipheriv(
    'aes-256-gcm',
    secret,
    bytes.subarray(0, 12),
  );
  decipher.setAAD(Buffer.from(eventId));
  decipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([
    decipher.update(bytes.subarray(28)),
    decipher.final(),
  ]).toString('utf8');
}

/** Keyed, owner-specific match value for duplicate and frequency checks. */
export function matchValue(ownerId: string, value: string) {
  const secret = key('match');
  if (!secret || !value) return null;
  return createHmac('sha256', secret)
    .update(JSON.stringify([ownerId, value]))
    .digest('hex');
}

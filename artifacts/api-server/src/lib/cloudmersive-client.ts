import { extname } from 'node:path';
import { ComposerError, MAX_ATTACHMENT_BYTES } from './composer-policy';
import {
  ALLOWED_UPLOAD_EXTENSIONS,
  type UploadIdentity,
} from './upload-file-policy';
import { inspectUploadContent } from './upload-content-inspection';

export const FILE_THREAT_FLAGS = [
  'ContainsExecutable',
  'ContainsHtml',
  'ContainsInsecureDeserialization',
  'ContainsInvalidFile',
  'ContainsMacros',
  'ContainsOleEmbeddedObject',
  'ContainsPasswordProtectedFile',
  'ContainsRestrictedFileFormat',
  'ContainsScript',
  'ContainsUnsafeArchive',
  'ContainsUnwantedAction',
  'ContainsXmlExternalEntities',
] as const;
const strictHeaders = Object.fromEntries([
  ...[
    'allowExecutables',
    'allowInvalidFiles',
    'allowScripts',
    'allowPasswordProtectedFiles',
    'allowMacros',
    'allowXmlExternalEntities',
    'allowInsecureDeserialization',
    'allowHtml',
    'allowUnsafeArchives',
    'allowOleEmbeddedObject',
    'allowUnwantedAction',
  ].map((name) => [name, 'false']),
  ['restrictFileTypes', ALLOWED_UPLOAD_EXTENSIONS.join(',')],
]);
const unavailable = () =>
  new ComposerError(
    503,
    'File safety checks are unavailable. The file remains blocked; retry later.',
  );
const rejected = () =>
  new ComposerError(
    400,
    'The file was blocked by its security inspection. Executables, macros and unsafe content are not allowed.',
  );

export function requireFileScanner() {
  if (!process.env.CLOUDMERSIVE_API_KEY)
    throw new ComposerError(
      503,
      'File scanning is not configured. An administrator must add the Cloudmersive API key before files can be uploaded or accessed.',
    );
}

async function boundedBody(response: Response, limit: number) {
  if (!response.body) throw unavailable();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      length += chunk.value.length;
      if (length > limit) throw unavailable();
      chunks.push(chunk.value);
    }
    if (!length) throw unavailable();
    return Buffer.concat(chunks);
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

function assertClean(result: Record<string, unknown>) {
  if (
    result.CleanResult === false ||
    FILE_THREAT_FLAGS.some((flag) => result[flag] === true) ||
    (Array.isArray(result.FoundViruses) && result.FoundViruses.length > 0)
  )
    throw rejected();
  if (
    result.CleanResult !== true ||
    FILE_THREAT_FLAGS.some((flag) => result[flag] !== false) ||
    !(
      result.FoundViruses === null ||
      (Array.isArray(result.FoundViruses) && result.FoundViruses.length === 0)
    )
  )
    throw unavailable();
}

/** Fixed HTTPS origin, bounded responses/deadline, no redirects or automatic retries. */
export function createCloudmersiveClient(
  key: string | undefined,
  transport: typeof fetch = fetch,
  timeoutMs = 30_000,
) {
  return async (input: UploadIdentity, bytes: Buffer): Promise<Buffer> => {
    if (!key || !bytes.length || bytes.length > MAX_ATTACHMENT_BYTES)
      throw unavailable();
    const signal = AbortSignal.timeout(timeoutMs);
    const request = async (path: string, field: string, content: Buffer) => {
      const form = new FormData();
      form.append(
        field,
        new Blob([new Uint8Array(content)], {
          type: input.contentType,
        }),
        `upload${extname(input.name).toLowerCase()}`,
      );
      const response = await transport(`https://api.cloudmersive.com${path}`, {
        method: 'POST',
        redirect: 'error',
        signal,
        headers: { ...strictHeaders, Apikey: key },
        body: form,
      });
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        throw unavailable();
      }
      return response;
    };
    const scan = async (content: Buffer) => {
      const response = await request(
        '/virus/scan/file/advanced',
        'inputFile',
        content,
      );
      const body = JSON.parse(
        (await boundedBody(response, 65536)).toString('utf8'),
      );
      if (!body || typeof body !== 'object' || Array.isArray(body))
        throw unavailable();
      assertClean(body);
    };
    try {
      await scan(bytes);
      const response = await request(
        '/cdr/sanitization/file/advanced',
        'InputFile',
        bytes,
      );
      try {
        const flags = Object.fromEntries(
          ['CleanResult', ...FILE_THREAT_FLAGS].map((name) => {
            const value = response.headers
              .get(`X-CDR-${name}`)
              ?.trim()
              .toLowerCase();
            return [
              name,
              value === 'true' ? true : value === 'false' ? false : undefined,
            ];
          }),
        );
        assertClean({
          ...flags,
          FoundViruses: JSON.parse(
            response.headers.get('X-CDR-FoundViruses') ?? 'null',
          ),
        });
        if (
          response.headers
            .get('content-type')
            ?.split(';')[0]
            .trim()
            .toLowerCase() !== 'application/octet-stream'
        )
          throw unavailable();
        const sanitized = await boundedBody(response, MAX_ATTACHMENT_BYTES);
        if (await inspectUploadContent(input, sanitized)) throw unavailable();
        await scan(sanitized);
        return sanitized;
      } finally {
        await response.body?.cancel().catch(() => undefined);
      }
    } catch (error) {
      // Never expose provider bodies, filenames, credentials or transport errors.
      if (error instanceof ComposerError) throw error;
      throw unavailable();
    }
  };
}

export function sanitizeWithCloudmersive(input: UploadIdentity, bytes: Buffer) {
  requireFileScanner();
  return createCloudmersiveClient(process.env.CLOUDMERSIVE_API_KEY)(
    input,
    bytes,
  );
}

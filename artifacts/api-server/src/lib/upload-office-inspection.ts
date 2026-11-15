import { fromBuffer, type Entry, type ZipFile } from 'yauzl';

const officeRoots: Record<string, readonly [string, string]> = {
  '.docx': ['word/document.xml', 'wordprocessingml.document.main+xml'],
  '.xlsx': ['xl/workbook.xml', 'spreadsheetml.sheet.main+xml'],
  '.pptx': ['ppt/presentation.xml', 'presentationml.presentation.main+xml'],
};
const MAX_EXPANDED_BYTES = 32 * 1024 * 1024;

function inspectEntry(entry: Entry, names: Set<string>, total: number) {
  const name = entry.fileName.toLowerCase();
  if (
    names.size >= 512 ||
    names.has(name) ||
    /(^\/|\\|(^|\/)\.\.(\/|$)|[\p{Cc}\p{Cf}])/u.test(name) ||
    (entry.generalPurposeBitFlag & 0x41) !== 0 ||
    ![0, 8].includes(entry.compressionMethod) ||
    entry.uncompressedSize > 10 * 1024 * 1024 ||
    total + entry.uncompressedSize > MAX_EXPANDED_BYTES ||
    (entry.uncompressedSize > 1024 * 1024 &&
      entry.uncompressedSize / Math.max(1, entry.compressedSize) > 100) ||
    ((entry.externalFileAttributes >>> 16) & 0xf000) === 0xa000 ||
    /(^|\/)(activex|embeddings|macrosheets|dialogsheets|externallinks|customui)\//i.test(
      name,
    ) ||
    /\.bin$|vbaproject|vbadata|encryptedpackage/i.test(name)
  )
    throw new Error('Unsafe or oversized Office package.');
  names.add(name);
  return total + entry.uncompressedSize;
}

async function readContentTypes(zip: ZipFile, entry: Entry) {
  if (entry.uncompressedSize > 65536)
    throw new Error('Office content-type declaration is too large.');
  return new Promise<string>((resolve, reject) => {
    zip.openReadStream(entry, (error, stream) => {
      if (error || !stream) {
        reject(error ?? new Error('Missing Office metadata.'));
        return;
      }
      const chunks: Buffer[] = [];
      let bytes = 0;
      stream.on('error', reject);
      stream.on('data', (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > 65536) {
          stream.destroy(new Error('Office metadata exceeds its limit.'));
          return;
        }
        chunks.push(chunk);
      });
      stream.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    });
  });
}

/** Inspect a bounded OOXML container without extracting files or running Office. */
export async function inspectOfficeUpload(bytes: Buffer, extension: string) {
  const expected = officeRoots[extension];
  if (!expected) throw new Error('Unsupported Office format.');
  const zip = await new Promise<ZipFile>((resolve, reject) =>
    fromBuffer(
      bytes,
      { lazyEntries: true, validateEntrySizes: true, strictFileNames: true },
      (error, file) =>
        error || !file
          ? reject(error ?? new Error('Invalid Office archive.'))
          : resolve(file),
    ),
  );
  try {
    const names = new Set<string>();
    let total = 0;
    let contentTypes = '';
    await new Promise<void>((resolve, reject) => {
      zip.on('error', reject);
      zip.on('end', resolve);
      zip.on('entry', (entry: Entry) => {
        void (async () => {
          total = inspectEntry(entry, names, total);
          if (entry.fileName.toLowerCase() === '[content_types].xml')
            contentTypes = await readContentTypes(zip, entry);
          zip.readEntry();
        })().catch(reject);
      });
      zip.readEntry();
    });
    if (
      !names.has(expected[0]) ||
      !contentTypes.includes(expected[1]) ||
      /<!DOCTYPE|<!ENTITY|macroenabled|vbaproject|activex|oleobject|macrosheet/i.test(
        contentTypes,
      )
    )
      throw new Error('Invalid or active Office document.');
  } finally {
    zip.close();
  }
}

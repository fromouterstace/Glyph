import { crc32, deflateRawSync } from 'node:zlib';

/** Tiny inert OOXML fixtures; never extract test archives onto the filesystem. */
export function officeFixture(extension = '.docx', extras = []) {
  const roots = {
    '.docx': ['word/document.xml', 'wordprocessingml.document.main+xml'],
    '.xlsx': ['xl/workbook.xml', 'spreadsheetml.sheet.main+xml'],
    '.pptx': ['ppt/presentation.xml', 'presentationml.presentation.main+xml'],
  };
  const [root, type] = roots[extension];
  return zipFixture([
    ['[Content_Types].xml', `<Types><Override ContentType="${type}"/></Types>`],
    [root, '<document/>'],
    ...extras,
  ]);
}

export function zipFixture(entries) {
  const files = [];
  const directory = [];
  let offset = 0;
  for (const [name, value, options = {}] of entries) {
    const filename = Buffer.from(name);
    const raw = Buffer.from(value);
    const data = deflateRawSync(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(options.flags ?? 0, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc32(raw), 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(options.expanded ?? raw.length, 22);
    local.writeUInt16LE(filename.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50);
    local.copy(central, 6, 4, 26);
    central.writeUInt16LE(filename.length, 28);
    central.writeUInt32LE(options.attributes ?? 0, 38);
    central.writeUInt32LE(offset, 42);
    files.push(local, filename, data);
    directory.push(central, filename);
    offset += local.length + filename.length + data.length;
  }
  const index = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(index.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...files, index, end]);
}

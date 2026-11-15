import { extname } from 'node:path';

const formats: Record<string, readonly string[]> = {
  '.pdf': ['application/pdf'],
  '.txt': ['text/plain'],
  '.csv': [
    'text/csv',
    'text/plain',
    'application/csv',
    'application/vnd.ms-excel',
  ],
  '.png': ['image/png'],
  '.jpg': ['image/jpeg'],
  '.jpeg': ['image/jpeg'],
  '.webp': ['image/webp'],
  '.docx': [
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ],
  '.xlsx': [
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ],
  '.pptx': [
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  ],
};
export const ALLOWED_UPLOAD_EXTENSIONS = Object.freeze(Object.keys(formats));
const unsafeSegment =
  /\.(exe|dll|scr|msi|bat|cmd|ps1|psm1|vbs|vbe|js|jse|wsf|hta|jar|class|cpl|chm|lnk|url|reg|sh|app|dmg|pkg|apk|html?|xhtml|svg|mht|mhtml|docm|dotm|xlsm|xlsb|xltm|xlam|pptm|ppsm|potm|ppam|sldm)(?:\.|$)/i;

export type UploadIdentity = { name: string; contentType: string };

/** This is a format policy, not an antivirus verdict or sanitization claim. */
export function uploadFilePolicyError(input: UploadIdentity): string | null {
  if (
    input.name !== input.name.trim() ||
    /[. ]$|[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(input.name) ||
    unsafeSegment.test(input.name)
  )
    return 'Executable, script, active-web, macro-enabled or misleading filenames are not allowed.';
  const allowed = formats[extname(input.name).toLowerCase()];
  if (!allowed)
    return 'Use PDF, TXT, CSV, PNG, JPEG, WebP, DOCX, XLSX or PPTX. Executables, archives and legacy Office formats are blocked.';
  const mime = input.contentType.toLowerCase();
  if (mime !== 'application/octet-stream' && !allowed.includes(mime))
    return 'The declared file type does not match its filename.';
  return null;
}

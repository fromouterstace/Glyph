import { extname } from 'node:path';
import { fileTypeFromBuffer } from 'file-type';
import {
  uploadFilePolicyError,
  type UploadIdentity,
} from './upload-file-policy';
import { inspectOfficeUpload } from './upload-office-inspection';

const detectedExtensions: Record<string, string> = {
  '.pdf': 'pdf',
  '.png': 'png',
  '.jpg': 'jpg',
  '.jpeg': 'jpg',
  '.webp': 'webp',
};

/** Bounded format inspection only. This does not replace antivirus or CDR. */
export async function inspectUploadContent(
  input: UploadIdentity,
  bytes: Buffer,
): Promise<string | null> {
  const policyError = uploadFilePolicyError(input);
  if (policyError) return policyError;
  const extension = extname(input.name).toLowerCase();
  try {
    if (['.docx', '.xlsx', '.pptx'].includes(extension)) {
      await inspectOfficeUpload(bytes, extension);
      return null;
    }
    const detected = await fileTypeFromBuffer(bytes);
    if (['.txt', '.csv'].includes(extension)) {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      if (
        detected ||
        /\p{Cc}/u.test(text.replace(/[\t\r\n]/g, '')) ||
        /^\s*(?:#!|<\?xml|<!doctype\s+html|<html\b|<script\b|<svg\b)/i.test(
          text,
        )
      )
        return 'The text file contains binary or active-document content.';
    } else if (detected?.ext !== detectedExtensions[extension]) {
      return 'The file contents do not match its filename.';
    }
    return null;
  } catch {
    return 'The file could not be inspected or contains an unsafe, encrypted or malformed document.';
  }
}

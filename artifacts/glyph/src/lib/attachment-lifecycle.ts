import { deleteAttachment } from '@workspace/api-client-react';

export async function releaseUnusedAttachment(id: string) {
  try {
    await deleteAttachment(id);
    return true;
  } catch (error) {
    const status =
      error && typeof error === 'object' && 'status' in error
        ? error.status
        : null;
    if (status === 404 || status === 409) return true;
    console.warn(
      'Unused attachment cleanup could not finish; the file remains private.',
    );
    return false;
  }
}

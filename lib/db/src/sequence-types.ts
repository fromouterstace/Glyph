import type { SequenceStep } from './schema/glyph-sequences';

/** Optional application metadata within the existing JSONB snapshots.
 * Kept outside the hash-reviewed SQL schema: this changes no database objects.
 */
export type SequenceSnapshotStep = SequenceStep & {
  bodyHtml?: string | null;
  scheduledAt?: string;
  variantB?: {
    subject: string;
    body: string;
    bodyHtml?: string | null;
  };
  experimentId?: string;
  experimentVariant?: 'A' | 'B';
};

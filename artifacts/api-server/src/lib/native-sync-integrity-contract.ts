import type { DatabasePrimaryKeyContract } from './database-integrity-types';

export const nativeSyncPrimaryKeyContracts: DatabasePrimaryKeyContract[] = [
  {
    name: 'glyph_native_sync_states_pkey',
    table: 'glyph_native_sync_states',
    columns: ['owner_id'],
  },
];

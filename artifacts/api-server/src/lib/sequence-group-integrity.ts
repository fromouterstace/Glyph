import type {
  DatabaseCheckContract,
  DatabaseIndexContract,
  DatabasePrimaryKeyContract,
  DatabaseReferenceContract,
} from './database-integrity-contract';

const source = 'lib/db/src/schema/glyph-sequence-groups.ts';
const groups = 'glyph_sequence_groups';
const members = 'glyph_sequence_group_members';
export const sequenceGroupCheckContracts: DatabaseCheckContract[] = [
  ['revision', '(revision > 0)', 'revision > 0'],
  [
    'name',
    '((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 120))',
    'length(btrim(name)) BETWEEN 1 AND 120',
  ],
].map(([suffix, expression, predicate]) => ({
  name: `${groups}_${suffix}_check`,
  table: groups,
  source,
  enforcementOwner: 'PostgreSQL CHECK constraint',
  meaning:
    'Tracking groups retain a bounded nonempty name and positive revision.',
  expectedExpressions: [expression.toLowerCase().replace(/\s+/g, '')],
  violationPredicate: predicate,
  preflightSql: `SELECT count(*)::bigint AS violations FROM ${groups} WHERE NOT (${predicate})`,
  positiveCase: 'A named versioned group is accepted.',
  negativeCase:
    'Empty names, oversized names and nonpositive revisions are rejected.',
}));
export const sequenceGroupPrimaryKeyContracts: DatabasePrimaryKeyContract[] = [
  { name: `${groups}_pkey`, table: groups, columns: ['id'] },
  {
    name: `${members}_pk`,
    table: members,
    columns: ['owner_id', 'group_id', 'sequence_id'],
  },
];
export const sequenceGroupIndexContracts: DatabaseIndexContract[] = [
  {
    name: `${groups}_owner_key`,
    table: groups,
    columns: ['owner_id', 'id'],
    unique: true,
    uniqueConstraint: true,
    accessMethod: 'btree',
    predicateExpressions: [],
  },
  {
    name: `${groups}_owner_idx`,
    table: groups,
    columns: ['owner_id', 'created_at'],
    unique: false,
    uniqueConstraint: false,
    accessMethod: 'btree',
    predicateExpressions: [],
  },
  {
    name: `${members}_active_idx`,
    table: members,
    columns: ['owner_id', 'sequence_id'],
    unique: true,
    uniqueConstraint: false,
    accessMethod: 'btree',
    predicateExpressions: ['(removed_atisnull)'],
  },
];
export const sequenceGroupReferenceContracts: DatabaseReferenceContract[] = [
  ['group', 'group_id', groups],
  ['sequence', 'sequence_id', 'glyph_sequences'],
].map(([suffix, column, target]) => ({
  name: `${members}_${suffix}_fk`,
  table: members,
  columns: ['owner_id', column],
  referencedTable: target,
  referencedColumns: ['owner_id', 'id'],
  source,
  rolloutStatus: 'active',
  onDelete: 'no action',
  onUpdate: 'no action',
  matchType: 'simple',
  deferrable: false,
  enforcementOwner: 'PostgreSQL composite foreign key',
  meaning:
    'Group membership cannot associate records belonging to different owners.',
  positiveCase: 'An existing same-owner group and sequence are accepted.',
  negativeCase:
    'Missing or cross-owner group and sequence references are rejected.',
  preflightSql: `SELECT count(*)::bigint AS violations FROM ${members} child LEFT JOIN ${target} parent ON child.owner_id=parent.owner_id AND child.${column}=parent.id WHERE parent.id IS NULL`,
}));

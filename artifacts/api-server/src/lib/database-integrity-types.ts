export type DatabaseCheckContract = {
  name: string;
  table: string;
  enforcementOwner: string;
  meaning: string;
  source: string;
  expectedExpressions: readonly string[];
  expectedExpressionMd5s?: readonly string[];
  violationPredicate: string;
  positiveCase: string;
  negativeCase: string;
  preflightSql: string;
};

export type DatabasePrimaryKeyContract = {
  name: string;
  table: string;
  columns: readonly string[];
};

export type DatabaseIndexContract = {
  name: string;
  table: string;
  columns: readonly string[];
  accessMethod: 'btree' | 'gin';
  unique: boolean;
  uniqueConstraint: boolean;
  predicateExpressions: readonly string[];
};

export type DatabaseReferenceContract = {
  rolloutStatus: 'awaiting-support-key-publication' | 'active';
  name: string;
  table: string;
  columns: readonly string[];
  referencedTable: string;
  referencedColumns: readonly string[];
  onDelete: 'cascade' | 'no action';
  onUpdate: 'no action';
  matchType: 'simple';
  deferrable: boolean;
  enforcementOwner: string;
  meaning: string;
  source: string;
  positiveCase: string;
  negativeCase: string;
  preflightSql: string;
};

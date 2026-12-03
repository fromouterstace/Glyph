CREATE TABLE glyph_sequence_groups (
  id text PRIMARY KEY,
  owner_id text NOT NULL,
  name text NOT NULL,
  revision integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT glyph_sequence_groups_owner_key UNIQUE (owner_id, id),
  CONSTRAINT glyph_sequence_groups_revision_check CHECK (revision > 0),
  CONSTRAINT glyph_sequence_groups_name_check CHECK (length(btrim(name)) BETWEEN 1 AND 120)
);
CREATE INDEX glyph_sequence_groups_owner_idx ON glyph_sequence_groups (owner_id, created_at);
CREATE TABLE glyph_sequence_group_members (
  owner_id text NOT NULL,
  group_id text NOT NULL,
  sequence_id text NOT NULL,
  removed_at timestamptz,
  CONSTRAINT glyph_sequence_group_members_pk PRIMARY KEY (owner_id, group_id, sequence_id),
  CONSTRAINT glyph_sequence_group_members_group_fk FOREIGN KEY (owner_id, group_id) REFERENCES glyph_sequence_groups (owner_id, id),
  CONSTRAINT glyph_sequence_group_members_sequence_fk FOREIGN KEY (owner_id, sequence_id) REFERENCES glyph_sequences (owner_id, id)
);
CREATE UNIQUE INDEX glyph_sequence_group_members_active_idx ON glyph_sequence_group_members (owner_id, sequence_id) WHERE removed_at IS NULL;

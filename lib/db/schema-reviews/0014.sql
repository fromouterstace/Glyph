CREATE TABLE glyph_message_attachments (
  owner_id text NOT NULL,
  message_id text NOT NULL,
  attachment_id text NOT NULL,
  position integer NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  retired_at timestamp with time zone,
  CONSTRAINT glyph_message_attachments_pkey PRIMARY KEY (owner_id,message_id,attachment_id),
  CONSTRAINT glyph_message_attachments_owner_message_fk FOREIGN KEY (owner_id,message_id) REFERENCES glyph_messages(owner_id,id),
  CONSTRAINT glyph_message_attachments_owner_attachment_fk FOREIGN KEY (owner_id,attachment_id) REFERENCES glyph_attachments(owner_id,id),
  CONSTRAINT glyph_message_attachments_position_check CHECK (position >= 0)
);

CREATE UNIQUE INDEX glyph_message_attachments_active_position_unique
  ON glyph_message_attachments (owner_id,message_id,position)
  WHERE retired_at IS NULL;

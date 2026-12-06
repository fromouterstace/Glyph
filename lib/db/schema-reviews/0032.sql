CREATE TABLE glyph_company_research_settings (
  owner_id text PRIMARY KEY,
  enabled boolean NOT NULL DEFAULT false,
  baseline_complete boolean NOT NULL DEFAULT false,
  cursor text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE glyph_company_research_jobs (
  id text PRIMARY KEY,
  owner_id text NOT NULL,
  company_id text NOT NULL,
  company_name text NOT NULL,
  domain text,
  website text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  attempts integer NOT NULL DEFAULT 0,
  claim_id text,
  claim_expires_at timestamptz,
  failure_code text,
  result jsonb,
  result_hash text,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT glyph_company_research_status_check CHECK (status IN ('observed','pending','claimed','completed','failed')),
  CONSTRAINT glyph_company_research_attempts_check CHECK (attempts BETWEEN 0 AND 5),
  CONSTRAINT glyph_company_research_claim_check CHECK (status <> 'claimed' OR (claim_id IS NOT NULL AND claim_expires_at IS NOT NULL)),
  CONSTRAINT glyph_company_research_complete_check CHECK (status <> 'completed' OR (result IS NOT NULL AND result_hash IS NOT NULL AND completed_at IS NOT NULL))
);
CREATE UNIQUE INDEX glyph_company_research_company_idx ON glyph_company_research_jobs(owner_id,company_id);
CREATE UNIQUE INDEX glyph_company_research_claim_idx ON glyph_company_research_jobs(owner_id,claim_id) WHERE claim_id IS NOT NULL;
CREATE INDEX glyph_company_research_queue_idx ON glyph_company_research_jobs(owner_id,status,created_at);
CREATE INDEX glyph_company_research_results_idx ON glyph_company_research_jobs(company_id,completed_at);

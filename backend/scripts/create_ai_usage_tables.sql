-- Migration: AI usage store (token counts and cost per LLM call) for monitoring and reporting.
-- Run as the table owner: psql -U <owner> -d <database> -f create_ai_usage_tables.sql
-- Safe to re-run.
--
-- One row per model call. The app writes the row right after the call (best effort: a failed
-- insert never fails the report). Rows are append-only; nothing updates or deletes them in
-- normal operation, which keeps inserts cheap and the table easy to reason about.
--
-- Practices
-- * Append-only. Correct mistakes with a new row or in the reporting views, not with UPDATE.
-- * Cost is stored at call time (cost_usd) from epsa_ai_model_pricing, so later price changes
--   don't rewrite history; v_epsa_ai_usage_cost recomputes it from the pricing table when needed.
-- * Keep prompts and responses out of this table (size, privacy). Store only ids and counts;
--   `metadata` is for small, non-sensitive context (section count, fallback reason).
-- * Indexes are few on purpose: a BRIN on created_at (tiny, ideal for time-ordered appends) and
--   btree on the columns reports filter by. Add more only for a query that needs them.
-- * Volume is small (a few rows per report). If it ever reaches tens of millions of rows,
--   convert to monthly RANGE partitions on created_at and drop old partitions for retention.
-- * Retention: keep raw rows 24 months; the daily view is enough for long-term trends
--   (materialise it if dashboards get slow: see the commented MATERIALIZED VIEW below).
-- * Grant the app role INSERT/SELECT only; reporting users SELECT on the views.

-- Model prices, per million tokens, effective from a date (one row per price change).
CREATE TABLE IF NOT EXISTS epsa_ai_model_pricing (
    provider VARCHAR(32) NOT NULL,                 -- 'anthropic'
    model VARCHAR(128) NOT NULL,                   -- e.g. 'claude-sonnet-5-5'
    effective_from DATE NOT NULL,
    input_usd_per_mtok NUMERIC(12, 6) NOT NULL,
    output_usd_per_mtok NUMERIC(12, 6) NOT NULL,
    cache_write_usd_per_mtok NUMERIC(12, 6),       -- prompt-cache writes, if priced separately
    cache_read_usd_per_mtok NUMERIC(12, 6),        -- prompt-cache reads
    notes TEXT,
    PRIMARY KEY (provider, model, effective_from)
);

-- Fill from the provider's published price list, for example:
-- INSERT INTO epsa_ai_model_pricing (provider, model, effective_from, input_usd_per_mtok, output_usd_per_mtok,
--                                    cache_write_usd_per_mtok, cache_read_usd_per_mtok)
-- VALUES ('anthropic', 'claude-sonnet-5-5', '2026-10-16', <input>, <output>, <cache write>, <cache read>)
-- ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS epsa_ai_usage (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- who and what
    organization_id VARCHAR(255),
    user_id VARCHAR(255),
    project_id VARCHAR(255),
    report_job_id UUID,                            -- epsa_report_jobs.id when the call served a report
    project_type VARCHAR(100),                     -- 'solar', 'datacenter+solar+bess', ...
    feature VARCHAR(64) NOT NULL,                  -- 'report_insights' (overview + observations), ...

    -- the call
    provider VARCHAR(32) NOT NULL DEFAULT 'anthropic',
    model VARCHAR(128) NOT NULL,
    request_id VARCHAR(128),                       -- provider request id, for support tickets
    status VARCHAR(16) NOT NULL,                   -- 'ok' | 'error' | 'rejected' (unusable output)
    error_code VARCHAR(64),
    latency_ms INTEGER,

    -- usage
    input_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    cache_creation_input_tokens INTEGER NOT NULL DEFAULT 0,
    cache_read_input_tokens INTEGER NOT NULL DEFAULT 0,
    total_tokens INTEGER GENERATED ALWAYS AS
        (input_tokens + output_tokens + cache_creation_input_tokens + cache_read_input_tokens) STORED,
    cost_usd NUMERIC(12, 6),                       -- at call time; NULL when the model has no price row

    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,   -- small, non-sensitive context only

    CONSTRAINT epsa_ai_usage_status_chk CHECK (status IN ('ok', 'error', 'rejected')),
    CONSTRAINT epsa_ai_usage_tokens_chk CHECK (
        input_tokens >= 0 AND output_tokens >= 0
        AND cache_creation_input_tokens >= 0 AND cache_read_input_tokens >= 0
    )
);

CREATE INDEX IF NOT EXISTS ix_epsa_ai_usage_created_brin ON epsa_ai_usage USING BRIN (created_at);
CREATE INDEX IF NOT EXISTS ix_epsa_ai_usage_org_created ON epsa_ai_usage (organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ix_epsa_ai_usage_project ON epsa_ai_usage (project_id);
CREATE INDEX IF NOT EXISTS ix_epsa_ai_usage_report_job ON epsa_ai_usage (report_job_id) WHERE report_job_id IS NOT NULL;

-- Cost recomputed from the price in force on the call date (falls back to the stored cost).
CREATE OR REPLACE VIEW v_epsa_ai_usage_cost AS
SELECT
    u.*,
    COALESCE(
        ROUND((
            u.input_tokens * p.input_usd_per_mtok
            + u.output_tokens * p.output_usd_per_mtok
            + u.cache_creation_input_tokens * COALESCE(p.cache_write_usd_per_mtok, p.input_usd_per_mtok)
            + u.cache_read_input_tokens * COALESCE(p.cache_read_usd_per_mtok, p.input_usd_per_mtok)
        ) / 1000000.0, 6),
        u.cost_usd
    ) AS cost_usd_current_pricing
FROM epsa_ai_usage u
LEFT JOIN LATERAL (
    SELECT * FROM epsa_ai_model_pricing p
    WHERE p.provider = u.provider AND p.model = u.model AND p.effective_from <= u.created_at::date
    ORDER BY p.effective_from DESC
    LIMIT 1
) p ON TRUE;

-- Daily roll-up for dashboards (per organization, feature and model).
CREATE OR REPLACE VIEW v_epsa_ai_usage_daily AS
SELECT
    date_trunc('day', created_at)::date AS day,
    organization_id,
    feature,
    provider,
    model,
    COUNT(*) AS calls,
    COUNT(*) FILTER (WHERE status <> 'ok') AS failed_calls,
    SUM(input_tokens) AS input_tokens,
    SUM(output_tokens) AS output_tokens,
    SUM(cache_creation_input_tokens + cache_read_input_tokens) AS cache_tokens,
    SUM(total_tokens) AS total_tokens,
    SUM(cost_usd) AS cost_usd,
    ROUND(AVG(latency_ms)) AS avg_latency_ms,
    COUNT(DISTINCT project_id) AS projects
FROM epsa_ai_usage
GROUP BY 1, 2, 3, 4, 5;

-- If the daily view gets slow, materialise it and refresh nightly:
-- CREATE MATERIALIZED VIEW mv_epsa_ai_usage_daily AS SELECT * FROM v_epsa_ai_usage_daily;
-- CREATE UNIQUE INDEX ON mv_epsa_ai_usage_daily (day, organization_id, feature, provider, model);
-- REFRESH MATERIALIZED VIEW CONCURRENTLY mv_epsa_ai_usage_daily;

-- App role: write and read usage; read prices.
GRANT SELECT, INSERT ON epsa_ai_usage TO epsa_app;
GRANT SELECT ON epsa_ai_model_pricing, v_epsa_ai_usage_cost, v_epsa_ai_usage_daily TO epsa_app;

-- Retention (run monthly):
-- DELETE FROM epsa_ai_usage WHERE created_at < NOW() - INTERVAL '24 months';

-- Migration: dataset library
-- Run: psql -U <user> -d <database> -f create_dataset_registry.sql
--
-- Metadata for the spatial tables we hold. Each dataset is one library entry:
--
--   country   which country the data belongs to          'US'
--   level     national or state
--   coverage  for state level only, the states we have   MD, AL, TX
--
-- Physical names are derived, never typed in by hand:
--
--   national   {country}_n_{dataset_key}     us_n_archaeological
--   state      {country}_s_{dataset_key}     us_s_archaeological
--              one Postgres partition per covered state:
--              us_s_archaeological_md, us_s_archaeological_al, ...
--
-- A theme that exists at both grains is two entries (two tables):
--   us_n_archaeological   whole country
--   us_s_archaeological   only the states listed in coverage
--
-- This script creates the catalogue only. It does not create the spatial
-- tables. Create those when a dataset is ingested (see NOTES).



-- ---------------------------------------------------------------------------
-- 1. Library: one row per dataset
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS epsa_datasets (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    country_code     CHAR(2)      NOT NULL,             -- 'US'
    level            VARCHAR(16)  NOT NULL,             -- 'national' | 'state'
    dataset_key      VARCHAR(40)  NOT NULL,             -- 'archaeological'

    -- us_n_archaeological  or  us_s_archaeological
    table_name       TEXT GENERATED ALWAYS AS (
        lower(country_code::text) || '_' ||
        CASE level WHEN 'national' THEN 'n' ELSE 's' END || '_' ||
        dataset_key
    ) STORED,

    -- National datasets have one publisher. State datasets do not:
    -- each state's authority lives on epsa_dataset_coverage.
    authority        VARCHAR(255),
    source_url       TEXT,
    owner_email      VARCHAR(255),
    owner_name       VARCHAR(255),

    -- Ingest state of the dataset as a whole.
    -- For state level, per-state progress lives in epsa_dataset_coverage.
    status           VARCHAR(16)  NOT NULL DEFAULT 'planned',
    refresh_cadence  VARCHAR(32),                       -- 'quarterly', 'annual', 'static'
    last_error       TEXT,
    feature_count    BIGINT,                            -- national tables only

    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT ck_ds_level    CHECK (level IN ('national', 'state')),
    CONSTRAINT ck_ds_status   CHECK (status IN ('active', 'stale', 'failed', 'planned')),
    CONSTRAINT ck_ds_country  CHECK (country_code ~ '^[A-Z]{2}$'),
    CONSTRAINT ck_ds_key      CHECK (dataset_key ~ '^[a-z][a-z0-9_]*$'),
    -- national rows do not carry a state feature count; that sum is on coverage
    CONSTRAINT ck_ds_nat_count CHECK (level = 'national' OR feature_count IS NULL),
    -- state authority is per covered state, not one value for every state
    CONSTRAINT ck_ds_authority CHECK (
        level = 'national' OR (authority IS NULL AND source_url IS NULL)
    ),
    CONSTRAINT ux_ds_table    UNIQUE (table_name)
);

CREATE INDEX IF NOT EXISTS ix_epsa_datasets_lookup
    ON epsa_datasets (country_code, dataset_key, level);

CREATE INDEX IF NOT EXISTS ix_epsa_datasets_status
    ON epsa_datasets (status);


-- ---------------------------------------------------------------------------
-- 2. Coverage: one row per state that has (or will have) a partition.
--    National datasets have no rows here — the whole country is the table.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS epsa_dataset_coverage (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    dataset_id       UUID         NOT NULL REFERENCES epsa_datasets (id) ON DELETE CASCADE,
    admin1_code      VARCHAR(8)   NOT NULL,             -- 'MD', 'AL'

    status           VARCHAR(16)  NOT NULL DEFAULT 'planned',
    feature_count    BIGINT,
    note             TEXT,

    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT ck_cov_status CHECK (status IN ('active', 'stale', 'failed', 'planned')),
    CONSTRAINT ck_cov_admin1 CHECK (admin1_code ~ '^[A-Z0-9]{2,8}$'),
    CONSTRAINT ux_cov_state  UNIQUE (dataset_id, admin1_code)
);

CREATE INDEX IF NOT EXISTS ix_epsa_dataset_coverage_state
    ON epsa_dataset_coverage (admin1_code);

ALTER TABLE epsa_datasets
    ALTER COLUMN id SET DEFAULT gen_random_uuid();

-- An earlier cut of this table used bigint id with no default.
-- Convert it to uuid so it matches epsa_datasets.id.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM pg_attribute a
        JOIN pg_class c ON c.oid = a.attrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        JOIN pg_type t ON t.oid = a.atttypid
        WHERE n.nspname = 'public'
          AND c.relname = 'epsa_dataset_coverage'
          AND a.attname = 'id'
          AND NOT a.attisdropped
          AND t.typname IN ('int2', 'int4', 'int8')
    ) THEN
        ALTER TABLE epsa_dataset_coverage
            ALTER COLUMN id DROP DEFAULT;
        ALTER TABLE epsa_dataset_coverage
            DROP CONSTRAINT IF EXISTS epsa_dataset_coverage_pkey;
        ALTER TABLE epsa_dataset_coverage
            ALTER COLUMN id TYPE uuid USING gen_random_uuid();
        ALTER TABLE epsa_dataset_coverage
            ALTER COLUMN id SET DEFAULT gen_random_uuid();
        ALTER TABLE epsa_dataset_coverage
            ADD PRIMARY KEY (id);
    ELSE
        ALTER TABLE epsa_dataset_coverage
            ALTER COLUMN id SET DEFAULT gen_random_uuid();
    END IF;
END $$;


-- ---------------------------------------------------------------------------
-- 3. Guards
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION epsa_touch_updated_at() RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS tg_epsa_datasets_touch ON epsa_datasets;
CREATE TRIGGER tg_epsa_datasets_touch
    BEFORE UPDATE ON epsa_datasets
    FOR EACH ROW EXECUTE FUNCTION epsa_touch_updated_at();

DROP TRIGGER IF EXISTS tg_epsa_dataset_coverage_touch ON epsa_dataset_coverage;
CREATE TRIGGER tg_epsa_dataset_coverage_touch
    BEFORE UPDATE ON epsa_dataset_coverage
    FOR EACH ROW EXECUTE FUNCTION epsa_touch_updated_at();


-- Coverage belongs only to a state-level dataset.
CREATE OR REPLACE FUNCTION epsa_dataset_guard_coverage() RETURNS TRIGGER AS $$
DECLARE
    parent_level TEXT;
BEGIN
    SELECT level INTO parent_level
    FROM epsa_datasets
    WHERE id = NEW.dataset_id;

    IF parent_level IS NULL THEN
        RAISE EXCEPTION 'dataset % does not exist', NEW.dataset_id;
    END IF;

    IF parent_level <> 'state' THEN
        RAISE EXCEPTION
            'coverage is only for state-level datasets (dataset % is %)',
            NEW.dataset_id, parent_level;
    END IF;

    NEW.admin1_code = upper(btrim(NEW.admin1_code));
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS tg_epsa_dataset_coverage_guard ON epsa_dataset_coverage;
CREATE TRIGGER tg_epsa_dataset_coverage_guard
    BEFORE INSERT OR UPDATE OF dataset_id, admin1_code ON epsa_dataset_coverage
    FOR EACH ROW EXECUTE FUNCTION epsa_dataset_guard_coverage();


-- A national dataset cannot be switched to state, or the reverse, while
-- coverage rows exist. Drop the coverage rows first, then change level.
CREATE OR REPLACE FUNCTION epsa_dataset_guard_level() RETURNS TRIGGER AS $$
BEGIN
    NEW.country_code = upper(btrim(NEW.country_code));
    NEW.dataset_key  = lower(btrim(NEW.dataset_key));

    IF TG_OP = 'UPDATE'
       AND NEW.level IS DISTINCT FROM OLD.level
       AND EXISTS (
            SELECT 1 FROM epsa_dataset_coverage WHERE dataset_id = OLD.id
       )
    THEN
        RAISE EXCEPTION
            'remove coverage rows before changing level of dataset %', OLD.id;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS tg_epsa_datasets_guard ON epsa_datasets;
CREATE TRIGGER tg_epsa_datasets_guard
    BEFORE INSERT OR UPDATE ON epsa_datasets
    FOR EACH ROW EXECUTE FUNCTION epsa_dataset_guard_level();


-- ---------------------------------------------------------------------------
-- 4. Views
-- ---------------------------------------------------------------------------

-- The question this library answers:
--   country, national or state, and (if state) which states we have.
-- coverage_states is NULL for national (the table is the whole country)
-- and '{}' when a state dataset exists but no state is loaded yet.
CREATE OR REPLACE VIEW epsa_dataset_library AS
SELECT
    d.id,
    d.country_code,
    d.dataset_key,
    d.level,
    d.table_name,
    d.authority,
    d.status,
    d.feature_count,
    CASE
        WHEN d.level = 'national' THEN NULL
        ELSE COALESCE(
            array_agg(c.admin1_code ORDER BY c.admin1_code)
                FILTER (WHERE c.status IN ('active', 'stale')),
            ARRAY[]::varchar[]
        )
    END AS coverage_states
FROM epsa_datasets d
LEFT JOIN epsa_dataset_coverage c ON c.dataset_id = d.id
GROUP BY d.id;


-- One row per state partition. partition_name is the physical child table.
CREATE OR REPLACE VIEW epsa_dataset_partitions AS
SELECT
    d.country_code,
    d.dataset_key,
    d.table_name                                              AS parent_table,
    c.admin1_code,
    d.table_name || '_' || lower(c.admin1_code)               AS partition_name,
    c.status,
    c.feature_count,
    c.note
FROM epsa_datasets d
JOIN epsa_dataset_coverage c ON c.dataset_id = d.id
WHERE d.level = 'state';


-- ---------------------------------------------------------------------------
-- 5. Seed what is already loaded + let the app read the catalogue
-- ---------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE epsa_datasets, epsa_dataset_coverage TO epsa_app;
GRANT SELECT ON TABLE epsa_dataset_library, epsa_dataset_partitions TO epsa_app;
GRANT USAGE ON SCHEMA public TO epsa_app;

INSERT INTO epsa_datasets (country_code, level, dataset_key, status)
VALUES ('US', 'state', 'archaeological', 'active')
ON CONFLICT (table_name) DO UPDATE
    SET status = EXCLUDED.status;

INSERT INTO epsa_dataset_coverage (id, dataset_id, admin1_code, status, feature_count)
SELECT gen_random_uuid(), d.id, a.admin1_code, 'active', a.n
FROM epsa_datasets d
JOIN (
    SELECT admin1_code, COUNT(*) AS n
    FROM public.us_s_archaeological
    GROUP BY admin1_code
) a ON true
WHERE d.table_name = 'us_s_archaeological'
ON CONFLICT (dataset_id, admin1_code) DO UPDATE
    SET status        = EXCLUDED.status,
        feature_count = EXCLUDED.feature_count;

-- Feature source is required for the report citation.
ALTER TABLE public.us_s_archaeological
    ALTER COLUMN source SET NOT NULL;


-- ---------------------------------------------------------------------------
-- NOTES
--
-- What do we have for a dataset?
--
--     SELECT country_code, level, table_name, coverage_states
--     FROM epsa_dataset_library
--     WHERE country_code = 'US'
--       AND dataset_key  = 'archaeological';
--
-- national -> table us_n_archaeological, coverage_states NULL
-- state    -> table us_s_archaeological, coverage_states {AL,MD,...}
--
--
-- Register a state dataset, then each state you have loaded:
--
--     INSERT INTO epsa_datasets (country_code, level, dataset_key, status)
--     VALUES ('US', 'state', 'archaeological', 'active');
--
--     INSERT INTO epsa_dataset_coverage (dataset_id, admin1_code, status, feature_count)
--     SELECT d.id, a.admin1_code, 'active', a.n
--     FROM epsa_datasets d
--     JOIN (
--         SELECT admin1_code, COUNT(*) AS n
--         FROM us_s_archaeological
--         GROUP BY admin1_code
--     ) a ON true
--     WHERE d.table_name = 'us_s_archaeological';
--
--
-- Physical tables, created at ingest time, not by this script.
-- Each feature carries its own source. One state partition can hold rows
-- from more than one publisher. The report reads source off the features
-- it found, for example:
--
--     SELECT DISTINCT source
--     FROM us_s_archaeological
--     WHERE admin1_code = 'MD';
--
-- National — one table, no partitions:
--
--     CREATE TABLE us_n_archaeological (
--         id          bigserial PRIMARY KEY,
--         admin1_code text NOT NULL,
--         source      text NOT NULL,
--         src_attr    text,
--         geom        geometry(Geometry, 4326)
--     );
--
-- State — parent partitioned by state. Add a partition only for a state
-- that has a row in epsa_dataset_coverage. source is on every feature,
-- so Maryland rows can name more than one publisher:
--
--     CREATE TABLE us_s_archaeological (
--         id          bigserial,
--         admin1_code text NOT NULL,
--         source      text NOT NULL,
--         src_attr    text,
--         geom        geometry(Geometry, 4326)
--     ) PARTITION BY LIST (admin1_code);
--
--     CREATE TABLE us_s_archaeological_md
--         PARTITION OF us_s_archaeological
--         FOR VALUES IN ('MD');
--
-- The parent name and the partition name must match table_name and
-- partition_name from epsa_dataset_partitions. Postgres rejects a partition
-- whose name is longer than 63 characters; dataset_key is capped at 40 so
-- us_s_{key}_{state} stays inside that limit.
-- ---------------------------------------------------------------------------

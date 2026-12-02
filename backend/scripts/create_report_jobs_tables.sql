-- Migration: Create epsa_report_jobs and epsa_report_export_jobs tables
-- Run: psql -U <user> -d <database> -f create_report_jobs_tables.sql

-- Report generation jobs (async report flow)
CREATE TABLE IF NOT EXISTS epsa_report_jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id VARCHAR(255) NOT NULL,
    organization_id VARCHAR(255) NOT NULL,
    user_id VARCHAR(255) NOT NULL,
    selected_sections JSONB NOT NULL,
    project_type VARCHAR(50) NOT NULL,
    report_name VARCHAR(512),
    status VARCHAR(50) NOT NULL DEFAULT 'queued',
    progress_completed INTEGER DEFAULT 0,
    progress_total INTEGER DEFAULT 0,
    progress_message TEXT,
    report_json_path TEXT,
    screenshots_path TEXT,
    error_message TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS ix_epsa_report_jobs_project_id ON epsa_report_jobs(project_id);
CREATE INDEX IF NOT EXISTS ix_epsa_report_jobs_organization_id ON epsa_report_jobs(organization_id);
CREATE INDEX IF NOT EXISTS ix_epsa_report_jobs_user_id ON epsa_report_jobs(user_id);
CREATE INDEX IF NOT EXISTS ix_epsa_report_jobs_status ON epsa_report_jobs(status);

-- Export jobs (PDF/DOCX generation)
CREATE TABLE IF NOT EXISTS epsa_report_export_jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    report_job_id UUID NOT NULL REFERENCES epsa_report_jobs(id),
    format VARCHAR(20) NOT NULL,
    status VARCHAR(50) NOT NULL DEFAULT 'queued',
    file_path TEXT,
    error_message TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS ix_epsa_report_export_jobs_report_job_id ON epsa_report_export_jobs(report_job_id);
CREATE INDEX IF NOT EXISTS ix_epsa_report_export_jobs_status ON epsa_report_export_jobs(status);

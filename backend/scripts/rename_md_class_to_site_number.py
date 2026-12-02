"""Rename Maryland src_attr.class to site_number on us_s_archaeological."""

import os
from pathlib import Path

env_path = Path(__file__).resolve().parents[1] / ".env"
for line in env_path.read_text(encoding="utf-8").splitlines():
    line = line.strip()
    if not line or line.startswith("#") or "=" not in line:
        continue
    key, value = line.split("=", 1)
    os.environ[key.strip()] = value.strip().strip("'").strip('"')

import psycopg2

conn = psycopg2.connect(
    host=os.environ["POSTGRES_HOST"],
    port=os.environ["POSTGRES_PORT"],
    dbname=os.environ["POSTGRES_DB"],
    user=os.environ["POSTGRES_USER"],
    password=os.environ["POSTGRES_PASSWORD"],
    connect_timeout=20,
)
cur = conn.cursor()
cur.execute(
    """
    SELECT COUNT(*)
    FROM public.us_s_archaeological
    WHERE admin1_code = 'MD'
      AND left(btrim(COALESCE(src_attr, '')), 1) = '{'
      AND src_attr::jsonb ? 'class'
      AND NOT (src_attr::jsonb ? 'site_number')
    """
)
before = cur.fetchone()[0]
print("md_rows_with_class_only", before)
cur.execute(
    """
    UPDATE public.us_s_archaeological
    SET src_attr = (
        (src_attr::jsonb - 'class')
        || jsonb_build_object('site_number', src_attr::jsonb -> 'class')
    )::text
    WHERE admin1_code = 'MD'
      AND left(btrim(COALESCE(src_attr, '')), 1) = '{'
      AND src_attr::jsonb ? 'class'
      AND NOT (src_attr::jsonb ? 'site_number')
    """
)
print("updated", cur.rowcount)
conn.commit()
cur.execute(
    """
    SELECT src_attr
    FROM public.us_s_archaeological
    WHERE admin1_code = 'MD' AND src_attr ILIKE '%Hattie Lord%'
    LIMIT 1
    """
)
row = cur.fetchone()
print("sample", row[0] if row else None)
cur.close()
conn.close()

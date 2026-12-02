"""
Country configuration — single source of truth in backend code (organized country packages).
Not stored in Firestore.
"""

from app.data.countries import DEFAULT_COUNTRY_CONFIGS, build_us_config

__all__ = ["DEFAULT_COUNTRY_CONFIGS", "build_us_config"]

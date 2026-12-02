"""Country-specific configuration packages (US; future regions added here)."""

from typing import Dict

from app.data.countries.us import build_us_config
from app.models.country_config import CountryConfigDocument

DEFAULT_COUNTRY_CONFIGS: Dict[str, CountryConfigDocument] = {
    "US": build_us_config(),
}

__all__ = ["DEFAULT_COUNTRY_CONFIGS", "build_us_config"]

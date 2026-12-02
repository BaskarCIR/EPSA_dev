"""Shared validation for project/report display names (filename-safe subset)."""

from __future__ import annotations

from typing import Optional, Tuple

# Map / Firestore project title (kept in sync with web client)
PROJECT_DISPLAY_NAME_MAX_LEN = 25
# Async report job label (DB column allows 512; cap for API)
REPORT_DISPLAY_NAME_MAX_LEN = 512
# PDF / download payloads may carry a longer display name than the map field
PROJECT_NAME_API_MAX_LEN = 256


def validate_filename_safe_display_name(
    raw: Optional[str],
    *,
    max_length: int,
    field_label: str = "Name",
    allow_empty: bool = False,
) -> Tuple[bool, str, str]:
    """
    Strip and validate: letters, numbers, Unicode letters/numbers (isalnum), spaces, hyphens, underscores.

    Returns (ok, error_message, trimmed). When ok and allow_empty with blank input, trimmed is "".
    """
    s = (raw or "").strip()
    if not s:
        if allow_empty:
            return True, "", ""
        return False, f"{field_label} cannot be empty.", ""

    if len(s) > max_length:
        return False, f"{field_label} must be at most {max_length} characters.", s

    for ch in s:
        if ch in " _-":
            continue
        if ch.isalnum():
            continue
        return (
            False,
            f"{field_label} may only include letters, numbers, spaces, hyphens (-), and underscores (_).",
            s,
        )

    return True, "", s

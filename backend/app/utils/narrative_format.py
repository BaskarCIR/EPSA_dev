"""Helpers for building natural-language sentences from multiple counts.

Used by report narrative text (PDF/DOCX) to avoid enumerating zero-value
categories, e.g. "0 TV stations, 0 FM stations, 0 AM stations and 1 ASR
towers" should instead read "1 ASR tower".
"""

from typing import Any, List, Tuple

_PLACEHOLDER_VALUES = {"", "unknown", "n/a", "na", "-"}


def is_placeholder_value(value: Any) -> bool:
    """True if `value` is empty/None or one of the common placeholder strings
    ("Unknown", "N/A", "NA", "-") used when a field has no real data."""
    if value is None:
        return True
    return str(value).strip().lower() in _PLACEHOLDER_VALUES


def format_distance_miles(value: Any) -> str:
    """Format edge distance for PDF tables; ~0 miles displays as '-'."""
    if value is None or value == "":
        return "-"
    try:
        miles = float(value)
    except (TypeError, ValueError):
        return str(value) if value else "-"
    if abs(miles) < 0.005:
        return "-"
    return f"{miles:,.2f}"


def describe_counts(parts: List[Tuple[int, str, str]]) -> str:
    """Join only the non-zero (count, singular_label, plural_label) parts into a
    natural-language, Oxford-comma list, each wrapped in a bold count, e.g.
    "<b>2</b> TV stations and <b>1</b> ASR tower". Returns "" if all counts are zero.
    """
    phrases = [
        f"<b>{count}</b> {singular if count == 1 else plural}"
        for count, singular, plural in parts
        if count > 0
    ]
    if not phrases:
        return ""
    if len(phrases) == 1:
        return phrases[0]
    if len(phrases) == 2:
        return f"{phrases[0]} and {phrases[1]}"
    return ", ".join(phrases[:-1]) + f", and {phrases[-1]}"

"""Format ReportAll land/crop cover maps for parcel display."""


def _format_cover_amount(value, *, unit: str) -> str:
    suffix = " acres" if unit == "acres" else "%"
    if value is None or value is False:
        return ""
    if isinstance(value, bool):
        return ""
    if isinstance(value, (int, float)):
        amount = float(value)
        if amount <= 0:
            return ""
        if amount == int(amount):
            return f"{int(amount)}{suffix}"
        return f"{amount:.2f}{suffix}"
    text = str(value).strip()
    if not text or text == "0":
        return ""
    if unit == "acres" and "acre" in text.lower():
        return text
    if unit == "acres" and text.endswith("%"):
        return f"{text[:-1].strip()} acres"
    if unit == "percent" and text.endswith("%"):
        return text
    return f"{text}{suffix}"


def format_cover_data(cover_data, *, unit: str = "acres") -> str:
    """Format land_cover or crop_cover for display.

    ReportAll land and crop cover values are acres, not percentages.
    """
    if not cover_data or cover_data == "-":
        return "-"

    if isinstance(cover_data, str):
        text = cover_data.strip()
        if not text or text == "-":
            return "-"
        if unit == "acres" and "%" in text and "acre" not in text.lower():
            return text.replace("%", " acres")
        return text

    if isinstance(cover_data, dict):
        formatted_items = []
        for cover_type, amount in cover_data.items():
            rendered = _format_cover_amount(amount, unit=unit)
            if rendered:
                formatted_items.append(f"{cover_type}: {rendered}")
        return "; ".join(formatted_items) if formatted_items else "-"

    return str(cover_data) if cover_data else "-"

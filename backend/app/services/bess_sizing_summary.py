"""Battery Sizing write-up from the saved BESS layout (the /bess/layout payload)."""

from __future__ import annotations

from typing import Any, Optional


def _num(value: Any) -> Optional[float]:
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _fmt(value: Optional[float], digits: int = 2) -> str:
    return f"{value:,.{digits}f}".rstrip("0").rstrip(".")


def build_battery_sizing_summary(data: dict[str, Any]) -> str:
    """A DDR-style paragraph stating the sizing the layout was built on; only facts it carries."""
    if not isinstance(data, dict) or data.get("available") is False or data.get("skipped"):
        return ""
    power = _num(data.get("energy_requirement_mw"))
    energy = _num(data.get("energy_backup_mwh"))
    buffer_pct = _num(data.get("energy_buffer_pct"))
    rte = _num(data.get("round_trip_efficiency_pct"))
    per_unit = _num(data.get("energy_per_container_mwh"))
    count = _num(data.get("num_containers"))
    layout = data.get("layout") if isinstance(data.get("layout"), dict) else {}
    rows, cols = _num(layout.get("rows")), _num(layout.get("cols"))
    config = str(data.get("configuration") or "").strip()
    product = " ".join(str(data.get(k)).strip() for k in ("manufacturer", "model") if data.get(k))

    parts = []
    if power is not None and energy is not None:
        duration = f" for a {config.lower()} discharge" if config else ""
        buffer = f", including a {_fmt(buffer_pct)}% energy buffer" if buffer_pct else ""
        parts.append(f"The Battery Energy Storage System (BESS) is sized to deliver {_fmt(power)} MW{duration}, "
                     f"which requires {_fmt(energy)} MWh of installed energy{buffer}.")
    elif energy is not None:
        parts.append(f"The Battery Energy Storage System (BESS) is sized for {_fmt(energy)} MWh of installed energy.")
    if product and per_unit and count:
        arrangement = f", arranged in {int(rows)} rows by {int(cols)} columns" if rows and cols else ""
        parts.append(f"The layout uses the {product} enclosure at {_fmt(per_unit)} MWh per unit, giving "
                     f"{int(count)} units{arrangement}.")
    elif product:
        parts.append(f"The layout is based on the {product} enclosure.")
    if rte:
        parts.append(f"A round-trip efficiency of {_fmt(rte)}% is assumed.")
    params = data.get("params") if isinstance(data.get("params"), dict) else {}
    road = _num(params.get("internalRoadWidthFt"))
    fence = _num(params.get("roadToFenceFt"))
    if road or fence:
        spacing = []
        if road:
            spacing.append(f"{_fmt(road)} ft internal access roads")
        if fence:
            spacing.append(f"{_fmt(fence)} ft from the perimeter road to the fence")
        parts.append(f"The arrangement allows for {' and '.join(spacing)}.")
    if not parts:
        return ""
    parts.append("Final sizing should be confirmed against the interconnection request, the selected integrator's "
                 "augmentation plan and the NFPA 855 / local fire code spacing requirements.")
    return " ".join(parts)

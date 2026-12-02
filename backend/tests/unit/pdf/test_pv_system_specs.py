"""PV System Design PDF: module and central inverter tables carry the datasheet values."""

from reportlab.platypus import Table

from tests.unit.pdf.helpers import make_state_manager, make_styles


def _flatten(flowables):
    out, stack = [], list(flowables)
    while stack:
        item = stack.pop(0)
        inner = getattr(item, "_content", None)
        if inner:
            stack[:0] = inner if isinstance(inner, list) else [inner]
            continue
        out.append(item)
    return out


def _tables(wattage, inverter_type="Central"):
    from app.api.v1.endpoints.pdf.pdf_models import PVSystemData, Section
    from app.api.v1.endpoints.pdf.pdf_pv_system_processor import PVSystemProcessor

    data = PVSystemData(
        dc_capacity_mw=168.0, ac_capacity_mw=118.8, dc_ac_ratio_achieved=1.41,
        selected_module={"wattage": wattage, "count": 287179, "manufacturer": "Q-cells",
                         "model": f"Q.PEAK DUO XL-G11 {wattage}W"},
        inverter_config={"type": inverter_type, "count": 27, "individual_capacity_kw": 4400.0, "total_capacity_mw": 118.8},
        system_summary={"land_area_acres": 588.0, "land_utilization_ratio": 1.0, "dc_capacity_per_acre": 0.29,
                        "system_efficiency": 0.71},
    )
    section = Section(sectionName="system-design-equipment", title="PV System Design", pvSystemData=data)
    flowables = _flatten(PVSystemProcessor(make_state_manager(), make_styles()).process_section(section))
    out = {}
    for table in (f for f in flowables if isinstance(f, Table)):
        rows = {c[0].getPlainText(): c[1].getPlainText() for c in table._cellvalues[1:] if len(c) == 2
                and hasattr(c[0], "getPlainText")}
        if "Cell Type" in rows:
            out["module"] = rows
        elif "Protection Class" in rows:
            out["inverter"] = rows
    return out


def test_module_table_matches_the_xl_g11_datasheet():
    module = _tables(585)["module"]
    assert module["Module Efficiency"] == "≥ 21.4%"
    assert (module["Voltage at Pmax (Vmpp)"], module["Current at Pmax (Impp)"]) == ("45.10 V", "12.97 A")
    assert (module["Open Circuit Voltage (Voc)"], module["Short Circuit Current (Isc)"]) == ("53.59 V", "13.57 A")
    assert (module["Dimensions"], module["Weight"]) == ("2416 × 1134 × 35 mm", "34.4 kg")


def test_a_stored_590_w_design_shows_no_invented_values():
    module = _tables(590)["module"]
    assert module["Power (Wp)"] == "590 W" and module["Voltage at Pmax (Vmpp)"] == "-"


def test_central_inverter_table_matches_the_sg4400ud_datasheet():
    inverter = _tables(585)["inverter"]
    assert inverter["Max Efficiency"] == "98.9%" and inverter["MPP Voltage Range"] == "915-1500 VDC"
    assert inverter["Max Input Current"] == "4 × 1226 A" and inverter["Independent MPP Inputs"] == "4"
    assert inverter["AC Power Rating"] == "4400 kVA @ 40 °C" and "Maximum DC Power" not in inverter


def test_new_designs_only_pick_xl_g11_wattages():
    import inspect

    from app.api.v1.endpoints import geoprocessing

    assert "available_modules = [570, 575, 580, 585]" in inspect.getsource(geoprocessing)

"""Request models for appendix figure pages.

One ``AppendixFigurePage`` describes one landscape appendix page: the figure
heading, the map, the legend, the map information box, the notes and the title
block. The composer turns a list of them into a PDF.
"""

from __future__ import annotations

import re
from typing import List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator

BrandKey = Literal["cir", "solargistix"]

_HEX = re.compile(r"^#[0-9a-fA-F]{6}$")


def _check_hex(value: Optional[str]) -> Optional[str]:
    if value is None:
        return value
    if not _HEX.match(value):
        raise ValueError("colour must be a #RRGGBB hex value")
    return value.upper()


LOGO_FILE_PATTERN = r"^[0-9a-f]{32}\.(png|jpg)$"


class Theme(BaseModel):
    """Look of the pages: company name, colours and logo. Makes a report white-label."""

    model_config = ConfigDict(extra="ignore")

    name: str = Field("Cleantech Industry Resources", min_length=1, max_length=80)
    wordmark: str = Field("CLEANTECH INDUSTRY RESOURCES", max_length=60, description="Shown when there is no logo")
    # CIR blue (#2DA9DE) for every blue on the page; the label cells are a light tint of it.
    primary: str = Field("#2DA9DE", description="Headings, frame, box titles, title-block labels")
    accent: str = Field("#2DA9DE", description="Rules, grid lines, page number")
    label_fill: str = Field("#E6F5FB", description="Title-block label cells")
    logo_builtin: Optional[Literal["cir"]] = Field("cir", description="A logo shipped with EPSA")
    logo_file_id: Optional[str] = Field(None, pattern=LOGO_FILE_PATTERN, description="An uploaded logo")

    _primary = field_validator("primary")(lambda v: _check_hex(v))
    _accent = field_validator("accent")(lambda v: _check_hex(v))
    _label = field_validator("label_fill")(lambda v: _check_hex(v))


BUILTIN_THEMES = {
    "cir": Theme(),
    "solargistix": Theme(
        name="Solargistix",
        wordmark="SOLARGISTIX",
        primary="#F58220",
        accent="#E97132",
        label_fill="#FDEBDC",
        logo_builtin=None,
    ),
    "white_label": Theme(
        name="Your Company",
        wordmark="YOUR COMPANY",
        primary="#2F5597",
        accent="#1F3864",
        label_fill="#DEE6F2",
        logo_builtin=None,
    ),
}


class LegendItem(BaseModel):
    """One legend row: a swatch and its label."""

    label: str = Field(..., min_length=1, max_length=80)
    kind: Literal["fill", "line", "dashed", "point"] = "fill"
    color: str = Field("#FF0000", description="Outline, line or point colour")
    fill: Optional[str] = Field(None, description="Fill colour for 'fill' items; empty means hollow")

    _color = field_validator("color")(_check_hex)
    _fill = field_validator("fill")(_check_hex)


class MapInformation(BaseModel):
    assessment_type: str = Field("Desktop Screening Only", max_length=60)
    coordinate_system: str = Field("NAD83 / UTM Zone 14N", max_length=60)
    coordinate_note: Optional[str] = Field(
        "Coordinate system to be verified against the source GIS data", max_length=90
    )


class TitleBlock(BaseModel):
    project: str = Field("", max_length=80)
    client: str = Field("", max_length=40)
    date: str = Field("", max_length=20)
    revision: str = Field("V0", max_length=12)
    prepared_by: str = Field("", max_length=20)
    checked_by: str = Field("", max_length=20)
    # Not printed in the title block; available to page text as {{location}}.
    location: str = Field("", max_length=80)


class AppendixFigurePage(BaseModel):
    """Everything printed on one appendix figure page."""

    brand: BrandKey = "cir"
    theme: Optional[Theme] = Field(None, description="Overrides brand when given")
    figure_id: str = Field(..., min_length=1, max_length=12, description="e.g. A1, C2.3")
    title: str = Field(..., min_length=1, max_length=120)
    appendix_title: str = Field("", max_length=120, description="e.g. Appendix A – Regional Location")
    legend: List[LegendItem] = Field(default_factory=list, max_length=16)
    map_information: MapInformation = Field(default_factory=MapInformation)
    notes: List[str] = Field(default_factory=list, max_length=8)
    title_block: TitleBlock = Field(default_factory=TitleBlock)
    page_number: Optional[int] = Field(None, ge=1, le=9999)
    map_image: Optional[str] = Field(
        None,
        description="Map as a data URL: image/png, image/jpeg or application/pdf (first page or map_pdf_page)",
    )
    map_pdf_page: int = Field(1, ge=1, le=500, description="Page of an uploaded PDF to use, 1-based")
    map_width_m: Optional[float] = Field(
        None, gt=0, le=20_000_000, description="Ground width shown by the map image, for the scale bar"
    )

    @field_validator("notes")
    @classmethod
    def _notes_not_too_long(cls, notes: List[str]) -> List[str]:
        cleaned = [n.strip() for n in notes if n and n.strip()]
        for note in cleaned:
            if len(note) > 400:
                raise ValueError("each note must be 400 characters or fewer")
        return cleaned


class AppendixPackRequest(BaseModel):
    pages: List[AppendixFigurePage] = Field(..., min_length=1, max_length=120)
    start_page: Optional[int] = Field(
        None, ge=1, le=9999, description="Number the pages from here; leave empty to keep each page's own number"
    )

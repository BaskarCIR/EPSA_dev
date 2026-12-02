"""Write the GeoServer symbol of every SLD rule as a plain SVG for the map panel legends.

The icons in ./icons are SVG templates (``param(fill) #757575`` etc.) that GeoServer fills from
each rule's ``?fill=&glyph=&stroke=`` query; browsers cannot read them as they are. This writes
one concrete SVG per rule to frontend/public/icon/dataset/<sld>/<n>.svg so the panel legend shows
the symbol the map draws.

Run from the repo root after changing an SLD or icon:
    python backend/scripts/geoserver/build_legend_icons.py
"""

from __future__ import annotations

import re
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

HERE = Path(__file__).resolve().parent
OUT = HERE.parents[2] / "frontend" / "public" / "icon" / "dataset"
SLDS = ("us_s_mining", "us_f_mineral_resource", "us_f_waterwells", "us_s_critical_hab_threatened_species")

RULE = re.compile(r"<Rule>(.*?)</Rule>", re.S)
TITLE = re.compile(r"<Title>([^<]*)</Title>")
HREF = re.compile(r'xlink:href="([^"]+\.svg[^"]*)"')
PARAM = re.compile(r"param\((fill|glyph|stroke)\)\s*(#[0-9A-Fa-f]{6})")


def render(template: str, values: dict[str, str]) -> str:
    return PARAM.sub(lambda m: values.get(m.group(1), m.group(2)), template)


def main() -> None:
    for name in SLDS:
        sld = (HERE / f"{name}.sld").read_text(encoding="utf-8")
        target = OUT / name
        target.mkdir(parents=True, exist_ok=True)
        n = 0
        for rule in RULE.findall(sld):
            href, title = HREF.search(rule), TITLE.search(rule)
            if not href:
                continue
            url = urlparse(href.group(1).replace("&amp;", "&"))
            values = {k: unquote(v[0]) for k, v in parse_qs(url.query).items()}
            template = (HERE / "icons" / url.path).read_text(encoding="utf-8")
            n += 1
            (target / f"{n}.svg").write_text(render(template, values), encoding="utf-8", newline="\n")
            print(f"/icon/dataset/{name}/{n}.svg  {title.group(1) if title else ''}")


if __name__ == "__main__":
    main()

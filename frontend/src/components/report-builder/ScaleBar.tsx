import type { CSSProperties } from "react";

import { niceScaleLength } from "./mapLayers";

/** The report font (as REPORT_FONT in FigurePage; not imported to avoid an import cycle). */
const REPORT_FONT = '"Avenir Next LT Pro", sans-serif';

/** Width of the map frame in page points (MAP_IMAGE_BOX in backend appendix_page.py). */
const MAP_FRAME_W = 605;

/** Page points to on-screen pixels at the editor's zoom (--s). */
const u = (n: number) => `calc(var(--s) * ${n}px)`;

/** The scale bar drawn at the bottom-left of the map, as in the exported PDF. */
export function ScaleBar({ widthM, frameWidth = MAP_FRAME_W }: { widthM: number | null | undefined; frameWidth?: number }) {
  if (!widthM || !Number.isFinite(widthM) || widthM <= 0) return null;
  const { metres, label } = niceScaleLength(widthM);
  const barW = (metres / widthM) * frameWidth;
  if (barW < 20 || barW > frameWidth * 0.6) return null; // same limits as the PDF
  const pad = 6;
  const labelW = label.length * 3.6; // close to Avenir 7 pt; only sizes the white box
  const boxW = barW + 2 * pad + labelW + 4;
  const seg = barW / 4;
  const text: CSSProperties = { position: "absolute", lineHeight: 1, whiteSpace: "nowrap", color: "#262626", fontFamily: REPORT_FONT };
  return (
    <div
      aria-label={`Scale bar: ${label}`}
      className="pointer-events-none"
      style={{
        position: "absolute",
        left: u(8),
        bottom: u(8),
        width: u(boxW),
        height: u(22),
        background: "rgba(255,255,255,0.85)",
        border: `${u(0.5)} solid rgba(0,0,0,0.4)`,
        boxSizing: "border-box",
        zIndex: 5,
      }}
    >
      {[0, 1, 2, 3].map((i) => (
        <div
          key={i}
          style={{
            position: "absolute",
            left: u(pad + i * seg),
            top: u(7),
            width: u(seg),
            height: u(4),
            background: i % 2 === 0 ? "#000" : "#fff",
            border: `${u(0.5)} solid #000`,
            boxSizing: "border-box",
          }}
        />
      ))}
      <span style={{ ...text, left: u(pad), top: u(14), fontSize: u(6), transform: "translateX(-50%)" }}>0</span>
      <span style={{ ...text, left: u(pad + barW + 4), top: u(5.5), fontSize: u(7) }}>{label}</span>
    </div>
  );
}

export default ScaleBar;

import JSZip from 'jszip';

/**
 * KMZ packaging for Google Earth exports, drawn in the browser.
 *
 * Mirrors backend/app/services/kmz_export.py (used for the constraint map
 * export): the CIR logo top left, the EPSA logo top right and a legend bottom
 * right, as screen overlays that stay fixed while the user pans. Keep the
 * layout constants in step with that module.
 */

export interface KmzLegendItem {
  label: string;
  color: string;
  isStroke?: boolean;
}

export interface KmzLegendSection {
  title: string;
  items: KmzLegendItem[];
}

interface OverlayImage {
  png: Blob;
  width: number;
  height: number;
}

const CIR_LOGO_SRC = '/img/cir-logo.png';
const EPSA_LOGO_SRC = '/img/EPSA-logo-black.png';
const CIR_LOGO_HREF = 'files/cir-logo.png';
const EPSA_LOGO_HREF = 'files/epsa-logo.png';
const LEGEND_HREF = 'files/legend.png';

export const KMZ_MIME_TYPE = 'application/vnd.google-earth.kmz';

// Images are drawn at 2x and shown at 1x so they stay sharp on high-DPI screens.
const SCALE = 2;
const LOGO_HEIGHT = 40;
const LOGO_PADDING = 8;
const EDGE_INSET = 12;
// Clears Google Earth's navigation controls in the top-right corner.
const EPSA_LOGO_RIGHT_INSET = 110;
// Clears the "Google Earth" watermark and status bar at the bottom.
const LEGEND_BOTTOM_OFFSET = 64;
const FONT_FAMILY = '"Avenir Next LT Pro", "Segoe UI", Arial, sans-serif';

/** The project name as a filename, minus characters Windows/macOS reject. */
export const kmzFilename = (projectName: string): string => {
  // eslint-disable-next-line no-control-regex
  const name = projectName.replace(/[\\/:*?"<>|\x00-\x1f]/g, '').trim().replace(/\.+$/, '');
  return `${name || 'EPSA Project'}.kmz`;
};

const loadImage = (src: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Failed to load ${src}`));
    image.src = src;
  });

const toOverlay = (canvas: HTMLCanvasElement): Promise<OverlayImage> =>
  new Promise((resolve, reject) => {
    canvas.toBlob((png) => {
      if (!png) return reject(new Error('Failed to encode overlay image'));
      resolve({ png, width: canvas.width / SCALE, height: canvas.height / SCALE });
    }, 'image/png');
  });

const roundRect = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) => {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
};

/** Draw a logo on a light rounded panel so it reads over satellite imagery. */
const renderLogo = async (src: string): Promise<OverlayImage> => {
  const logo = await loadImage(src);
  const logoH = LOGO_HEIGHT * SCALE;
  // Even widths keep the 1x display size a whole number of pixels.
  const logoW = Math.round((logo.naturalWidth * logoH) / logo.naturalHeight / 2) * 2;
  const pad = LOGO_PADDING * SCALE;

  const canvas = document.createElement('canvas');
  canvas.width = logoW + 2 * pad;
  canvas.height = logoH + 2 * pad;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  roundRect(ctx, 0, 0, canvas.width, canvas.height, 6 * SCALE);
  ctx.fill();
  ctx.drawImage(logo, pad, pad, logoW, logoH);
  return toOverlay(canvas);
};

/** Draw the legend panel in the style of EPSA's on-map legend. */
const renderLegend = async (sections: KmzLegendSection[]): Promise<OverlayImage> => {
  const titleFont = `600 ${13 * SCALE}px ${FONT_FAMILY}`;
  const itemFont = `${12 * SCALE}px ${FONT_FAMILY}`;
  await Promise.all([document.fonts?.load(titleFont), document.fonts?.load(itemFont)]).catch(() => undefined);

  const pad = 12 * SCALE, rowH = 20 * SCALE, titleH = 22 * SCALE, gap = 8 * SCALE;
  const swatchW = 18 * SCALE, swatchH = 12 * SCALE, labelX = 26 * SCALE;

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  let textW = 0;
  sections.forEach(({ title, items }) => {
    ctx.font = titleFont;
    textW = Math.max(textW, ctx.measureText(title).width);
    ctx.font = itemFont;
    items.forEach((item) => { textW = Math.max(textW, labelX + ctx.measureText(item.label).width); });
  });
  canvas.width = Math.ceil(textW / 2) * 2 + 2 * pad;
  canvas.height = 2 * pad + sections.reduce((h, s) => h + titleH + s.items.length * rowH, 0) + gap * (sections.length - 1);

  ctx.fillStyle = 'rgba(24, 24, 27, 0.84)';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = SCALE;
  roundRect(ctx, SCALE / 2, SCALE / 2, canvas.width - SCALE, canvas.height - SCALE, 8 * SCALE);
  ctx.fill();
  ctx.stroke();

  ctx.textBaseline = 'middle';
  let y = pad;
  sections.forEach(({ title, items }) => {
    ctx.font = titleFont;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(title, pad, y + titleH / 2);
    y += titleH;
    ctx.font = itemFont;
    items.forEach((item) => {
      const mid = y + rowH / 2;
      if (item.isStroke) {
        ctx.strokeStyle = item.color;
        ctx.lineWidth = 3 * SCALE;
        ctx.beginPath();
        ctx.moveTo(pad, mid);
        ctx.lineTo(pad + swatchW, mid);
        ctx.stroke();
      } else {
        ctx.fillStyle = item.color;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
        ctx.lineWidth = SCALE;
        roundRect(ctx, pad, mid - swatchH / 2, swatchW, swatchH, 2 * SCALE);
        ctx.fill();
        ctx.stroke();
      }
      ctx.fillStyle = '#EBEBEB';
      ctx.fillText(item.label, pad + labelX, mid);
      y += rowH;
    });
    y += gap;
  });
  return toOverlay(canvas);
};

const screenOverlay = (name: string, href: string, image: OverlayImage, overlayXY: string, screenXY: string) => `
  <ScreenOverlay>
    <name>${name}</name>
    <Icon><href>${href}</href></Icon>
    ${overlayXY}
    ${screenXY}
    <size x="${image.width}" y="${image.height}" xunits="pixels" yunits="pixels"/>
  </ScreenOverlay>`;

/**
 * Package a KML document as a KMZ with the logo and legend overlays.
 * The overlays are inserted right after the KML's opening <Document> tag.
 */
export const buildKmz = async (kml: string, legendSections: KmzLegendSection[]): Promise<Blob> => {
  const sections = legendSections.filter((s) => s.items.length > 0);
  const [cirLogo, epsaLogo, legend] = await Promise.all([
    renderLogo(CIR_LOGO_SRC),
    renderLogo(EPSA_LOGO_SRC),
    sections.length ? renderLegend(sections) : Promise.resolve(null),
  ]);

  const overlays = [
    screenOverlay('CIR Logo', CIR_LOGO_HREF, cirLogo,
      '<overlayXY x="0" y="1" xunits="fraction" yunits="fraction"/>',
      `<screenXY x="${EDGE_INSET}" y="${EDGE_INSET}" xunits="pixels" yunits="insetPixels"/>`),
    screenOverlay('EPSA Logo', EPSA_LOGO_HREF, epsaLogo,
      '<overlayXY x="1" y="1" xunits="fraction" yunits="fraction"/>',
      `<screenXY x="${EPSA_LOGO_RIGHT_INSET}" y="${EDGE_INSET}" xunits="insetPixels" yunits="insetPixels"/>`),
    legend ? screenOverlay('Legend', LEGEND_HREF, legend,
      '<overlayXY x="1" y="0" xunits="fraction" yunits="fraction"/>',
      `<screenXY x="${EDGE_INSET}" y="${LEGEND_BOTTOM_OFFSET}" xunits="insetPixels" yunits="pixels"/>`) : '',
  ].join('');

  const zip = new JSZip();
  // Google Earth reads the first .kml entry, so doc.kml must come first.
  zip.file('doc.kml', kml.replace(/<Document>/, `<Document>${overlays}`));
  zip.file(CIR_LOGO_HREF, cirLogo.png);
  zip.file(EPSA_LOGO_HREF, epsaLogo.png);
  if (legend) zip.file(LEGEND_HREF, legend.png);
  return zip.generateAsync({ type: 'blob', mimeType: KMZ_MIME_TYPE, compression: 'DEFLATE' });
};

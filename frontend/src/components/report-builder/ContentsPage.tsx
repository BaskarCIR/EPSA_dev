import { useEffect, useMemo, useState, type CSSProperties, type KeyboardEvent } from "react";

import { contentsOf, type ContentsPage, type FileScope, type ReportDocument } from "@/services/reportBuilder";
import { EditableText } from "./EditableText";
import { PAGE_H, PAGE_W, REPORT_FONT, ThemeLogo } from "./FigurePage";
import { CONTENTS_UID } from "./pageNumbers";
import { fillVariables, variableValues } from "./variables";

/** `n` points on the page, in screen pixels. */
const u = (n: number) => `calc(var(--s) * ${n}px)`;

function box(x0: number, top: number, x1: number, bottom: number): CSSProperties {
  return { position: "absolute", left: u(x0), top: u(top), width: u(x1 - x0), height: u(bottom - top) };
}

/* Geometry mirrors backend appendix_page.py (_draw_contents_page). */
const LEFT = 132;
const RIGHT = 648;
const FIRST_ROW = 243;
const LAST_ROW = 490;
const ROW_GAP = 30;

/** 30 pt between rows, closer when many sections would run past the footer. */
export function contentsRowGap(count: number): number {
  return count <= 1 ? ROW_GAP : Math.min(ROW_GAP, (LAST_ROW - FIRST_ROW) / (count - 1));
}

export interface ContentsEntry {
  key: string;
  label: string;
  page: number;
  /** The appendix's first page in the report; the row links to it. */
  firstUid: string;
}

/** One row per section that has pages in the report; mirrors backend contents_entries. */
export function contentsEntries(doc: ReportDocument, numbers: Map<string, number | null>): ContentsEntry[] {
  const values = variableValues(doc);
  const entries: ContentsEntry[] = [];
  for (const section of doc.sections) {
    const first = doc.figures.find((f) => f.appendix === section.key && numbers.get(f.uid) != null);
    if (!first) continue;
    const title = fillVariables(section.title, values).trim();
    const label = !title
      ? `Appendix ${section.key}`
      : title.toLowerCase().startsWith("appendix")
        ? title
        : `Appendix ${section.key} - ${title}`;
    entries.push({ key: section.key, label, page: numbers.get(first.uid)!, firstUid: first.uid });
  }
  return entries;
}

/**
 * A page number that can be typed over. Changing it moves the report's first page
 * so this entry lands on the new number; every other number follows.
 */
function PageNumberField({
  value,
  onCommit,
  ariaLabel,
  style,
  prefix = "",
  readOnly,
}: {
  value: number;
  onCommit: (n: number) => void;
  ariaLabel: string;
  style: CSSProperties;
  prefix?: string;
  readOnly?: boolean;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = () => {
    const n = Number.parseInt(text, 10);
    if (Number.isFinite(n) && n !== value) onCommit(n);
    else setText(String(value));
  };
  return (
    <span style={{ display: "inline-flex", alignItems: "baseline", whiteSpace: "nowrap", ...style }}>
      {prefix}
      <input
        value={text}
        readOnly={readOnly}
        inputMode="numeric"
        aria-label={ariaLabel}
        title={readOnly ? undefined : "Type a page number: the pages before and after it renumber to match"}
        onChange={(e) => setText(e.target.value.replace(/[^0-9]/g, "").slice(0, 4))}
        onBlur={commit}
        onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            setText(String(value));
            e.currentTarget.blur();
          }
        }}
        className="min-w-0 rounded-[2px] border-0 bg-transparent p-0 outline-none hover:bg-sky-500/10 focus:bg-sky-500/10 focus:outline focus:outline-1 focus:outline-sky-500/60"
        style={{ width: `${Math.max(1, text.length) + 0.4}ch`, font: "inherit", color: "inherit", textAlign: "right" }}
      />
    </span>
  );
}

interface Props {
  document: ReportDocument;
  scope: FileScope;
  /** Page numbers by uid (CONTENTS_UID for this page). */
  numbers: Map<string, number | null>;
  readOnly: boolean;
  update: (edit: (draft: ReportDocument) => void) => void;
  onOpenAppendix: (figureUid: string) => void;
}

/** The "Appendices" list: the report's first page, edited in place like the figure pages. */
export function ContentsPageView({ document: doc, scope, numbers, readOnly, update, onOpenAppendix }: Props) {
  const contents = contentsOf(doc);
  const theme = doc.theme;
  const values = useMemo(() => variableValues(doc), [doc]);
  const fill = (text: string) => fillVariables(text, values);
  const entries = useMemo(() => contentsEntries(doc, numbers), [doc, numbers]);
  const ownNumber = numbers.get(CONTENTS_UID) ?? null;
  const gap = contentsRowGap(entries.length);
  const size = gap >= 22 ? 11 : Math.max(7, gap * 0.5);

  const set = (key: keyof Omit<ContentsPage, "include">) => (value: string) =>
    update((d) => void (d.contents = { ...contentsOf(d), [key]: value }));
  /** Move the first page so that a page now numbered `current` becomes `wanted`. */
  const renumber = (current: number, wanted: number) =>
    update((d) => void (d.start_page = Math.min(9999, Math.max(1, d.start_page + wanted - current))));

  const text = (key: keyof Omit<ContentsPage, "include">, label: string, style: CSSProperties, maxLength: number) =>
    readOnly ? (
      <div style={style}>{fill(contents[key])}</div>
    ) : (
      <EditableText value={contents[key]} onChange={set(key)} ariaLabel={label} maxLength={maxLength} display={fill} style={style} />
    );

  return (
    <div
      className="relative select-text bg-white shadow-md"
      style={{ width: u(PAGE_W), height: u(PAGE_H), fontFamily: REPORT_FONT, color: "#000", colorScheme: "light", opacity: contents.include ? 1 : 0.45 }}
    >
      <div style={{ ...box(0, 0, PAGE_W, 10), background: theme.accent }} />
      <div style={{ ...box(28, 20, 128, 72), display: "flex", alignItems: "center", justifyContent: "flex-start" }}>
        <ThemeLogo theme={theme} scope={scope} fontSize={u(13)} />
      </div>
      <div style={{ ...box(420, 38, 738, 54), color: theme.accent, fontStyle: "italic", fontSize: u(11), textAlign: "right", whiteSpace: "nowrap", overflow: "hidden" }}>
        {doc.title_block.project}
      </div>

      <div style={{ ...box(70, 96, 710, 132), display: "flex", alignItems: "center" }}>
        {text("title", "Contents page title", { color: theme.primary, fontWeight: 700, fontSize: u(29), textAlign: "center", lineHeight: 1.1 }, 60)}
      </div>
      <div style={{ ...box(70, 140, 710, 160), display: "flex", alignItems: "center" }}>
        {text("subtitle", "Contents page subtitle", { color: "#000", fontWeight: 700, fontSize: u(13), textAlign: "center" }, 120)}
      </div>

      <div style={{ ...box(LEFT, 205, RIGHT, 221), display: "flex", alignItems: "center", gap: u(12), color: theme.primary, fontWeight: 700, fontSize: u(11) }}>
        <div style={{ flex: 1 }}>{text("heading", "Contents list heading", { color: theme.primary, fontWeight: 700, fontSize: u(11) }, 60)}</div>
        <div style={{ width: u(110) }}>
          {text("page_heading", "Page number heading", { color: theme.primary, fontWeight: 700, fontSize: u(11), textAlign: "right" }, 20)}
        </div>
      </div>

      {entries.length === 0 ? (
        <div style={{ ...box(LEFT, FIRST_ROW - 8, RIGHT, FIRST_ROW + 8), color: "#8C8C8C", fontStyle: "italic", fontSize: u(10) }}>
          No figures are included in the report yet.
        </div>
      ) : null}
      {entries.map((entry, index) => {
        const mid = FIRST_ROW + index * gap;
        return (
          <div key={entry.key} style={{ ...box(LEFT, mid - size * 0.75, RIGHT, mid + size * 0.75), display: "flex", alignItems: "center", gap: u(24), fontSize: u(size) }}>
            <button
              type="button"
              onClick={() => onOpenAppendix(entry.firstUid)}
              title={`Go to Appendix ${entry.key} (page ${entry.page})`}
              className="min-w-0 cursor-pointer truncate text-left underline decoration-1 underline-offset-2 hover:text-sky-700"
              style={{ font: "inherit", color: "#000", background: "none", border: 0, padding: 0 }}
            >
              {entry.label}
            </button>
            <span style={{ marginLeft: "auto", flex: "none" }}>
              <PageNumberField
                value={entry.page}
                prefix="....."
                readOnly={readOnly}
                ariaLabel={`Page number of Appendix ${entry.key}`}
                onCommit={(n) => renumber(entry.page, n)}
                style={{ fontSize: u(size) }}
              />
            </span>
          </div>
        );
      })}

      {ownNumber !== null ? (
        <div style={{ ...box(19, 512, 200, 524), color: theme.accent, fontSize: u(8) }}>
          <PageNumberField value={ownNumber} prefix="Page | " readOnly={readOnly} ariaLabel="Contents page number"
            onCommit={(n) => renumber(ownNumber, n)} style={{ fontSize: u(8) }} />
        </div>
      ) : null}
      <div style={{ ...box(360, 510, 760, 525), display: "flex", alignItems: "center" }}>
        {text("footer", "Contents page footer", { color: theme.accent, fontSize: u(9), textAlign: "right" }, 80)}
      </div>
    </div>
  );
}

export default ContentsPageView;

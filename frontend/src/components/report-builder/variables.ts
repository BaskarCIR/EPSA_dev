import type { ReportDocument, TitleBlock } from "@/services/reportBuilder";

/**
 * Project variables: values entered once (Project details) and used in any
 * page text as {{key}}. Mirrors backend document.py (fill_variables).
 */

export interface BuiltinVariable {
  key: string;
  label: string;
  /** Title-block field it is stored in; company comes from the theme. */
  field: keyof TitleBlock | "company";
  hint?: string;
}

export const BUILTIN_VARIABLES: BuiltinVariable[] = [
  { key: "project", label: "Project", field: "project", hint: "Printed in the title block" },
  { key: "client", label: "Client", field: "client", hint: "Printed in the title block" },
  { key: "location", label: "Location", field: "location", hint: "County and state; not printed unless used" },
  { key: "date", label: "Date", field: "date", hint: "Printed in the title block" },
  { key: "revision", label: "Revision", field: "revision", hint: "Printed in the title block" },
  { key: "prepared_by", label: "Prepared by", field: "prepared_by", hint: "Printed in the title block" },
  { key: "checked_by", label: "Checked by", field: "checked_by", hint: "Printed in the title block" },
  { key: "company", label: "Company", field: "company", hint: "From the theme" },
];

const BUILTIN_KEYS = new Set(BUILTIN_VARIABLES.map((v) => v.key));
const TOKEN = /\{\{\s*([A-Za-z][A-Za-z0-9_]*)\s*\}\}/g;

export function variableValues(
  doc: Pick<ReportDocument, "title_block" | "theme" | "variables" | "facts">
): Record<string, string> {
  const values: Record<string, string> = {};
  for (const v of BUILTIN_VARIABLES) {
    values[v.key] = v.field === "company" ? doc.theme.name : String(doc.title_block[v.field] ?? "");
  }
  Object.assign(values, doc.facts ?? {});
  for (const v of doc.variables ?? []) values[v.key] = v.value;
  return values;
}

/** {{key}} -> value (case-insensitive); unknown names stay as written. */
export function fillVariables(text: string, values: Record<string, string>): string {
  if (!text || !text.includes("{{")) return text;
  const lookup = new Map(Object.entries(values).map(([k, v]) => [k.toLowerCase(), v]));
  return text.replace(TOKEN, (match, key: string) => lookup.get(key.toLowerCase()) ?? match);
}

export function hasVariables(text: string | null | undefined): boolean {
  return Boolean(text && /\{\{\s*[A-Za-z][A-Za-z0-9_]*\s*\}\}/.test(text));
}

/** A valid, unused key for a new custom variable, made from its label. */
export function keyForLabel(label: string, taken: Iterable<string>): string {
  const used = new Set([...taken, ...BUILTIN_KEYS]);
  let base = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 28);
  if (!/^[a-z]/.test(base)) base = `var_${base}`.slice(0, 28);
  if (!base || base === "var_") base = "value";
  let key = base;
  for (let n = 2; used.has(key); n++) key = `${base}_${n}`;
  return key;
}

export function isBuiltinKey(key: string): boolean {
  return BUILTIN_KEYS.has(key);
}

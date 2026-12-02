/**
 * Map notes are kept to 400 characters (document.py does the same). A longer note ends at its
 * last full sentence, or at a word with "…", never mid-word ("mapped within th").
 */
export function clipSentences(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const cut = text.slice(0, limit);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("; "));
  if (end >= Math.floor(limit / 2)) return cut.slice(0, end + 1).replace(/;$/, "") + (cut[end] === "." ? "" : ".");
  const space = cut.slice(0, limit - 1).lastIndexOf(" ");
  return (space > 0 ? cut.slice(0, space) : cut.slice(0, limit - 1)).replace(/[ ,;:]+$/, "") + "…";
}

export const ensureSentenceEnding = (text: string): string => {
  const t = text.trim();
  if (!t) return '';
  if (/[.!?…][\s]*$/u.test(t)) return t;
  const last = t[t.length - 1];
  if (/[a-zA-Z0-9]/.test(last)) {
    return `${t}.`;
  }
  if (last === '"' && t.length >= 2 && /[a-zA-Z0-9]/.test(t[t.length - 2])) {
    return `${t.slice(0, -1)}."`;
  }
  return t;
};

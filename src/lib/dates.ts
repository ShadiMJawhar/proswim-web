// Site-wide date display. Every page renders dates through these so the
// format is one decision, not one per screen: dd/mm/yyyy (plus HH:mm for
// timestamps). Never use toLocaleDateString() directly in a page.

const pad = (n: number) => String(n).padStart(2, '0');

/** Parse anything the API hands back (ISO string, Date, epoch) or null if invalid. */
export function toDate(v: unknown): Date | null {
  if (v == null || v === '') return null;
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v;
  const text = String(v);
  // A bare yyyy-mm-dd is a calendar day. new Date() reads it as UTC midnight, so
  // anyone west of UTC saw the previous day (30/11 shown as 29/11). Build it in
  // local time instead. East of UTC (Lebanon) the result is the same day as before.
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (m) {
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]) ? d : null;
  }
  const d = new Date(text);
  return isNaN(d.getTime()) ? null : d;
}

/** dd/mm/yyyy, or `fallback` when the value isn't a valid date. */
export function fmtDate(v: unknown, fallback = '-'): string {
  const d = toDate(v);
  return d ? `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}` : fallback;
}

/** dd/mm/yyyy HH:mm, for audit trails and sent/filled timestamps. */
export function fmtDateTime(v: unknown, fallback = '-'): string {
  const d = toDate(v);
  return d ? `${fmtDate(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}` : fallback;
}

// Payroll change log (payroll-lock/DESIGN.md §3.2, user 2026-11-28: "every
// recalculation logged, every refresh, everything"). Reads tbl_Payroll_ChangeLog
// through GET /api/portal/payroll/changes for one payroll month and groups the
// rows by operation (one portal request, or one old-system save, is one batch),
// newest first. Month and filters live in the URL (?sheet=&coach=&kind=&source=&q=)
// so the sheet and the coach card can link straight to a coach's changes.

import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, AlertTriangle, Download, Info, Loader2, RefreshCw, Search, X } from 'lucide-react';
import { apiRequest, getStoredUser } from '../api/portalApi';
import { PageHero } from '../components/PageHero';
import { SmartBack } from '../components/SmartBack';
import { fmtDate, fmtDateTime } from '../lib/dates';
import { NEW_TAB } from '../lib/history';
import { useUrlParam, useUrlPatch } from '../lib/urlState';
import {
  MONTH_NAMES, csvCell, friendlyField, fmtLogValue, valueTrend,
  type ChangeItem, type ChangesPeriod, type ChangesResponse,
} from '../lib/payrollLock';

type Row = Record<string, unknown>;
type TsOption = { id: number; label: string };

// One month of a busy payroll stays well under this; the API caps at 10000.
const LIMIT = 10000;

// Kind chips; a chip can stand for several log kinds.
const KIND_CHIPS: { key: string; label: string; kinds: string[] }[] = [
  { key: 'Recalculate', label: 'Recalculate', kinds: ['Recalculate', 'Recalculate (one coach)'] },
  { key: 'Payroll', label: 'Payroll', kinds: ['Payroll'] },
  { key: 'Adjust', label: 'Fixed amount', kinds: ['Adjust'] },
  { key: 'Hours', label: 'Hours', kinds: ['Hours'] },
  { key: 'Paid', label: 'Paid', kinds: ['Paid'] },
  { key: 'NoWork', label: 'NoWork', kinds: ['NoWork'] },
  { key: 'Absence', label: 'Absence', kinds: ['Absence'] },
  { key: 'Add-on', label: 'Add-on', kinds: ['Add-on'] },
  { key: 'Expense', label: 'Expense', kinds: ['Expense'] },
  { key: 'Coach pay', label: 'Coach pay', kinds: ['Coach pay'] },
  { key: 'Timesheet', label: 'Timesheet', kinds: ['Timesheet'] },
  { key: 'Lock', label: 'Lock/Unlock', kinds: ['Lock', 'Unlock'] },
  { key: 'Blocked', label: 'Blocked', kinds: ['Blocked'] },
  { key: 'Preview', label: 'Preview', kinds: ['Preview'] },
];

function chipMatches(key: string, kind: string): boolean {
  const chip = KIND_CHIPS.find((c) => c.key === key);
  if (!chip) return kind === key;
  return chip.kinds.includes(kind) || (key === 'Recalculate' && kind.startsWith('Recalculate'));
}

const SOURCES = [
  { value: '', label: 'All sources' },
  { value: 'New portal', label: 'New portal' },
  { value: 'Old system', label: 'Old system' },
];

const pad = (n: number) => String(n).padStart(2, '0');
/** dd/MM/yyyy HH:mm:ss */
function fmtStamp(v: string | null | undefined): string {
  if (!v) return '-';
  const d = new Date(v);
  if (isNaN(d.getTime())) return String(v);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** Month picker entry, named from the sheet's END date ("November 2026 (#91)"). */
function tsOption(t: Row): TsOption {
  const id = Number(t.TimesheetID ?? t.TimeSheetID ?? 0);
  const end = t.TimesheetEndDate ? new Date(String(t.TimesheetEndDate)) : null;
  let label: string;
  if (end && !isNaN(end.getTime())) label = `${MONTH_NAMES[end.getMonth()]} ${end.getFullYear()}`;
  else {
    const m = Number(t.TimesheetMonth), y = Number(t.TimesheetYr);
    label = m >= 1 && m <= 12 && y ? `${MONTH_NAMES[m - 1]} ${y}` : 'Timesheet';
  }
  return { id, label: `${label} (#${id})` };
}

// ── Grouping: one card per operation ─────────────────────────────────────────
type Tone = 'recalc' | 'lock' | 'blocked' | 'failed' | 'quiet' | 'edit';
interface Group {
  key: string;
  all: ChangeItem[];
  at: string;
  title: string;
  tone: Tone;
  who: { name: string | null; guessed: boolean; oldSystem: boolean };
  sources: string[];
  url: string | null;
}

const ENTITY: Record<string, [string, string]> = {
  tbl_Coaches_Attendance: ['Absence', 'absences'],
  tbl_TimeSheet_Addons: ['Add-on', 'add-ons'],
  tbl_Expenses: ['Expense', 'expenses'],
  tbl_TimeSheet: ['Payroll sheet', 'payroll sheets'],
  tbl_Coaches: ['Coach', 'coaches'],
};
const VERB: Record<string, string> = { Insert: 'added', Update: 'updated', Delete: 'deleted' };
// Which table names a mixed batch (e.g. a payroll row save that also writes the coach salary).
const TABLE_PRIORITY = ['tbl_TimeSheet_Payroll', 'tbl_TimeSheet_Addons', 'tbl_Coaches_Attendance', 'tbl_Expenses', 'tbl_TimeSheet', 'tbl_Coaches'];

const isSummaryRow = (it: ChangeItem) => !it.field && it.action !== 'Insert' && it.action !== 'Delete';
const isRecalc = (it: ChangeItem) => it.kind.startsWith('Recalculate');
const coachCount = (n: number) => `${n} ${n === 1 ? 'coach' : 'coaches'}`;

/** Coaches whose payroll the recalculation rows of a batch changed (falls back to the summary note). */
function recalcCoaches(all: ChangeItem[]): { n: number; names: string[]; summary: ChangeItem | undefined } {
  const rows = all.filter(isRecalc);
  const summary = rows.find((i) => !i.field && ['Run', 'Skipped', 'Failed'].includes(i.action));
  const ids = new Map<string, string>();
  for (const i of rows) {
    if (!i.field && i.action !== 'Insert' && i.action !== 'Delete') continue;
    ids.set(String(i.coachId ?? i.recordId ?? i.logId), i.coachName ?? '');
  }
  let n = ids.size;
  if (!n && summary) {
    const m = /^(\d+)\s+coach/i.exec(summary.note ?? '');
    if (m) n = Number(m[1]);
  }
  return { n, names: [...ids.values()].filter(Boolean), summary };
}

function recalcTitle(all: ChangeItem[]): string {
  const { n, names, summary } = recalcCoaches(all);
  const oneCoach = all.some((i) => i.kind === 'Recalculate (one coach)');
  const base = oneCoach ? 'Recalculation (one coach)' : 'Recalculation';
  if (summary?.action === 'Skipped') {
    const note = summary.note ?? '';
    return /closed/i.test(note) ? `${base} skipped (sheet Closed)` : /does not exist/i.test(note) ? `${base} skipped (sheet does not exist)` : `${base} skipped`;
  }
  if (summary?.action === 'Failed') return `${base} failed`;
  if (!n) return `${base} — no changes`;
  if (oneCoach && n === 1 && names[0]) return `${base} — ${names[0]}`;
  return `${base} — ${coachCount(n)} changed`;
}

function payrollRowTitle(rows: ChangeItem[]): string {
  const names = [...new Set(rows.map((i) => i.coachName || (i.coachId ? `Coach #${i.coachId}` : '')).filter(Boolean))];
  const who = names.length === 1 ? names[0] : names.length > 1 ? coachCount(names.length) : 'a coach';
  if (rows.some((i) => i.action === 'Insert')) return `Payroll row added — ${who}`;
  if (rows.some((i) => i.action === 'Delete')) return `Payroll row removed — ${who}`;
  const kinds = new Set(rows.map((i) => i.kind));
  const only = (k: string) => kinds.size === 1 && kinds.has(k);
  if (only('Paid')) {
    const vals = new Set(rows.filter((i) => i.field === 'PayrollIndivPaid').map((i) => i.new));
    return vals.size === 1 ? `${vals.has('1') ? 'Marked paid' : 'Marked unpaid'} — ${who}` : `Paid changed — ${who}`;
  }
  if (only('NoWork')) {
    const vals = new Set(rows.filter((i) => i.field === 'PayrollIndivNoWork').map((i) => i.new));
    return vals.size === 1 ? `${vals.has('1') ? 'Marked No work' : 'No work removed'} — ${who}` : `No work changed — ${who}`;
  }
  if (only('Hours')) return `Hours changed — ${who}`;
  return `Payroll changed — ${who}`;
}

function groupTitle(all: ChangeItem[]): string {
  const find = (kind: string) => all.find((i) => i.kind === kind);
  const lock = find('Lock');
  if (lock) {
    if (lock.action === 'Failed') return 'Payroll lock failed';
    if (!all.some(isRecalc)) return 'Payroll locked';
    const { n, summary } = recalcCoaches(all);
    if (summary?.action === 'Skipped') return 'Payroll locked — final recalculation skipped (sheet Closed)';
    return n ? `Payroll locked — final recalculation changed ${coachCount(n)}` : 'Payroll locked — final recalculation: no changes';
  }
  const unlock = find('Unlock');
  if (unlock) {
    // A failed unlock changed nothing (its note says why); never title it "unlocked".
    if (unlock.action === 'Failed') return 'Payroll unlock failed';
    const m = /Reason:\s*([\s\S]+)$/.exec(unlock.note ?? '');
    return m ? `Payroll unlocked: ${m[1].trim()}` : 'Payroll unlocked';
  }
  const blocked = find('Blocked');
  if (blocked) return `Blocked: ${(blocked.note || "a change to a locked month was refused").replace(/^LOCKED:\s*/i, '')}`;
  const preview = find('Preview');
  if (preview) {
    if (preview.action === 'Failed') return 'Process preview failed';
    const t = (preview.note ?? '').replace(/^Preview:\s*/i, '').trim();
    return t ? `Process preview — ${t}` : 'Process preview';
  }
  // An amount a Site Master fixed for the month: the API's own sentence says it all.
  if (find('Adjust')) return all.find((i) => i.kind === 'Adjust' && !i.field && i.note)?.note ?? 'Amount fixed for the month';
  if (find('Install')) return 'Change log installed (backup of the original recalculation)';
  if (all.some(isRecalc)) return recalcTitle(all);

  // A record edit: name it after its main table.
  const table = TABLE_PRIORITY.find((t) => all.some((i) => i.table === t)) ?? all[0]?.table ?? '';
  const rows = all.filter((i) => i.table === table);
  if (table === 'tbl_TimeSheet_Payroll') return payrollRowTitle(rows);
  const action = rows.some((i) => i.action === 'Insert') ? 'Insert' : rows.some((i) => i.action === 'Delete') ? 'Delete' : 'Update';
  const verb = VERB[action] ?? 'changed';
  if (table === 'tbl_TimeSheet' && action === 'Update') {
    const st = rows.find((i) => i.field === 'TimesheetStatus');
    if (st) return `Payroll sheet status: ${st.old ?? '—'} → ${st.new ?? '—'}`;
  }
  if (table === 'tbl_Coaches') {
    const name = rows.find((i) => i.coachName)?.coachName;
    return `Coach pay ${verb}${name ? `: ${name}` : ''}`;
  }
  const [one, many] = ENTITY[table] ?? ['Record', 'records'];
  const ids = [...new Set(rows.map((i) => i.recordId).filter((x): x is number => x != null))];
  if (ids.length === 1) return `${one} #${ids[0]} ${verb}`;
  if (ids.length > 1) return `${ids.length} ${many} ${verb}`;
  return `${one} ${verb}`;
}

function groupTone(all: ChangeItem[]): Tone {
  if (all.some((i) => i.kind === 'Blocked')) return 'blocked';
  // A failed lock, unlock, preview or recalculation (nothing changed) is not a lock event.
  if (all.some((i) => i.action === 'Failed')) return 'failed';
  if (all.some((i) => i.kind === 'Lock' || i.kind === 'Unlock')) return 'lock';
  if (all.some(isRecalc)) return 'recalc';
  if (all.some((i) => i.kind === 'Preview' || i.kind === 'Install')) return 'quiet';
  return 'edit';
}

function buildGroups(items: ChangeItem[]): Group[] {
  const byKey = new Map<string, ChangeItem[]>();
  for (const it of items) { // newest first, so groups come out newest first
    const k = it.batchId ? `b:${it.batchId}` : `l:${it.logId}`;
    const list = byKey.get(k);
    if (list) list.push(it); else byKey.set(k, [it]);
  }
  return [...byKey.entries()].map(([key, all]) => {
    const named = all.find((i) => i.userName);
    return {
      key,
      all,
      at: all[0].at,
      title: groupTitle(all),
      tone: groupTone(all),
      who: { name: named?.userName ?? null, guessed: !!named?.userGuessed, oldSystem: all.some((i) => (i.source ?? '').startsWith('Old system')) },
      sources: [...new Set(all.map((i) => i.source).filter(Boolean))],
      url: all.find((i) => i.url)?.url ?? null,
    };
  });
}

function haystack(it: ChangeItem): string {
  return [it.note, it.field, friendlyField(it.field), it.old, it.new, it.userName, it.coachName, it.url,
    it.kind, it.action, it.table, it.recordId, it.source]
    .filter((x) => x != null && x !== '').join(' ').toLowerCase();
}

// ── Record links (each opens in its own tab) ─────────────────────────────────
function recordLink(it: ChangeItem, periodTs: number | null): { to: string; label: string } | null {
  const id = it.recordId;
  switch (it.table) {
    case 'tbl_Coaches_Attendance': return id ? { to: `/payroll/coach-attendance/${id}`, label: `Absence #${id}` } : null;
    case 'tbl_TimeSheet_Addons': return id ? { to: `/payroll/addons/${id}`, label: `Add-on #${id}` } : null;
    case 'tbl_Expenses': return id ? { to: `/expenses/${id}`, label: `Expense #${id}` } : null;
    case 'tbl_TimeSheet_Payroll': {
      const ts = it.timesheetId || periodTs;
      return ts ? { to: `/payroll/sheet/${ts}`, label: 'Payroll sheet' } : null;
    }
    case 'tbl_TimeSheet': return id ? { to: `/payroll/timesheets/${id}`, label: `Timesheet #${id}` } : null;
    case 'tbl_Coaches': return id ? { to: `/coaches/${id}`, label: `Coach #${id}` } : null;
    default: return null;
  }
}

// ── Small pieces ─────────────────────────────────────────────────────────────
const TONE_BORDER: Record<Tone, string> = {
  recalc: 'border-l-purple-400',
  lock: 'border-l-amber-400',
  blocked: 'border-l-rose-400',
  failed: 'border-l-rose-400',
  quiet: 'border-l-slate-300',
  edit: 'border-l-sky-500',
};

function SourceBadge({ source }: { source: string }) {
  const cls = /\(recalculation\)/i.test(source) ? 'bg-purple-100 text-purple-800'
    : source.startsWith('New portal') ? 'bg-[#e8f0f8] text-[#1e5c97]'
    : source.startsWith('Old system') ? 'bg-amber-100 text-amber-800'
    : 'bg-slate-100 text-slate-600';
  return <span data-source={source} className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${cls}`}>{source}</span>;
}

function Who({ who }: { who: Group['who'] }) {
  if (!who.name) {
    return (
      <span className="cursor-help font-semibold text-slate-500 underline decoration-dotted underline-offset-2"
        title={who.oldSystem ? 'Changed in the old system; the user could not be identified' : 'No user was recorded for this change'}>
        Unknown user
      </span>
    );
  }
  return (
    <span className="font-semibold text-slate-700">
      {who.name}
      {who.guessed && (
        <span title="Matched by record and time in the old system's activity log"
          className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">from old-system log</span>
      )}
    </span>
  );
}

function OldNewCell({ it }: { it: ChangeItem }) {
  const t = valueTrend(it.field, it.old, it.new);
  const cls = t < 0 ? 'text-rose-600' : t > 0 ? 'text-emerald-600' : 'text-slate-800';
  const show = (v: string | null) => {
    const s = fmtLogValue(it.field, v);
    return s == null ? <span className="text-slate-300">—</span> : s;
  };
  return (
    <span className="tabular-nums">
      <span className="text-slate-500">{show(it.old)}</span>
      <span className="mx-1.5 text-slate-400">→</span>
      <span className={`font-semibold ${cls}`}>{show(it.new)}</span>
    </span>
  );
}

function FieldRow({ it, periodTs }: { it: ChangeItem; periodTs: number | null }) {
  const link = recordLink(it, periodTs);
  return (
    <tr className="border-t border-slate-50 align-top">
      <td className="py-1.5 pr-3 whitespace-nowrap text-slate-700">{it.coachName || (it.coachId ? `Coach #${it.coachId}` : <span className="text-slate-300">—</span>)}</td>
      <td className="py-1.5 pr-3 whitespace-nowrap">
        {link ? (
          <Link {...NEW_TAB} to={link.to} className="font-semibold text-[#1e5c97] hover:underline">{link.label}</Link>
        ) : <span className="text-slate-400">{it.recordId ? `#${it.recordId}` : '—'}</span>}
        {it.recordDate && <span className="ml-1.5 text-xs text-slate-400">{fmtDate(it.recordDate)}</span>}
      </td>
      <td className="py-1.5 pr-3 text-slate-600" title={it.field ?? undefined}>
        {it.field ? friendlyField(it.field) : (
          <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${it.action === 'Delete' ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'}`}>
            {it.action === 'Delete' ? 'Removed' : 'Added'}
          </span>
        )}
      </td>
      <td className="py-1.5">{it.field ? <OldNewCell it={it} /> : <span className="text-slate-600">{it.note}</span>}</td>
    </tr>
  );
}

function GroupCard({ g, rows, periodTs }: { g: Group; rows: ChangeItem[]; periodTs: number | null }) {
  const notes = rows.filter((r) => isSummaryRow(r) && r.note && r.kind !== 'Blocked');
  const table = rows.filter((r) => !isSummaryRow(r)).sort((a, b) =>
    (a.coachName ?? '￿').localeCompare(b.coachName ?? '￿') || a.logId - b.logId);
  return (
    <div data-testid="change-group" className={`rounded-2xl border border-slate-100 border-l-4 ${TONE_BORDER[g.tone]} bg-white shadow-soft p-4`}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
        <span className="font-semibold tabular-nums text-slate-500">{fmtStamp(g.at)}</span>
        <span className="text-slate-300">·</span>
        <Who who={g.who} />
        {g.sources.map((s) => <SourceBadge key={s} source={s} />)}
      </div>
      <p data-testid="change-title" className="mt-1 text-sm font-bold text-slate-800 break-words">{g.title}</p>
      {g.url && <p className="mt-0.5 font-mono text-[11px] text-slate-400 break-all">{g.url}</p>}
      {notes.map((n) => (
        <p key={n.logId} className="mt-2 text-sm text-slate-600">
          <span className="mr-1.5 text-[10px] font-bold uppercase tracking-wide text-slate-400">{n.kind}</span>{n.note}
        </p>
      ))}
      {table.length > 0 && (
        <div className="mt-2.5 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[10px] uppercase tracking-wide text-slate-400">
                <th className="pb-1 pr-3 font-semibold">Coach</th>
                <th className="pb-1 pr-3 font-semibold">Record</th>
                <th className="pb-1 pr-3 font-semibold">Field</th>
                <th className="pb-1 font-semibold">Old → New</th>
              </tr>
            </thead>
            <tbody>{table.map((r) => <FieldRow key={r.logId} it={r} periodTs={periodTs} />)}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const labelWarningOf = (p: ChangesPeriod | null): string | null => {
  if (!p?.end || !p.month || !p.year) return null;
  const e = new Date(p.end);
  if (isNaN(e.getTime()) || (e.getMonth() + 1 === p.month && e.getFullYear() === p.year)) return null;
  return `This sheet is labelled ${p.month}/${p.year} but its dates end in ${MONTH_NAMES[e.getMonth()]} ${e.getFullYear()}. Add-on installments are matched by the label.`;
};

// ── Page ─────────────────────────────────────────────────────────────────────
export function PayrollChangesPage() {
  const [sheet, setSheet] = useUrlParam('sheet', '');
  const [coach, setCoach] = useUrlParam('coach', '');
  const [kindParam, setKindParam] = useUrlParam('kind', '');
  const [source, setSource] = useUrlParam('source', '');
  const [q, setQ] = useUrlParam('q', '');
  const patchUrl = useUrlPatch(); // several keys in one navigation
  const canExport = !!getStoredUser()?.canExport;

  const [timesheets, setTimesheets] = useState<TsOption[] | null>(null); // null = loading
  const [data, setData] = useState<ChangesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  // The same timesheet list as Private Hrs (newest first).
  useEffect(() => {
    apiRequest<Row[]>('/api/portal/payroll/timesheets')
      .then((ts) => setTimesheets((Array.isArray(ts) ? ts : []).map(tsOption).filter((t) => t.id > 0)))
      .catch(() => setTimesheets([]));
  }, []);

  // No month in the URL: open the newest timesheet.
  useEffect(() => {
    if (!sheet && timesheets?.length) setSheet(String(timesheets[0].id));
  }, [sheet, timesheets]); // eslint-disable-line react-hooks/exhaustive-deps -- setSheet changes identity every render

  // Without any timesheet (none, or no access to the list) fall back to the last 31 days.
  const waitForDefault = !sheet && (timesheets === null || timesheets.length > 0);
  useEffect(() => {
    if (waitForDefault) return;
    let alive = true;
    setLoading(true);
    setError('');
    const qs = new URLSearchParams({ limit: String(LIMIT) });
    if (sheet) qs.set('timesheetId', sheet);
    apiRequest<ChangesResponse>(`/api/portal/payroll/changes?${qs}`)
      .then((d) => { if (alive) setData(d); })
      .catch((e) => {
        if (!alive) return;
        setData(null);
        setError(e instanceof Error ? e.message : 'Could not load the change log.');
      })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [sheet, waitForDefault, reloadKey]);

  // Kind/Action/Source are NOT NULL in the log; normalised anyway so a stray null can't break the page.
  const items = useMemo(() => (data?.items ?? []).map((i) => ({
    ...i, kind: i.kind ?? '', action: i.action ?? '', source: i.source ?? '',
  })), [data]);
  const period = data?.period ?? null;
  const periodTs = period?.timesheetId ?? (sheet ? Number(sheet) : null);
  const chipKeys = useMemo(() => kindParam.split(',').map((s) => s.trim()).filter(Boolean), [kindParam]);
  const ql = q.trim().toLowerCase();

  const groups = useMemo(() => buildGroups(items), [items]);

  // Coach / source / search, applied per row (titles stay those of the whole operation).
  const visible = useMemo(() => {
    const other = (it: ChangeItem) =>
      (!coach || String(it.coachId ?? '') === coach)
      && (!source || (it.source ?? '').startsWith(source))
      && (!ql || haystack(it).includes(ql));
    const kindOk = (it: ChangeItem) => chipKeys.length === 0 || chipKeys.some((k) => chipMatches(k, it.kind));
    const chipCounts: Record<string, number> = {};
    for (const it of items) {
      if (!other(it)) continue;
      for (const c of KIND_CHIPS) if (chipMatches(c.key, it.kind)) chipCounts[c.key] = (chipCounts[c.key] ?? 0) + 1;
    }
    const list = groups
      .map((g) => ({ g, rows: g.all.filter((it) => other(it) && kindOk(it)) }))
      .filter((x) => x.rows.length > 0);
    return { list, chipCounts, rowCount: list.reduce((n, x) => n + x.rows.length, 0) };
  }, [groups, items, coach, source, ql, chipKeys]);

  const coaches = useMemo(() => {
    const m = new Map<number, string>();
    for (const it of items) if (it.coachId) m.set(it.coachId, it.coachName || m.get(it.coachId) || `Coach #${it.coachId}`);
    const list = [...m.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
    if (coach && !m.has(Number(coach))) list.unshift({ id: Number(coach), name: `Coach #${coach}` });
    return list;
  }, [items, coach]);

  const monthOptions = useMemo(() => {
    const list = timesheets ?? [];
    if (sheet && !list.some((t) => String(t.id) === sheet)) {
      const label = period && String(period.timesheetId) === sheet ? `${period.monthLabel} (#${sheet})` : `Timesheet #${sheet}`;
      return [{ id: Number(sheet), label }, ...list];
    }
    return list;
  }, [timesheets, sheet, period]);

  const toggleChip = (key: string) =>
    setKindParam((chipKeys.includes(key) ? chipKeys.filter((k) => k !== key) : [...chipKeys, key]).join(','));
  const filtered = !!(coach || source || ql || chipKeys.length);
  // The log only knows what happened since it was installed; say so where a list comes up empty.
  const logStart = data?.logStartedAt
    ? `The change log started on ${fmtDateTime(data.logStartedAt)}; earlier changes are not in it. Who entered a record is shown on the payroll sheet: point at the amount.`
    : '';

  const subtitle = loading ? 'Loading…'
    : period ? `${period.monthLabel} · ${fmtDate(period.start)}–${fmtDate(period.end)} · ${period.displayStatus || period.status || '-'}${period.locked ? ' · 🔒 locked' : ''}`
    : data ? 'Last 31 days' : '';
  const labelWarning = labelWarningOf(period);

  function exportCsv() {
    const rows = visible.list.flatMap((x) => x.rows);
    const cols: [string, (it: ChangeItem) => unknown][] = [
      ['Logged at', (it) => fmtStamp(it.at)], ['Kind', (it) => it.kind], ['Action', (it) => it.action],
      ['Table', (it) => it.table], ['Record ID', (it) => it.recordId], ['Coach ID', (it) => it.coachId],
      ['Coach', (it) => it.coachName], ['Record date', (it) => (it.recordDate ? fmtDate(it.recordDate) : '')],
      ['Field', (it) => it.field], ['Field name', (it) => friendlyField(it.field)], ['Old', (it) => it.old], ['New', (it) => it.new],
      ['User', (it) => it.userName], ['User guessed', (it) => (it.userGuessed ? 'yes' : '')], ['Source', (it) => it.source],
      ['Url', (it) => it.url], ['Note', (it) => it.note], ['Batch', (it) => it.batchId], ['Log ID', (it) => it.logId],
    ];
    // csvCell also keeps user-typed text (remarks, reasons, notes, names) from running as a formula.
    const csv = [cols.map((c) => c[0]).join(','), ...rows.map((it) => cols.map((c) => csvCell(c[1](it))).join(','))].join('\r\n');
    const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `payroll-changes-${sheet ? `sheet-${sheet}` : 'last-31-days'}.csv`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const selectCls = 'rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-600 focus:outline-none focus:ring-2 focus:ring-[#1e5c97]/40';
  const btnCls = 'flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#1e5c97] hover:bg-slate-50 disabled:opacity-50';

  return (
    <div className="p-6 md:p-8">
      <SmartBack label="Back" fallback="/payroll/timesheets" />
      <PageHero title="Payroll change log" subtitle={subtitle} slide={2} />

      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-3 mb-4 space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1 text-xs text-slate-500">
            Payroll month
            <select data-testid="filter-month" value={sheet} onChange={(e) => setSheet(e.target.value)} className={selectCls}>
              {monthOptions.length === 0 && <option value="">{timesheets === null ? 'Loading…' : 'Last 31 days'}</option>}
              {monthOptions.map((t) => <option key={t.id} value={String(t.id)}>{t.label}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-1 text-xs text-slate-500">
            Coach
            <select data-testid="filter-coach" value={coach} onChange={(e) => setCoach(e.target.value)} className={`${selectCls} max-w-48`}>
              <option value="">All coaches</option>
              {coaches.map((c) => <option key={c.id} value={String(c.id)}>{c.name}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-1 text-xs text-slate-500">
            Source
            <select data-testid="filter-source" value={source} onChange={(e) => setSource(e.target.value)} className={selectCls}>
              {SOURCES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </label>
          <div className="relative">
            <Search className="size-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" aria-hidden />
            <input data-testid="filter-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search…"
              aria-label="Search the change log"
              className="w-52 rounded-lg border border-slate-200 bg-white pl-7 pr-2 py-1.5 text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#1e5c97]/40" />
          </div>
          <div className="flex-1" />
          <button onClick={() => setReloadKey((k) => k + 1)} disabled={loading} title="Load the latest changes" className={btnCls}>
            <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          {canExport && (
            <button onClick={exportCsv} disabled={visible.rowCount === 0} title="The rows shown, one line per change" className={btnCls}>
              <Download className="size-3.5" /> Export CSV
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs text-slate-500">Kind</span>
          {KIND_CHIPS.map((c) => {
            const on = chipKeys.includes(c.key);
            const n = visible.chipCounts[c.key] ?? 0;
            return (
              <button key={c.key} type="button" onClick={() => toggleChip(c.key)} aria-pressed={on} data-chip={c.key}
                className={`flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors ${on
                  ? 'border-[#1e5c97] bg-[#1e5c97] text-white'
                  : `border-slate-200 bg-white text-slate-600 hover:bg-slate-50 ${n === 0 ? 'opacity-50' : ''}`}`}>
                {c.label}
                {n > 0 && <span className={`tabular-nums text-[10px] ${on ? 'text-white/80' : 'text-slate-400'}`}>{n}</span>}
              </button>
            );
          })}
          {chipKeys.length > 0 && (
            <button type="button" onClick={() => setKindParam('')}
              className="ml-1 flex items-center gap-0.5 text-xs font-semibold text-slate-400 hover:text-[#1e5c97]">
              <X className="size-3" /> Clear kinds
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 bg-red-50 border border-red-100 rounded-xl p-3 mb-4">
          <AlertCircle className="size-4 text-red-500 shrink-0" />
          <p className="text-sm text-red-600">{error}</p>
        </div>
      )}
      {labelWarning && !loading && (
        <p className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 mb-4 text-sm text-amber-800">
          <AlertTriangle className="size-4 shrink-0 mt-0.5" /> {labelWarning}
        </p>
      )}

      {loading ? (
        <div className="flex items-center justify-center h-40"><Loader2 className="size-8 text-[#1e5c97] animate-spin" /></div>
      ) : !data ? null : !data.installed ? (
        <div data-testid="changes-empty" className="flex items-start gap-2 rounded-2xl border border-[#1e5c97]/15 bg-[#e8f0f8] p-4 text-sm text-[#1e5c97]">
          <Info className="size-4 shrink-0 mt-0.5" />
          The change log starts once the payroll-lock update is installed on the database.
        </div>
      ) : items.length === 0 ? (
        <div data-testid="changes-empty" className="rounded-2xl border border-slate-100 bg-white p-10 text-center text-sm text-slate-400 shadow-soft">
          {period ? 'No changes recorded for this month.' : 'No changes recorded in the last 31 days.'}
          {logStart && <span className="block mt-1">{logStart}</span>}
        </div>
      ) : (
        <>
          <p className="mb-2 text-xs text-slate-500">
            {visible.list.length} operation(s) · {visible.rowCount} row(s){filtered ? ` (filtered from ${groups.length} operations)` : ''}
            {data.truncated && <span className="ml-2 font-semibold text-amber-700">Only the newest {LIMIT.toLocaleString()} rows were loaded.</span>}
          </p>
          {visible.list.length === 0 ? (
            <div data-testid="changes-empty" className="rounded-2xl border border-slate-100 bg-white p-10 text-center text-sm text-slate-400 shadow-soft">
              No changes match these filters.{' '}
              <button type="button" onClick={() => patchUrl({ coach: '', source: '', q: '', kind: '' })}
                className="font-semibold text-[#1e5c97] hover:underline">Clear filters</button>
              {logStart && <span data-testid="log-start" className="block mt-1">{logStart}</span>}
            </div>
          ) : (
            <div className="space-y-3">
              {visible.list.map(({ g, rows }) => <GroupCard key={g.key} g={g} rows={rows} periodTs={periodTs} />)}
            </div>
          )}
        </>
      )}
    </div>
  );
}

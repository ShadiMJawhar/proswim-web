// Strategy report (SiteMaster only, user 2026-12-18: "sakr strategic reporting,
// best coach" + "online and dynamic"). 12 full months against the 12 before,
// from GET /api/portal/strategy. Every sentence is built from the figures, so
// nothing here goes out of date. Coaches are ranked by renewals above what is
// normal for their branch and kind of student, never by the raw rate.

import { useCallback, useEffect, useState, type PointerEvent as RPE, type ReactNode } from 'react';
import { AlertCircle, ArrowDown, ArrowUp, Loader2, Printer, RefreshCw } from 'lucide-react';
import { apiRequest } from '../api/portalApi';
import { PageHero } from '../components/PageHero';
import { isSiteMasterUser } from '../lib/payrollLock';
import { useUrlParam } from '../lib/urlState';

interface Rate { n: number; r: number }
interface Kept { key: string; n: number; kept: number }
interface Coach {
  id: number; name: string; active: boolean; branch: string; n: number; r: number; expected: number; extra: number; z: number;
  beforeN: number; beforeR: number; usd: number; sessions: number; students: number;
}
interface Branch {
  id: number; name: string; usdBefore: number; usdNow: number; freshBefore: number; freshNow: number;
  swimBefore: number; swimNow: number; renewBefore: Rate; renewNow: Rate;
}
interface Report {
  end: string; from: string; readAt: string; minPackages: number; renewalFrom: string; renewalTo: string; keptFrom: string; keptTo: string;
  months: { month: string; usd: number; swam: number; fresh: number }[];
  services: { key: 'P' | 'G' | 'X'; before: number; now: number; freshBefore: number; freshNow: number }[];
  branches: Branch[]; steps: { from: number; n: number; r: number }[];
  renewBefore: Rate; renewNow: Rate; soldBefore: { n: number; price: number }; soldNow: { n: number; price: number };
  kept: Kept; keptByService: Kept[]; keptByAge: Kept[]; coaches: Coach[];
}

// Fewer ended packages than this and a percentage says nothing.
const ENOUGH = 25;
// Clearly above / below normal: about 1 chance in 40 on each side.
const CLEAR = 1.96;
const MAIN_BRANCH = 100;

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const num = (n: number) => Math.round(n).toLocaleString('en-US');
const usd = (n: number) => `$${num(n)}`;
const monthName = (m: string) => `${MON[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;
const pct = (r: Rate) => (r.n ? Math.round((r.r / r.n) * 100) : 0);
const keptPct = (k: Kept) => (k.n ? Math.round((k.kept / k.n) * 100) : 0);
const change = (a: number, b: number) => (a ? Math.round(((b - a) / a) * 100) : 0);
const signed = (n: number) => `${n > 0 ? '+' : ''}${n}`;
const total = (a: number[]) => a.reduce((x, y) => x + y, 0);
const moved = (n: number) => (n === 0 ? 'stayed the same' : `${n > 0 ? 'rose' : 'fell'} ${Math.abs(n)}%`);
const list = (a: string[]) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
const STEP: Record<number, string> = { 1: 'First package', 2: 'Second', 3: 'Third', 4: 'Fourth to sixth', 7: 'Seventh or more' };
const SERVICE: Record<string, string> = { P: 'private', G: 'group', X: 'extras' };

/** The months a report can end on: the last full month and the 11 before it. */
function endOptions(): string[] {
  const now = new Date();
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - 1 - i, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
}

const CARD = 'bg-white border border-slate-200 rounded-xl';
const TH = 'px-3 py-2.5 text-xs font-semibold text-slate-600 align-bottom whitespace-normal';
const TD = 'px-3 py-2.5 text-sm text-right tabular-nums';
const NOTES = 'list-disc pl-5 mt-3 text-sm text-slate-600 space-y-1 max-w-[86ch]';

function Section({ title, lead, children }: { title: string; lead?: string; children: ReactNode }) {
  return (
    <section className="mt-9">
      <h2 className="text-lg font-bold text-slate-800">{title}</h2>
      {lead && <p className="text-sm text-slate-600 mt-1 max-w-[72ch]">{lead}</p>}
      {children}
    </section>
  );
}

function HeadRow({ labels }: { labels: string[] }) {
  return <thead><tr className="border-b border-slate-200">{labels.map((h, i) => <th key={h} scope="col" className={`${TH} ${i ? 'text-right' : 'text-left pl-4'}`}>{h}</th>)}</tr></thead>;
}

function LineCard({ title, sub, months, values, money }: { title: string; sub: string; months: string[]; values: number[]; money?: boolean }) {
  const [at, setAt] = useState<number | null>(null);
  const W = 330, H = 180, L = 40, R = 8, T = 10, B = 22;
  const before = values.slice(0, 12), now = values.slice(12);
  // A round top with at most 4 lines under it.
  const peak = Math.max(1, ...values), mag = 10 ** Math.floor(Math.log10(peak));
  const step = [0.25, 0.5, 1, 2.5].map((k) => k * mag).find((s) => peak / s <= 4) ?? mag * 5;
  const top = Math.ceil(peak / step) * step;
  const x = (i: number) => L + (i * (W - L - R)) / 11;
  const y = (v: number) => T + (H - T - B) * (1 - v / top);
  const path = (a: number[]) => a.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('');
  const tick = (v: number) => (!money || !v ? num(v) : v >= 1000 ? `$${v / 1000}k` : `$${v}`);
  const fmt = money ? usd : num;
  const onMove = (e: RPE<SVGSVGElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    setAt(Math.max(0, Math.min(11, Math.round((((e.clientX - b.left) / b.width) * W - L) / ((W - L - R) / 11)))));
  };
  return (
    <div className={`${CARD} p-4 relative`}>
      <h3 className="text-sm font-bold text-slate-800">{title}</h3>
      <div className="text-xs text-slate-600">{sub}</div>
      <svg viewBox={`0 0 ${W} ${H}`} className="block w-full h-auto mt-1 touch-pan-y" role="img" aria-label={`${title}: this year and the year before, by month`} onPointerMove={onMove} onPointerLeave={() => setAt(null)}>
        {Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step).map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke={v ? '#e6ecf2' : '#b4c3d3'} />
            <text x={L - 6} y={y(v) + 4} textAnchor="end" fontSize="11" fill="#56657b">{tick(v)}</text>
          </g>
        ))}
        {[0, 3, 6, 9].map((i) => <text key={i} x={x(i)} y={H - 5} textAnchor="middle" fontSize="11" fill="#56657b">{MON[Number(months[12 + i].slice(5)) - 1]}</text>)}
        <path d={path(before)} fill="none" stroke="#76869a" strokeWidth="2" strokeDasharray="4 4" />
        <path d={path(now)} fill="none" stroke="#1e5c97" strokeWidth="2.5" strokeLinejoin="round" />
        {at !== null && <><line x1={x(at)} x2={x(at)} y1={T} y2={H - B} stroke="#76869a" /><circle cx={x(at)} cy={y(now[at])} r="4.5" fill="#1e5c97" stroke="#fff" strokeWidth="2" /></>}
      </svg>
      {at !== null && (
        <div data-testid="chart-tip" className={`absolute top-3 z-10 pointer-events-none rounded-lg bg-pswm-navy text-white text-xs leading-5 px-3 py-1.5 ${at > 5 ? 'left-12' : 'right-3'}`}>
          <b>{monthName(months[12 + at])}</b><br />{fmt(now[at])}<br />Year before: {fmt(before[at])}
        </div>
      )}
    </div>
  );
}

// ── Coaches ──────────────────────────────────────────────────────────────────
type SortKey = 'name' | 'rate' | 'normal' | 'extra' | 'before' | 'usd' | 'sessions' | 'students';
const COLS: { key: SortKey; label: string }[] = [
  { key: 'name', label: 'Coach' }, { key: 'rate', label: 'Renewed' }, { key: 'normal', label: 'Normal' },
  { key: 'extra', label: 'More or fewer renewals than normal' }, { key: 'before', label: 'Renewed a year before' },
  { key: 'usd', label: 'Private income' }, { key: 'sessions', label: 'Private sessions' }, { key: 'students', label: 'Students' },
];
const rate = (c: Coach) => c.r / c.n;
const beforeRate = (c: Coach) => (c.beforeN >= ENOUGH ? c.beforeR / c.beforeN : null);
const asPct = (v: number) => `${Math.round(v * 100)}%`;
const SORT: Record<Exclude<SortKey, 'name'>, (c: Coach) => number> = {
  rate, normal: (c) => c.expected / c.n, extra: (c) => c.extra, before: (c) => beforeRate(c) ?? -1,
  usd: (c) => c.usd, sessions: (c) => c.sessions, students: (c) => c.students,
};

function CoachTable({ coaches }: { coaches: Coach[] }) {
  const [branch, setBranch] = useState('');
  const [activeOnly, setActiveOnly] = useState(true);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'extra', dir: -1 });
  const branches = [...new Set(coaches.map((c) => c.branch))].sort();
  const max = Math.max(1, ...coaches.map((c) => Math.abs(c.extra)));
  const rows = coaches.filter((c) => (!branch || c.branch === branch) && (!activeOnly || c.active))
    .sort((a, b) => sort.dir * (sort.key === 'name' ? a.name.localeCompare(b.name) : SORT[sort.key](a) - SORT[sort.key](b)));
  const chip = (on: boolean) => `rounded-full border px-3 py-1 text-xs font-semibold cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pswm ${on ? 'bg-pswm border-pswm text-white' : 'bg-white border-slate-300 text-slate-600 hover:bg-pswm-tint'}`;
  const onSort = (key: SortKey) => setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : key === 'name' ? 1 : -1 }));
  return (
    <div className={`${CARD} mt-4`}>
      <div className="flex flex-wrap items-center gap-2 px-4 pt-3 pb-2 print:hidden">
        {['', ...branches].map((b) => <button key={b} type="button" aria-pressed={branch === b} className={chip(branch === b)} onClick={() => setBranch(b)}>{b || 'All branches'}</button>)}
        <button type="button" aria-pressed={activeOnly} className={`${chip(activeOnly)} sm:ml-auto`} onClick={() => setActiveOnly((v) => !v)}>Active coaches only</button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[820px] print:min-w-0" data-testid="coach-table">
          <thead><tr className="border-b border-slate-200">
            {COLS.map((c) => (
              <th key={c.key} scope="col" aria-sort={sort.key === c.key ? (sort.dir > 0 ? 'ascending' : 'descending') : undefined} className={`${TH} ${c.key === 'name' ? 'text-left pl-4' : 'text-right'}`}>
                <button type="button" onClick={() => onSort(c.key)} className={`cursor-pointer hover:text-pswm ${sort.key === c.key ? 'text-pswm font-bold' : ''} ${c.key === 'name' ? 'text-left' : 'text-right'}`}>
                  {c.label}{sort.key === c.key && (sort.dir > 0 ? <ArrowUp className="inline size-3 ml-0.5" /> : <ArrowDown className="inline size-3 ml-0.5" />)}
                </button>
              </th>
            ))}
          </tr></thead>
          <tbody>
            {rows.map((c) => {
              const was = beforeRate(c), width = `${(Math.abs(c.extra) / max) * 50}%`;
              return (
                <tr key={c.id} className="border-b border-slate-100 last:border-0">
                  <td className="px-4 py-2.5 text-sm">
                    <span className="font-semibold text-slate-800">{c.name}</span>
                    {c.z >= CLEAR && <span className="ml-1.5 inline-block rounded-full bg-emerald-100 text-emerald-800 text-xs font-bold px-2">Clearly above</span>}
                    {c.z <= -CLEAR && <span className="ml-1.5 inline-block rounded-full bg-amber-100 text-amber-800 text-xs font-bold px-2">Look closer</span>}
                    <span className="block text-xs text-slate-600">{c.branch}{c.active ? '' : ', not active now'}</span>
                  </td>
                  <td className={TD}><b>{asPct(rate(c))}</b><span className="block text-xs text-slate-600">{c.r} of {c.n}</span></td>
                  <td className={TD}>{asPct(c.expected / c.n)}</td>
                  <td className={TD}>
                    <div className="flex items-center gap-2 justify-end">
                      <div className="relative h-3 w-32 shrink-0" aria-hidden="true">
                        <span className="absolute -inset-y-1 left-1/2 w-px bg-slate-400" />
                        <span className={`absolute inset-y-0 ${c.extra < 0 ? 'right-1/2 rounded-l bg-orange-700' : 'left-1/2 rounded-r bg-pswm'}`} style={{ width }} />
                      </div>
                      <span className="w-8">{signed(Math.round(c.extra) || 0)}</span>
                    </div>
                  </td>
                  <td className={TD}>{was === null ? <span className="text-xs text-slate-600">too few</span> : asPct(was)}</td>
                  <td className={TD}>{usd(c.usd)}</td><td className={TD}>{num(c.sessions)}</td><td className={`${TD} pr-4`}>{num(c.students)}</td>
                </tr>
              );
            })}
            {rows.length === 0 && <tr><td colSpan={8} className="px-4 py-6 text-sm text-slate-600">No active coach here. Turn off “Active coaches only” to see the others.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** The short answers above the coach table. Active coaches only. */
function bestCoaches(all: Coach[]): { q: string; who: string; why: string }[] {
  const a = all.filter((c) => c.active);
  if (!a.length) return [];
  const top = (f: (c: Coach) => number) => [...a].sort((x, y) => f(y) - f(x));
  const at = (c: Coach) => `${c.name}, ${c.branch}`;
  const keep = top((c) => c.extra)[0], money = top((c) => c.usd), sess = top((c) => c.sessions);
  const up = a.flatMap((c) => { const was = beforeRate(c); return was === null || rate(c) <= was ? [] : [{ c, was, by: rate(c) - was }]; }).sort((x, y) => y.by - x.by);
  const out = [
    { q: 'Keeps students best', who: at(keep), why: `${asPct(rate(keep))} renewed, ${asPct(keep.expected / keep.n)} is normal. ${keep.z >= CLEAR ? `About ${Math.round(keep.extra)} packages more than expected.` : 'The difference is small and can be chance.'}` },
    { q: 'Brings the most private income', who: at(money[0]), why: `${usd(money[0].usd)} in 12 months.${money[1] ? ` ${money[1].name} is next with ${usd(money[1].usd)}.` : ''}` },
    { q: 'Gives the most private sessions', who: at(sess[0]), why: `${num(sess[0].sessions)} sessions in 12 months.${!sess[1] ? '' : sess[1].sessions === sess[0].sessions ? ` ${sess[1].name} gave the same number.` : ` ${sess[1].name} is next with ${num(sess[1].sessions)}.`}` },
  ];
  if (up.length) out.push({ q: 'Improved the most', who: at(up[0].c), why: `From ${asPct(up[0].was)} to ${asPct(rate(up[0].c))} renewed, on ${up[0].c.n} packages.${up[1] ? ` Then ${up[1].c.name}, from ${asPct(up[1].was)} to ${asPct(rate(up[1].c))}.` : ''}` });
  return out;
}

// ── The report ───────────────────────────────────────────────────────────────
function ReportBody({ d }: { d: Report }) {
  const months = d.months.map((m) => m.month);
  const inc = d.months.map((m) => m.usd), swam = d.months.map((m) => m.swam), fresh = d.months.map((m) => m.fresh);
  const half = (a: number[]) => [total(a.slice(0, 12)), total(a.slice(12))] as const;
  const [inc0, inc1] = half(inc), [f0, f1] = half(fresh), [s0, s1] = half(swam);
  const dInc = change(inc0, inc1), dFresh = change(f0, f1), dSwam = change(s0, s1);
  const dPrice = change(d.soldBefore.price, d.soldNow.price), dSold = change(d.soldBefore.n, d.soldNow.n);
  const group = d.services.find((s) => s.key === 'G')!, priv = d.services.find((s) => s.key === 'P')!;
  const first = d.steps.find((s) => s.from === 1)!, late = d.steps.find((s) => s.from === 7)!;

  // How many months in a row, up to the last one, had fewer swimmers than the year before.
  let run = 0;
  while (run < 12 && swam[23 - run] < swam[11 - run]) run++;

  const main = d.branches.filter((b) => b.renewNow.n >= MAIN_BRANCH);
  const growing = main.filter((b) => b.usdNow > b.usdBefore).map((b) => b.name);
  const shrinking = main.filter((b) => b.usdNow <= b.usdBefore).map((b) => b.name);
  const weakest = [...main].sort((a, b) => a.renewNow.r / a.renewNow.n - b.renewNow.r / b.renewNow.n)[0];
  const star = d.coaches.find((c) => c.active && c.z >= CLEAR);
  const keptG = d.keptByService.find((k) => k.key === 'G')!, keptP = d.keptByService.find((k) => k.key === 'P')!;
  const goal = Math.ceil((pct(first) + 5) / 5) * 5, extraPacks = Math.round((goal / 100) * first.n - first.r);

  const way = (n: number) => (n === 0 ? 'the same' : `${n > 0 ? 'up' : 'down'} ${Math.abs(n)}%`);
  const headline = `Income is ${way(dInc)}${Math.sign(dInc) === Math.sign(dFresh) ? ' and' : ', but'} new students are ${way(dFresh)}`;
  const facts: { v: string; bad?: boolean; b: string; s: string }[] = [
    { v: `${signed(dInc)}%`, bad: dInc < 0, b: `Income went from ${usd(inc0)} to ${usd(inc1)}`, s: `Group fees ${moved(change(group.before, group.now))} and private ${moved(change(priv.before, priv.now))}.` },
    { v: `${signed(dFresh)}%`, bad: dFresh < 0, b: `New students went from ${num(f0)} to ${num(f1)}`, s: `The number who swim each month ${moved(dSwam)} on average.` },
    { v: `${signed(dPrice)}%`, b: `The average private package went from ${usd(d.soldBefore.price)} to ${usd(d.soldNow.price)}`, s: `We sold ${num(d.soldNow.n)} packages, ${dSold === 0 ? 'the same as' : `${Math.abs(dSold)}% ${dSold > 0 ? 'more' : 'fewer'} than`} the year before.` },
    { v: `${pct(d.renewNow)}%`, b: `Private renewal, ${pct(d.renewBefore)}% the year before`, s: `It is ${pct(first)}% after a first package and ${pct(late)}% after seven or more.` },
  ];

  const decisions: { b: string; s: string }[] = [];
  if (first.n && extraPacks > 0) decisions.push({ b: 'Make the first package the priority.', s: `${num(first.n)} students finished a first package and ${pct(first)}% renewed. Reaching ${goal}% means about ${num(extraPacks)} more packages, or about ${usd(Math.round((extraPacks * d.soldNow.price) / 1000) * 1000)} a year at the average price.` });
  if (star) decisions.push({ b: `Learn from ${star.name}.`, s: `${asPct(rate(star))} of these packages were renewed, and ${asPct(star.expected / star.n)} is normal. Find out what ${star.name} does with parents, and teach it to the other coaches.` });
  if (dFresh <= -5) decisions.push({ b: 'Find out why fewer new students come.', s: `There are ${num(f0 - f1)} fewer than the year before${dPrice >= 5 ? `, and the average package price rose ${dPrice}% at the same time` : ''}. Ask every new parent how they heard about ProSwim, and every parent who leaves why.` });
  if (weakest && pct(weakest.renewNow) <= pct(d.renewNow) - 5) decisions.push({ b: `Sit with ${weakest.name}.`, s: `It has the lowest private renewal of the main branches: ${pct(weakest.renewNow)}%, against ${pct(d.renewNow)}% for all branches.` });
  if (keptG.n >= 50 && keptPct(keptG) >= keptPct(keptP) + 10) decisions.push({ b: 'Offer the group to students after a first private package.', s: `Only ${num(group.freshNow)} students started in a group this year, and students who start in a group stay longer.` });

  return (
    <div className="strategy-report">
      <h2 className="text-2xl font-bold text-slate-800 text-balance" data-testid="headline">{headline}</h2>
      <p className="text-sm text-slate-600 mt-1">All branches. {monthName(d.from)} to {monthName(d.end)}, compared with the 12 months before.</p>

      <ul className={`${CARD} mt-4`} data-testid="facts">
        {facts.map((f) => (
          <li key={f.b} className="grid sm:grid-cols-[100px_1fr] gap-x-4 px-5 py-3.5 border-t border-slate-100 first:border-0 items-baseline">
            <span className={`font-display text-xl font-bold ${f.bad ? 'text-orange-700' : 'text-pswm'}`}>{f.v}</span>
            <div><b className="block text-sm text-slate-800">{f.b}</b><span className="text-sm text-slate-600">{f.s}</span></div>
          </li>
        ))}
      </ul>

      <Section title="Are we growing?" lead={run >= 2 ? `Fewer students swam than the year before in each of the last ${run} months.` : 'Income, students and new students, month by month.'}>
        <div className="flex flex-wrap gap-x-5 gap-y-1 mt-3 text-xs text-slate-600">
          <span className="flex items-center gap-2"><i className="w-5 border-t-[2.5px] border-pswm" />{monthName(d.from)} to {monthName(d.end)}</span>
          <span className="flex items-center gap-2"><i className="w-5 border-t-2 border-dashed border-slate-500" />the year before</span>
        </div>
        <div className="grid lg:grid-cols-3 print:grid-cols-3 gap-4 mt-3">
          <LineCard title="Income" sub="per month" months={months} values={inc} money />
          <LineCard title="Students who swam" sub="per month" months={months} values={swam} />
          <LineCard title="New students" sub="first session ever" months={months} values={fresh} />
        </div>
        <details className="mt-3 print:hidden">
          <summary className="cursor-pointer text-sm font-semibold text-pswm">Show the monthly numbers</summary>
          <div className={`${CARD} mt-2 overflow-x-auto`}>
            <table className="w-full min-w-[640px]">
              <HeadRow labels={['Month', 'Income before', 'Income now', 'Swam before', 'Swam now', 'New before', 'New now']} />
              <tbody>{months.slice(12).map((m, i) => (
                <tr key={m} className="border-b border-slate-100 last:border-0"><td className="px-4 py-2 text-sm">{monthName(m)}</td>
                  {[usd(inc[i]), usd(inc[i + 12]), num(swam[i]), num(swam[i + 12]), num(fresh[i]), num(fresh[i + 12])].map((v, k) => <td key={k} className={TD}>{v}</td>)}</tr>
              ))}</tbody>
            </table>
          </div>
        </details>
      </Section>

      <Section title="Who is the best coach?" lead="It depends on what you want from a coach, so here is each answer. Renewal counts most, because it shows that parents want to stay.">
        <div className={`${CARD} mt-4 px-5 py-2 grid sm:grid-cols-2 gap-x-8`} data-testid="best">
          {bestCoaches(d.coaches).map((x) => (
            <div key={x.q} className="py-3"><span className="text-xs text-slate-600">{x.q}</span><b className="block text-base text-slate-800">{x.who}</b><span className="text-sm text-slate-600">{x.why}</span></div>
          ))}
        </div>
        <CoachTable coaches={d.coaches} />
        <ul className={NOTES}>
          <li><b>Normal</b> is the renewal rate we expect for that coach, from the same branch and the same mix of new and old students.</li>
          <li><b>More or fewer renewals</b> is the number of packages renewed above or below normal. Rank by this, not by the percentage.</li>
          <li>Only a coach marked “Clearly above” or “Look closer” is far from normal. With {d.coaches.length} coaches, one mark like this can still be chance. Do not judge a coach on this number alone.</li>
        </ul>
      </Section>

      <Section title="Where do we lose students?" lead="How many private packages are followed by a new one within 45 days.">
        <div className={`${CARD} mt-4 p-5 break-inside-avoid`}>
          <h3 className="text-sm font-bold text-slate-800">Renewed, by how many packages the student bought</h3>
          <div className="mt-2 max-w-2xl">
            {d.steps.map((s) => (
              <div key={s.from} className="grid grid-cols-[120px_1fr] gap-3 items-center py-1.5 text-sm" title={`${s.r} of ${s.n} renewed`}>
                <span>{STEP[s.from]}</span>
                <div className="flex items-center gap-2 pr-12"><i className="h-5 shrink-0 bg-pswm rounded-r" style={{ width: `${pct(s)}%` }} /><b className="-mr-12 tabular-nums">{pct(s)}%</b></div>
              </div>
            ))}
          </div>
        </div>
        <ul className={NOTES}>
          <li>Of {num(d.kept.n)} students who started between {monthName(d.keptFrom)} and {monthName(d.keptTo)}, {keptPct(d.kept)}% were still swimming 6 months later.</li>
          <li>By first service: {list(d.keptByService.filter((k) => k.n >= ENOUGH).map((k) => `${SERVICE[k.key]} ${keptPct(k)}% (${num(k.n)} students)`))}.</li>
          <li>By age: {list(d.keptByAge.filter((k) => k.n >= ENOUGH).map((k) => `${k.key} years ${keptPct(k)}%`))}.</li>
        </ul>
      </Section>

      <Section title="Branches" lead={[growing.length ? `Income grew at ${list(growing)}.` : '', shrinking.length ? `It did not grow at ${list(shrinking)}.` : ''].filter(Boolean).join(' ') || 'Each branch against the year before.'}>
        <div className={`${CARD} mt-4 overflow-x-auto`}>
          <table className="w-full min-w-[820px] print:min-w-0" data-testid="branch-table">
            <HeadRow labels={['Branch', 'Income before', 'Income now', 'Change', 'New students before', 'New students now', 'Private renewal before', 'Private renewal now', `Students ${monthName(months[11])}`, `Students ${monthName(months[23])}`]} />
            <tbody>{d.branches.map((b) => {
              const c = change(b.usdBefore, b.usdNow), few = <span className="text-xs text-slate-600">too few</span>;
              return (
                <tr key={b.id} className="border-b border-slate-100 last:border-0"><td className="px-4 py-2.5 text-sm font-semibold text-slate-800">{b.name}</td>
                  <td className={TD}>{usd(b.usdBefore)}</td><td className={TD}>{usd(b.usdNow)}</td>
                  <td className={`${TD} font-semibold ${c < 0 ? 'text-orange-700' : 'text-emerald-700'}`}>{b.usdBefore ? `${signed(c)}%` : '-'}</td>
                  <td className={TD}>{num(b.freshBefore)}</td><td className={TD}>{num(b.freshNow)}</td>
                  <td className={TD}>{b.renewBefore.n >= ENOUGH ? `${pct(b.renewBefore)}%` : few}</td><td className={TD}>{b.renewNow.n >= ENOUGH ? `${pct(b.renewNow)}%` : few}</td>
                  <td className={TD}>{num(b.swimBefore)}</td><td className={`${TD} pr-4`}>{num(b.swimNow)}</td></tr>
              );
            })}</tbody>
          </table>
        </div>
      </Section>

      {decisions.length > 0 && (
        <Section title="Suggested decisions" lead="Built from the figures above.">
          <ol className="list-decimal pl-5 mt-3 space-y-2 text-sm text-slate-700 max-w-[80ch] marker:font-bold marker:text-pswm" data-testid="decisions">
            {decisions.map((x) => <li key={x.b}><b className="text-slate-800">{x.b}</b> {x.s}</li>)}
          </ol>
        </Section>
      )}

      <Section title="How to read this report">
        <ul className={NOTES}>
          <li>Profit is not here: coach pay, rent and expenses are not included.</li>
          <li>Income is dollar payments on the day they were entered, without deleted payments. Coach income is the payments on that coach’s private packages. Group fees are not divided between coaches.</li>
          <li>A renewal is a new package for the same student from 10 days before to 45 days after the last attended session, with any coach. It covers packages that ended from {monthName(d.renewalFrom)} to {monthName(d.renewalTo)}. Coaches with fewer than {d.minPackages} ended packages are not shown.</li>
          <li>A student counts only when attendance was marked. “New” means the first marked session ever.</li>
        </ul>
      </Section>
    </div>
  );
}

// Printing (and "Save as PDF") shows the report only, without the menu.
const PRINT = `@media print {
  @page { size: A4; margin: 11mm }
  html { font-size: 11px }
  body { background: #fff !important }
  body * { visibility: hidden }
  .strategy-report, .strategy-report * { visibility: visible; print-color-adjust: exact; -webkit-print-color-adjust: exact }
  .strategy-report { position: absolute; inset: 0 0 auto 0 }
  .strategy-report tr, .strategy-report li { break-inside: avoid }
  .strategy-report h2, .strategy-report h3 { break-after: avoid }
}`;

export function StrategyReportPage() {
  const options = endOptions();
  const [end, setEnd] = useUrlParam('end', options[0]);
  const [data, setData] = useState<Report | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const allowed = isSiteMasterUser();

  const load = useCallback((refresh: boolean) => {
    let alive = true;
    setBusy(true);
    setError('');
    apiRequest<Report>(`/api/portal/strategy?end=${encodeURIComponent(end)}${refresh ? '&refresh=true' : ''}`)
      .then((r) => { if (alive) setData(r); })
      .catch((e: unknown) => { if (alive) { setData(null); setError(e instanceof Error ? e.message : 'The report could not be loaded.'); } })
      .finally(() => { if (alive) setBusy(false); });
    return () => { alive = false; };
  }, [end]);
  useEffect(() => (allowed ? load(false) : undefined), [allowed, load]);

  if (!allowed) return <div className="p-4 md:p-8"><PageHero title="Strategy Report" /><p className="text-sm text-slate-600">This report is for the SiteMaster only.</p></div>;
  const btn = 'inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-pswm-tint disabled:opacity-50 cursor-pointer';
  const readAt = data && !busy ? `live figures, read at ${new Date(data.readAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : undefined;
  return (
    <div className="p-4 md:p-8 max-w-6xl">
      <style>{PRINT}</style>
      <PageHero title="Strategy Report" subtitle={readAt} right={(
        <div className="flex items-center gap-2 flex-wrap">
          <label className="text-sm text-slate-600 flex items-center gap-2">12 months to
            <select value={end} onChange={(e) => setEnd(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm">
              {(options.includes(end) ? options : [end, ...options]).map((o) => <option key={o} value={o}>{monthName(o)}</option>)}
            </select>
          </label>
          <button type="button" className={btn} disabled={busy} aria-label="Refresh" onClick={() => load(true)}><RefreshCw className={`size-4 ${busy ? 'animate-spin' : ''}`} /><span className="hidden sm:inline">Refresh</span></button>
          <button type="button" className={btn} disabled={!data || busy} aria-label="Print or PDF" onClick={() => window.print()}><Printer className="size-4" /><span className="hidden sm:inline">Print or PDF</span></button>
        </div>
      )} />
      {error && <div role="alert" className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 text-red-800 text-sm px-4 py-3"><AlertCircle className="size-4 shrink-0" />{error}</div>}
      {busy && !data && <p className="flex items-center gap-2 text-sm text-slate-600 py-10"><Loader2 className="size-4 animate-spin" /> Reading two years of sessions and payments. This takes a few seconds.</p>}
      {data && <div className={busy ? 'opacity-50 transition-opacity' : undefined} aria-busy={busy}><ReportBody d={data} /></div>}
    </div>
  );
}

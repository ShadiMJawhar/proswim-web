// Browser-tab titles (user, 2026-11-12: "we open multiple tabs"). Short on
// purpose: Chrome shows ~12 characters per tab once a few are open, so the
// area code comes first and the page name is abbreviated:
//   Grp·Sched   Prv·Packs   Pay·CoachAtt   Grp·TakeAtt Ghattis Mon 16:30
// Shell sets the base from the route; PageHero appends a short detail on
// record pages (ids / "new").

const AREA: Record<string, string> = {
  Students: 'Std', Group: 'Grp', Private: 'Prv', 'Extras & Membership': 'Ext', 'Mobile App': 'App',
  'Setup Website': 'Web', Communication: 'Com', 'Setup Group': 'SetG', 'Setup Private': 'SetP',
  Payroll: 'Pay', Reports: 'Rpt',
};

const PAGE: Record<string, string> = {
  Schedule: 'Sched', Registrations: 'Regs', 'Did Not Renew': 'NotRenew', Sessions: 'Sess',
  'Generate Sessions': 'GenSess', Attendance: 'Att', Payments: 'Pay', 'Due Payments': 'Due',
  'Payment Delivery': 'Deliv', Expenses: 'Exp', 'Main Expenses': 'MainExp', 'Daily Attendance': 'DailyAtt',
  Packages: 'Packs', 'Competitive Swimmers': 'CompSwim', Competitions: 'Comps', 'Extra Classes': 'Classes',
  Memberships: 'Memb', 'Membership Attendance': 'MembAtt', 'Extra Payments': 'Pay', 'Membership Payments': 'MembPay',
  Requests: 'Req', 'Approve Changes': 'Approve', 'Manual Change': 'Manual', Notifications: 'Notif',
  'Bulk WhatsApp': 'BulkWA', Semesters: 'Sems', 'Pack Types': 'PackTypes', Timesheets: 'TS', 'Add-ons': 'Addons',
  'Coach Attendance': 'CoachAtt', 'Private Hrs': 'PrvHrs', 'By Month': 'Month', 'By Semester': 'Sem',
  'By Coach': 'Coach', 'Private Sessions': 'PrvSess', 'Payments by Coach': 'PayCoach', 'Activity Log': 'Activity',
  'Trace Log': 'Trace', 'Data Cleanup': 'Cleanup', Students: 'Students', Dashboard: 'Dash', Home: 'Home',
};

// Record pages that are not sidebar items (checked first, in order).
const ROUTES: [RegExp, string][] = [
  [/^\/sessions\/\d+\/attendance/, 'Grp·TakeAtt'],
  [/^\/classes\/\d+\/attendance/, 'Grp·TakeAtt'],
  [/^\/attendance-details/, 'Grp·AttDet'],
  [/^\/students\/\d+\/portfolio/, 'Std·Portfolio'],
  [/^\/students\/\d+\/checklist/, 'Std·Checklist'],
  [/^\/students\/(new|\d+)/, 'Std·Student'],
  [/^\/privates\/(new|\d+)/, 'Prv·Pack'],
  [/^\/pr-payments\/(new|\d+)/, 'Prv·Pay'],
  [/^\/payments\/(new|\d+)/, 'Grp·Pay'],
  [/^\/registrations\/(new|\d+)/, 'Grp·Reg'],
  [/^\/extra-classes\/(new|\d+)/, 'Ext·Class'],
  [/^\/expenses\/(new|\d+)/, 'Grp·Exp'],
  [/^\/payroll\/sheet\//, 'Pay·Sheet'],
  [/^\/payroll\/hours/, 'Pay·PrvHrs'],
  [/^\/payroll\/changes/, 'Pay·Log'],
  [/^\/classes\/(new|\d+)/, 'SetG·Class'],
  [/^\/coaches/, 'Setup·Coaches'],
  [/^\/schools/, 'Std·Schools'],
  [/^\/users/, 'Setup·Users'],
  [/^\/locations/, 'Setup·Locations'],
  [/^\/access-control/, 'Setup·Access'],
  [/^\/login/, 'ProSwim Login'],
];

export type NavTree = { label: string; to?: string; children?: { to: string; label: string }[] }[];

let nav: NavTree = [];
/** Shell registers its sidebar tree once, so titles follow the menu labels. */
export function registerNavForTitles(tree: NavTree): void { nav = tree; }

function fromNav(pathname: string): string | null {
  let best: { area: string; label: string; len: number } | null = null;
  for (const sec of nav) {
    const items = sec.children ?? (sec.to ? [{ to: sec.to, label: sec.label }] : []);
    for (const it of items) {
      const hit = it.to === '/' ? pathname === '/' : pathname === it.to || pathname.startsWith(it.to + '/');
      if (hit && (!best || it.to.length > best.len)) best = { area: sec.children ? sec.label : '', label: it.label, len: it.to.length };
    }
  }
  if (!best) return null;
  const area = AREA[best.area] ?? best.area;
  const page = PAGE[best.label] ?? best.label;
  return area ? `${area}·${page}` : page;
}

/** Base tab title for a route. */
export function tabTitle(pathname: string): string {
  const p = pathname.replace(/\/+$/, '') || '/';
  for (const [re, t] of ROUTES) if (re.test(p)) return t;
  return fromNav(p) ?? 'ProSwim';
}

/** Record pages get the record's short name after the base ("Grp·TakeAtt Ghattis Mon 16:30"). */
export function isRecordRoute(pathname: string): boolean {
  return /\/(\d+|new)(\/|$)/.test(pathname) || /^\/payroll\/(sheet|hours)\//.test(pathname) || /^\/attendance-details/.test(pathname);
}

export function shortDetail(heroTitle: string, max = 22): string {
  let t = heroTitle
    .replace(/^(Class|Payroll|Package|Student|Payment|Registration|Expense|Timesheet)\s*:\s*/i, '')
    .replace(/^(New|Edit)\s+/i, '')
    .replace(/\s+-\s+/g, ' ')
    .trim();
  if (t.length > max) t = t.slice(0, max - 1).trimEnd() + '…';
  return t;
}

export function setTabTitle(pathname: string, heroTitle?: string): void {
  const base = tabTitle(pathname);
  const detail = heroTitle && isRecordRoute(pathname) ? shortDetail(heroTitle) : '';
  document.title = detail && detail.toLowerCase() !== base.toLowerCase() ? `${base} ${detail}` : base;
}

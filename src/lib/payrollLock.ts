// Payroll lock ("Process payroll") + payroll change log, shared by the payroll
// sheet, Private Hrs and the change log page. Shapes follow the build contract
// payroll-lock/DESIGN.md §2.4 (API: Controllers/PortalPayrollLockController.cs).

import { apiRequest, getStoredUser } from '../api/portalApi';

/** GET /api/portal/payroll/sheet/{id}/lock */
export interface PayrollLock {
  installed: boolean;
  locked: boolean;
  timesheetId: number;
  month: number;
  year: number;
  monthLabel: string;
  status: string | null;
  /** What to show: "Payroll being processed" while a locked month still has coaches to pay, else the status. */
  displayStatus?: string | null;
  unpaidRows?: number;
  start: string | null;
  end: string | null;
  lockedAt: string | null;
  lockedBy: number | null;
  lockedByName: string | null;
  note: string | null;
  labelWarning: string | null;
}

/** One changed column of one payroll row in the final recalculation. */
export interface PayrollChange {
  payrollId: number;
  coachId: number;
  coachName: string | null;
  field: string;
  old: string | null;
  new: string | null;
}

/** POST /api/portal/payroll/sheet/{id}/process/preview (dry run, changes nothing). */
export interface ProcessPreview {
  timesheetId: number;
  monthLabel: string;
  status: string | null;
  coachesChanged: number;
  changes: PayrollChange[];
  netBefore: Record<string, number> | null;
  netAfter: Record<string, number> | null;
  paidRows: number;
  unpaidRows: number;
  labelWarning: string | null;
}

/** POST /api/portal/payroll/sheet/{id}/process */
export interface ProcessResult {
  ok: boolean;
  lock: PayrollLock | null;
  coachesChanged: number;
  changes: PayrollChange[];
}

/** One row of GET /api/portal/payroll/changes (collapsed per batch/record/field). */
export interface ChangeItem {
  logId: number;
  batchId: string | null;
  at: string;
  kind: string;
  action: string;
  table: string | null;
  recordId: number | null;
  coachId: number | null;
  coachName: string | null;
  recordDate: string | null;
  field: string | null;
  old: string | null;
  new: string | null;
  userId: number | null;
  userName: string | null;
  userGuessed: boolean;
  source: string;
  url: string | null;
  note: string | null;
  /** Not in the contract; used for the payroll-row link when the API sends it. */
  timesheetId?: number | null;
}

export interface ChangesPeriod {
  timesheetId: number;
  month: number;
  year: number;
  monthLabel: string;
  start: string | null;
  end: string | null;
  status: string | null;
  displayStatus?: string | null;
  locked: boolean;
  lockedAt: string | null;
  lockedByName: string | null;
}

export interface ChangesResponse {
  installed: boolean;
  period: ChangesPeriod | null;
  items: ChangeItem[];
  truncated?: boolean;
  /** When the change log began; nothing older is in it. */
  logStartedAt?: string | null;
}

/** The name of a processed (locked) month while coaches are still to be paid (the API's wording). */
export const PAYROLL_PROCESSING = 'Payroll being processed';

/** Badge colours of a timesheet status: Open green, being processed violet, Closed blue, ClosedNoPayment rose. */
export function timesheetStatusClass(status: string | null | undefined): string {
  const s = String(status ?? '');
  return s === 'Open' ? 'bg-emerald-100 text-emerald-800'
    : s === PAYROLL_PROCESSING ? 'bg-violet-100 text-violet-800'
    : s === 'ClosedNoPayment' ? 'bg-rose-100 text-rose-800'
    : 'bg-sky-100 text-sky-800';
}

export const fetchPayrollLock = (timesheetId: number | string) =>
  apiRequest<PayrollLock>(`/api/portal/payroll/sheet/${timesheetId}/lock`);

/** Process / Unlock are Site Master actions (the API guards them too). */
export const isSiteMasterUser = () => (getStoredUser()?.userType || '').toLowerCase() === 'sitemaster';

export const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

// ── Friendly field names (change log + process preview) ─────────────────────
const DISCIPLINE_LABEL: Record<string, string> = {
  Private: 'Private', Team: 'Team', School: 'School', AquaGym: 'Aqua Gym',
  AquaBaby: 'Aqua Baby', Physio: 'Physio', Misc: 'Misc',
};

const FIELD_NAMES: Record<string, string> = {
  // tbl_TimeSheet_Payroll
  PayrollNetToPay: 'Net to pay',
  PayrollPenalty: 'Penalty',
  PayrollBonus: 'Bonus',
  PayrollLoansShort: 'Advance',
  PayrollLoansLong: 'Loans',
  PayrollSalary: 'Salary',
  PayrollSalaryMain: 'Full salary',
  PayrollSalaryPercentage: 'Salary %',
  PayrollSalaryCurrency: 'Salary currency',
  PayrollHrlyCurrency: 'Hourly currency',
  PayrollRate: 'USD→LBP rate',
  PayrollIndivPaid: 'Paid',
  PayrollIndivNoWork: 'No work',
  TimeSheetID: 'Payroll sheet',
  CoachID: 'Coach',
  // tbl_Coaches_Attendance
  Coaches_Attendance_AbsentDeduct: 'Deduction',
  Coaches_Attendance_AbsentDeductReason: 'Deduction reason',
  Coaches_Attendance_Date: 'Date',
  Coaches_Attendance_CoachID: 'Coach',
  Coaches_Attendance_ReasonID: 'Reason',
  Coaches_Attendance_Approvedby: 'Approved by',
  Coaches_Attendance_ApprovedManager: 'Manager approved',
  Coaches_Attendance_EarlyLeave: 'Early leave',
  // tbl_TimeSheet_Addons
  AddonType: 'Type',
  AddonAmount: 'Amount',
  AddonCurrency: 'Currency',
  AddonCount: 'Payments',
  AddonDate: 'Date',
  AddonRemarks: 'Remarks',
  // tbl_Expenses
  ExpensePaidAmount: 'Amount',
  ExpenseAmount: 'Expense amount',
  ExpenseCoachId: 'Coach',
  ExpensePaidCurrency: 'Currency',
  ExpensePaidCurrencyRate: 'USD→LBP rate',
  ExpenseSemesterId: 'Semester',
  ExpenseDate: 'Date',
  ExpenseType: 'Type',
  ExpenseRemarks: 'Remarks',
  // tbl_TimeSheet
  TimesheetStatus: 'Status',
  TimesheetMonth: 'Month',
  TimesheetYr: 'Year',
  TimesheetStartDate: 'Start date',
  TimesheetEndDate: 'End date',
  TimeSheetCurrencyRate: 'USD→LBP rate',
  TimesheetSalaryPercent: 'Salary %',
  TimesheetRemarks: 'Remarks',
  // tbl_Coaches (pay)
  CoachActive: 'Active',
  CoachPayrollSalary: 'Payroll salary',
  CoachPayrollSalaryEffective: 'Payroll salary (effective)',
  CoachPayrollSalaryCurrency: 'Salary currency',
  CoachPayrollHrlyCurrency: 'Hourly currency',
  CoachPayrollPRHour: 'Private rate',
  CoachPayrollTeamHour: 'Team rate',
  CoachPayrollSchoolHour: 'School rate',
  CoachPayrollAquaGymHour: 'Aqua Gym rate',
  CoachPayrollAquaBabyHour: 'Aqua Baby rate',
  CoachPayrollPhysioHour: 'Physio rate',
  CoachPayrollMiscHour: 'Misc rate',
  CoachWeeklyHrs: 'Weekly hours',
};

/** "SomeFieldName" → "Some field name" (acronyms such as USD or ID stay). */
function splitCamel(s: string): string {
  const words = s
    .replace(/_/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .trim()
    .split(/\s+/);
  return words
    .map((w, i) => (/^[A-Z0-9]{2,}$/.test(w) ? w : i === 0 ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase()))
    .join(' ');
}

export function friendlyField(field: string | null | undefined): string {
  if (!field) return '';
  if (FIELD_NAMES[field]) return FIELD_NAMES[field];
  if (/^Installment /.test(field)) return field; // "Installment Nov 2026" stays as is
  let m = /^Payroll(Private|Team|School|AquaGym|AquaBaby|Physio|Misc)Hr(CntSuperVisor|Cnt)?$/i.exec(field);
  if (m) {
    const key = Object.keys(DISCIPLINE_LABEL).find((k) => k.toLowerCase() === m![1].toLowerCase()) ?? m[1];
    const d = DISCIPLINE_LABEL[key] ?? m[1];
    const part = (m[2] ?? '').toLowerCase();
    return part === 'cntsupervisor' ? `${d} hrs (supervisor)` : part === 'cnt' ? `${d} hrs` : `${d} rate`;
  }
  m = /^Payment(\d{1,2})(Month|Yr|YR)?$/.exec(field);
  if (m) return `Payment ${m[1]} ${!m[2] ? 'amount' : m[2] === 'Month' ? 'month' : 'year'}`;
  if (field.startsWith('Coaches_Attendance_')) return splitCamel(field.slice('Coaches_Attendance_'.length));
  if (/^CoachPayroll/.test(field)) return splitCamel(field.slice('CoachPayroll'.length));
  return splitCamel(field);
}

// ── Values in the log (stored as text: decimals as is, bits 0/1, dates yyyy-MM-dd HH:mm:ss) ──
// A value is formatted by what its COLUMN holds, never by how the text looks, so
// remarks, reasons and other free text show exactly as typed (a remark starting
// with "2026" or with a date stays whole). Column types are those of the logged
// tables (tbl_TimeSheet, tbl_TimeSheet_Payroll, tbl_TimeSheet_Addons,
// tbl_Coaches_Attendance, tbl_Expenses, tbl_Coaches). Ids, months and years are
// numbers too but stay plain, like any column not listed here.
type FieldKind = 'number' | 'date' | 'bool' | 'text';

const BOOL_FIELDS = new Set([
  'PayrollIndivPaid', 'PayrollIndivNoWork', 'CoachActive',
  'Coaches_Attendance_Absent', 'Coaches_Attendance_Late', 'Coaches_Attendance_EarlyLeave',
  'Coaches_Attendance_Approved', 'Coaches_Attendance_ApprovedManager',
]);
const DATE_FIELDS = new Set([
  'TimesheetStartDate', 'TimesheetEndDate', 'Coaches_Attendance_Date', 'AddonDate', 'ExpenseDate',
]);
const NUMBER_FIELDS = new Set([
  'TimesheetSalaryPercent', 'TimeSheetCurrencyRate', 'AddonAmount', 'AddonCount',
  'ExpensePaidAmount', 'ExpensePaidCurrencyRate', 'ExpenseAmount',
  'CoachPayrollSalary', 'CoachPayrollSalaryEffective', 'CoachWeeklyHrs',
]);
// Payroll row amounts, rates and hour counts; add-on PaymentN amounts (not their
// month/year); coach hourly rates; "Installment Nov 2026" rows ("150 USD").
const NUMBER_FIELD = new RegExp(
  '^(Payroll(Rate|SalaryMain|SalaryPercentage|Salary|Bonus|LoansShort|LoansLong|Penalty|NetToPay'
  + '|(Private|Team|School|AquaGym|AquaBaby|Physio|Misc)Hr(CntSuperVisor|Cnt)?)'
  + '|Payment\\d{1,2}|CoachPayroll[A-Za-z]+Hour|Installment .+)$',
);

function fieldKind(field: string | null | undefined): FieldKind {
  if (!field) return 'text';
  if (BOOL_FIELDS.has(field)) return 'bool';
  if (DATE_FIELDS.has(field)) return 'date';
  if (NUMBER_FIELDS.has(field) || NUMBER_FIELD.test(field)) return 'number';
  return 'text';
}

const DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?$/;
const NUMBER = /^-?\d+(\.\d+)?$/;
const NUMBER_UNIT = /^(-?\d+(?:\.\d+)?)\s+(\S+)$/; // "150 USD" (installment rows)

const fmtNum = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 });

/** A numeric column's value as number + unit ("526" → 526/'', "150 USD" → 150/'USD'), else null. */
function splitNumber(v: string | null | undefined): { n: number; unit: string } | null {
  if (v == null) return null;
  const s = String(v).trim();
  if (NUMBER.test(s)) return { n: Number(s), unit: '' };
  const p = NUMBER_UNIT.exec(s);
  return p ? { n: Number(p[1]), unit: p[2] } : null;
}

/** Display text for a logged value; null stays null (the caller shows a dash). */
export function fmtLogValue(field: string | null | undefined, v: string | null | undefined): string | null {
  if (v == null) return null;
  const s = String(v);
  if (s === '') return '(empty)';
  switch (fieldKind(field)) {
    case 'bool':
      return s === '1' ? 'Yes' : s === '0' ? 'No' : s;
    case 'date': {
      const d = DATE_TIME.exec(s.trim());
      if (!d) return s;
      const date = `${d[3]}/${d[2]}/${d[1]}`;
      const midnight = !d[4] || (d[4] === '00' && d[5] === '00' && (d[6] ?? '00') === '00');
      return midnight ? date : `${date} ${d[4]}:${d[5]}`;
    }
    case 'number': {
      const n = splitNumber(s);
      return n ? `${fmtNum(n.n)}${n.unit ? ` ${n.unit}` : ''}` : s;
    }
    default:
      return s;
  }
}

/** -1 decrease, 1 increase, 0 not comparable (only numeric columns compare, in the same unit). */
export function valueTrend(field: string | null | undefined, oldV: string | null | undefined, newV: string | null | undefined): -1 | 0 | 1 {
  if (fieldKind(field) !== 'number') return 0;
  const a = splitNumber(oldV), b = splitNumber(newV);
  if (!a || !b || a.unit.toUpperCase() !== b.unit.toUpperCase() || a.n === b.n) return 0;
  return b.n < a.n ? -1 : 1;
}

/** One quoted CSV cell. Text a spreadsheet would run as a formula (first character
 *  = + - @, or a tab / carriage return) gets a leading apostrophe, so remarks,
 *  reasons and names typed by users stay text; real numbers such as -150 stay. */
export function csvCell(v: unknown): string {
  if (v == null) return '""';
  let s = String(v);
  if (typeof v !== 'number' && /^[\t\r]|^\s*[=+\-@]/.test(s) && !NUMBER.test(s.trim())) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

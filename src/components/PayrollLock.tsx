// "Process payroll" (final recalculation + lock) and the locked-month banner,
// used by the payroll sheet and Private Hrs. Contract: payroll-lock/DESIGN.md §3.1.
// Locking is enforced in the database (triggers), so these only explain it and
// keep the inputs from inviting edits that would be refused.

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, AlertTriangle, CheckCircle2, Loader2, Lock, Unlock, X } from 'lucide-react';
import { apiRequest } from '../api/portalApi';
import { fmtDate, fmtDateTime } from '../lib/dates';
import {
  fetchPayrollLock, friendlyField, fmtLogValue, valueTrend,
  type PayrollChange, type PayrollLock, type ProcessPreview, type ProcessResult,
} from '../lib/payrollLock';
import { toast } from './Toast';

// ── Modal shell: portaled to body (page wrappers animate with transforms).
// Escape, or a click that starts AND ends on the dimmed overlay, closes it
// unless an action is running (a text selection dragged out of the panel must
// not close it and lose what was typed). Focus moves into the dialog when it
// opens, Tab / Shift+Tab stay inside it, and focus returns to the opener when
// it closes. ──────────────────────────────────────────────────────────────────
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), '
  + 'select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function Dialog({ onClose, busy, labelledBy, width = 'max-w-2xl', initialFocus, children }: {
  onClose: () => void; busy?: boolean; labelledBy: string; width?: string;
  /** Selector of the field to focus on open; by default the panel itself. */
  initialFocus?: string;
  children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const press = useRef({ down: false, up: false });

  // Once per opening: focus in, and back to the opener (if still on the page) on close.
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const field = initialFocus ? panel.current?.querySelector<HTMLElement>(initialFocus) : null;
    (field ?? panel.current)?.focus();
    return () => { if (opener?.isConnected) opener.focus(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once per opening

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { if (!busy) onClose(); return; }
      const box = panel.current;
      if (e.key !== 'Tab' || !box) return;
      const items = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.getClientRects().length > 0);
      const active = document.activeElement;
      if (items.length === 0) { e.preventDefault(); box.focus(); return; }
      const first = items[0], last = items[items.length - 1];
      if (!box.contains(active)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
      else if (e.shiftKey && (active === first || active === box)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, busy]);

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      onMouseDown={(e) => { press.current.down = e.target === e.currentTarget; }}
      onMouseUp={(e) => { press.current.up = e.target === e.currentTarget; }}
      onClick={(e) => {
        const onOverlay = press.current.down && press.current.up && e.target === e.currentTarget;
        press.current = { down: false, up: false };
        if (onOverlay && !busy) onClose();
      }}>
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby={labelledBy} tabIndex={-1}
        className={`w-full ${width} max-h-[90vh] overflow-y-auto rounded-2xl bg-white shadow-xl p-5 focus:outline-none`}
        onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>,
    document.body,
  );
}

function DialogTitle({ id, children, onClose, busy }: { id: string; children: ReactNode; onClose: () => void; busy?: boolean }) {
  return (
    <div className="mb-3 flex items-start gap-3">
      <h2 id={id} className="flex-1 text-base font-bold text-slate-800 leading-tight">{children}</h2>
      <button type="button" onClick={onClose} disabled={busy} title="Close"
        className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 disabled:opacity-40"><X className="size-4" /></button>
    </div>
  );
}

const ErrorLine = ({ text }: { text: string }) => (
  <div className="flex items-center gap-2 bg-red-50 border border-red-100 rounded-xl p-3 mb-3">
    <AlertCircle className="size-4 text-red-500 shrink-0" />
    <p className="text-sm text-red-600">{text}</p>
  </div>
);

const lockedBy = (l: PayrollLock) => l.lockedByName || 'a Site Master';

// ── Banner: shown under the toolbar while a month is locked ───────────────────
export function PayrollLockBanner({ lock, onUnlock }: { lock: PayrollLock; onUnlock?: () => void }) {
  return (
    <div data-testid="payroll-lock-banner" className="flex flex-wrap items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 mb-4">
      <Lock className="size-4 text-amber-600 shrink-0 mt-0.5" aria-hidden />
      <div className="flex-1 min-w-0 text-sm text-amber-800">
        <p>
          <b>{lock.monthLabel} is locked</b> — processed by {lockedBy(lock)} on {fmtDateTime(lock.lockedAt)}.
          {' '}Numbers can't change; Paid can still be ticked.
        </p>
        {lock.note && <p className="mt-0.5 text-amber-700">Note: {lock.note}</p>}
      </div>
      {onUnlock && (
        <button type="button" onClick={onUnlock}
          className="flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-100">
          <Unlock className="size-3.5" /> Unlock
        </button>
      )}
    </div>
  );
}

// ── Process payroll: preview (dry run) → confirm (recalculate + lock) ────────
type SheetRow = Record<string, unknown>;
type CoachChanges = { key: number; name: string; currency: string; fields: PayrollChange[]; net: PayrollChange | null };

const CURS = ['USD', 'LBP'];
const fmtMoney = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 0 });

function OldNew({ field, oldV, newV, prefix = '' }: { field: string; oldV: string | null; newV: string | null; prefix?: string }) {
  const t = valueTrend(field, oldV, newV);
  const cls = t < 0 ? 'text-rose-600' : t > 0 ? 'text-emerald-600' : 'text-slate-800';
  const show = (v: string | null) => fmtLogValue(field, v) ?? '—';
  return (
    <span className="tabular-nums whitespace-nowrap">
      <span className="text-slate-500">{prefix}{show(oldV)}</span>
      <span className="mx-1 text-slate-400">→</span>
      <span className={`font-semibold ${cls}`}>{prefix}{show(newV)}</span>
    </span>
  );
}

export function ProcessPayrollModal({ timesheetId, lock, rows, unsavedCount = 0, onClose, onDone }: {
  timesheetId: number;
  lock: PayrollLock;
  /** The sheet's rows, for each coach's currency and current net. */
  rows: SheetRow[];
  unsavedCount?: number;
  onClose: () => void;
  onDone: (res: ProcessResult) => void;
}) {
  const [preview, setPreview] = useState<ProcessPreview | null>(null);
  const [previewing, setPreviewing] = useState(true);
  const [previewError, setPreviewError] = useState('');
  const [note, setNote] = useState('');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');

  function runPreview() {
    setPreviewing(true);
    setPreviewError('');
    apiRequest<ProcessPreview>(`/api/portal/payroll/sheet/${timesheetId}/process/preview`, { method: 'POST' })
      .then((p) => setPreview(p))
      .catch((e) => setPreviewError(e instanceof Error ? e.message : 'Could not run the preview.'))
      .finally(() => setPreviewing(false));
  }
  // Once per opening (StrictMode re-runs effects in dev; each preview writes a log row).
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    runPreview();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const label = preview?.monthLabel || lock.monthLabel || `Timesheet #${timesheetId}`;
  const range = `${fmtDate(lock.start)}–${fmtDate(lock.end)}`;

  const byCoach = useMemo<CoachChanges[]>(() => {
    const rowOf = new Map(rows.map((r) => [Number(r.PayrollID), r]));
    const m = new Map<number, CoachChanges>();
    for (const c of preview?.changes ?? []) {
      const key = c.payrollId || c.coachId;
      let g = m.get(key);
      if (!g) {
        const r = rowOf.get(c.payrollId);
        g = {
          key,
          name: c.coachName || (r ? String(r.CoachFullName ?? '') : '') || `Coach #${c.coachId}`,
          currency: r && String(r.PayrollSalaryCurrency ?? '') === 'LBP' ? 'LL ' : r ? '$ ' : '',
          fields: [],
          net: null,
        };
        m.set(key, g);
      }
      if (c.field === 'PayrollNetToPay') g.net = c; else g.fields.push(c);
    }
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [preview, rows]);

  const totals = CURS.filter((c) => Number(preview?.netBefore?.[c] ?? 0) !== 0 || Number(preview?.netAfter?.[c] ?? 0) !== 0);
  const closedSheet = (preview?.status ?? '').toLowerCase() === 'closed';

  async function confirm() {
    setWorking(true);
    setError('');
    try {
      const n = note.trim();
      const res = await apiRequest<ProcessResult>(`/api/portal/payroll/sheet/${timesheetId}/process`, {
        method: 'POST',
        body: JSON.stringify(n ? { note: n } : {}),
      });
      toast.success(`${label} is locked.`);
      onDone(res);
    } catch (e) {
      const m = e instanceof Error ? e.message : 'Could not process the payroll.';
      setError(m);
      toast.error(m);
      setWorking(false);
    }
  }

  return (
    <Dialog onClose={onClose} busy={working} labelledBy="process-payroll-title">
      <DialogTitle id="process-payroll-title" onClose={onClose} busy={working}>Process {label} payroll</DialogTitle>

      <p className="text-sm text-slate-600 mb-3">
        This runs the recalculation from HR one last time, then <b>LOCKS {label}</b>. After that, absences dated {range},
        add-on installments for {label} (bonus, penalty, loans), advances, hours and this sheet can't be changed
        — in the new portal or the old system. Paid can still be ticked. Only a Site Master can unlock it.
      </p>

      {unsavedCount > 0 && (
        <p className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-2.5 mb-3 text-sm text-amber-800">
          <AlertTriangle className="size-4 shrink-0 mt-0.5" />
          You have {unsavedCount} unsaved change(s) on this page; they are discarded when the sheet reloads.
        </p>
      )}

      {previewing ? (
        <div className="flex items-center gap-2 rounded-xl bg-slate-50 p-4 mb-3 text-sm text-slate-500">
          <Loader2 className="size-4 animate-spin text-[#1e5c97]" /> Checking what the final recalculation would change…
        </div>
      ) : previewError ? (
        <div className="mb-3">
          <ErrorLine text={previewError} />
          <button type="button" onClick={runPreview} className="text-sm font-semibold text-[#1e5c97] hover:underline">Try again</button>
        </div>
      ) : preview && (
        <div className="mb-3 space-y-2.5">
          {preview.labelWarning && (
            <p className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-sm text-amber-800">
              <AlertTriangle className="size-4 shrink-0 mt-0.5" /> {preview.labelWarning}
            </p>
          )}
          {closedSheet && (
            <p className="rounded-xl border border-sky-100 bg-sky-50 p-2.5 text-sm text-sky-800">
              This sheet is already Closed, so the recalculation is skipped and the numbers stay as they are.
            </p>
          )}
          {byCoach.length === 0 ? (
            <p data-testid="process-no-changes" className="flex items-center gap-2 text-sm font-semibold text-emerald-700">
              <CheckCircle2 className="size-4" /> No numbers will change.
            </p>
          ) : (
            <>
              <p className="text-sm font-semibold text-slate-700">The final recalculation will change these coaches:</p>
              <div className="overflow-x-auto rounded-xl border border-slate-100">
                <table data-testid="process-changes" className="w-full text-sm">
                  <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-3 py-2 text-left font-semibold">Coach</th>
                      <th className="px-3 py-2 text-left font-semibold">What changes</th>
                      <th className="px-3 py-2 text-right font-semibold">Net before → after</th>
                    </tr>
                  </thead>
                  <tbody>
                    {byCoach.map((g) => (
                      <tr key={g.key} className="border-t border-slate-100 align-top">
                        <td className="px-3 py-2 font-semibold text-slate-700 whitespace-nowrap">{g.name}</td>
                        <td className="px-3 py-2">
                          {g.fields.length === 0 ? <span className="text-slate-400">Net to pay only</span> : (
                            <ul className="space-y-0.5">
                              {g.fields.map((f) => (
                                <li key={f.field}>
                                  <span className="text-slate-600">{friendlyField(f.field)}:</span>{' '}
                                  <OldNew field={f.field} oldV={f.old} newV={f.new} />
                                </li>
                              ))}
                            </ul>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {g.net ? <OldNew field="PayrollNetToPay" oldV={g.net.old} newV={g.net.new} prefix={g.currency} />
                            : <span className="text-slate-400">unchanged</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          {totals.length > 0 && (
            <p data-testid="process-totals" className="text-sm text-slate-700">
              <span className="font-semibold">Net to pay:</span>{' '}
              {totals.map((c, i) => (
                <span key={c} className="tabular-nums">
                  {i > 0 && ', '}{c} {fmtMoney(Number(preview.netBefore?.[c] ?? 0))} → <b>{fmtMoney(Number(preview.netAfter?.[c] ?? 0))}</b>
                </span>
              ))}
            </p>
          )}
          <p className="text-xs text-slate-400">
            {preview.unpaidRows} unpaid row(s) are recalculated; {preview.paidRows} row(s) already marked Paid stay as they are.
          </p>
        </div>
      )}

      <label className="block text-xs font-semibold text-slate-500 mb-1" htmlFor="process-note">Note (optional)</label>
      <input id="process-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} disabled={working}
        placeholder="e.g. Bank list sent on 27/11"
        className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1e5c97]/40 disabled:bg-slate-50" />

      {error && <div className="mt-3"><ErrorLine text={error} /></div>}

      <div className="mt-4 flex items-center justify-end gap-2">
        <button type="button" onClick={onClose} disabled={working}
          className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50">Cancel</button>
        <button type="button" onClick={confirm} disabled={working || previewing || !preview}
          className="btn-grad flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-60">
          {working ? <Loader2 className="size-4 animate-spin" /> : <Lock className="size-4" />} Recalculate &amp; lock {label}
        </button>
      </div>
    </Dialog>
  );
}

// ── Unlock: Site Master only, with a reason that goes into the change log ────
/** The timesheet form's Status. Choosing "Payroll being processed" opens the Process dialog (after
 *  saving the form's other fields with the stored status); changing a processed month's status
 *  opens Unlock first. */
export function TimesheetStatusGate({ timesheetId, mode, savePatch, onCancel, onDone }: {
  timesheetId: number;
  mode: 'process' | 'unlock';
  /** process: the form's fields with the STORED status, saved before the dialog opens. */
  savePatch?: Record<string, unknown>;
  onCancel: () => void;
  onDone: () => void;
}) {
  const [lock, setLock] = useState<PayrollLock | null>(null);
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => {
      try {
        if (mode === 'process' && savePatch)
          await apiRequest(`/api/portal/edit/timesheet/${timesheetId}`, { method: 'PUT', body: JSON.stringify(savePatch) });
        const l = await fetchPayrollLock(timesheetId);
        if (!l.installed) { toast.error('The payroll lock is not installed on the database yet.'); onCancel(); return; }
        if (mode === 'process' && l.locked) { toast.info(`${l.monthLabel} is already processed.`); onDone(); return; }
        if (mode === 'unlock' && !l.locked) { onDone(); return; }
        setLock(l);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : 'Could not open the payroll lock.');
        onCancel();
      }
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!lock) return null;
  return mode === 'process'
    ? <ProcessPayrollModal timesheetId={timesheetId} lock={lock} rows={[]} onClose={onCancel} onDone={() => onDone()} />
    : <UnlockPayrollModal timesheetId={timesheetId} lock={lock} onClose={onCancel} onDone={() => onDone()} />;
}

export function UnlockPayrollModal({ timesheetId, lock, onClose, onDone }: {
  timesheetId: number;
  lock: PayrollLock;
  onClose: () => void;
  onDone: (lock: PayrollLock | null) => void;
}) {
  const [reason, setReason] = useState('');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const label = lock.monthLabel || `Timesheet #${timesheetId}`;
  const valid = reason.trim().length >= 5;

  async function confirm() {
    if (!valid) return;
    setWorking(true);
    setError('');
    try {
      const res = await apiRequest<{ ok: boolean; lock: PayrollLock | null }>(`/api/portal/payroll/sheet/${timesheetId}/unlock`, {
        method: 'POST',
        body: JSON.stringify({ reason: reason.trim() }),
      });
      toast.success(`${label} is unlocked.`);
      onDone(res?.lock ?? null);
    } catch (e) {
      const m = e instanceof Error ? e.message : 'Could not unlock the payroll.';
      setError(m);
      toast.error(m);
      setWorking(false);
    }
  }

  return (
    <Dialog onClose={onClose} busy={working} labelledBy="unlock-payroll-title" width="max-w-md" initialFocus="#unlock-reason">
      <DialogTitle id="unlock-payroll-title" onClose={onClose} busy={working}>Unlock {label}?</DialogTitle>
      <p className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-2.5 mb-3 text-sm text-amber-800">
        <AlertTriangle className="size-4 shrink-0 mt-0.5" />
        Unlocking lets recalculations and edits change {label} again.
      </p>
      <label className="block text-xs font-semibold text-slate-500 mb-1" htmlFor="unlock-reason">Reason (required)</label>
      <textarea id="unlock-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={500} disabled={working}
        placeholder="Why does this month need to change?"
        className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1e5c97]/40 disabled:bg-slate-50" />
      <p className={`mt-1 text-xs ${valid ? 'text-slate-400' : 'text-amber-700'}`}>At least 5 characters. It is saved in the change log.</p>
      {error && <div className="mt-3"><ErrorLine text={error} /></div>}
      <div className="mt-4 flex items-center justify-end gap-2">
        <button type="button" onClick={onClose} disabled={working}
          className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50">Cancel</button>
        <button type="button" onClick={confirm} disabled={working || !valid}
          className="flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-50">
          {working ? <Loader2 className="size-4 animate-spin" /> : <Unlock className="size-4" />} Unlock {label}
        </button>
      </div>
    </Dialog>
  );
}

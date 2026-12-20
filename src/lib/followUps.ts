// Shared by the Follow-ups page and its Forms tab: styles, dates and texts.

import { createContext, useContext } from 'react';

// One branch at a time (user 2026-12-19); Dunes is the one that opens first.
export interface Branch { id: number; name: string }
export const FIRST_BRANCH: Branch = { id: 13, name: 'Dunes' };
export const BranchContext = createContext<Branch>(FIRST_BRANCH);
export const useBranch = () => useContext(BranchContext);

export const PANEL = 'bg-white border border-slate-200 rounded-xl';
export const BTN = 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-pswm-tint disabled:opacity-50 disabled:cursor-default cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pswm';
export const PRIMARY = 'inline-flex items-center justify-center gap-1.5 rounded-lg bg-pswm px-4 py-2 text-sm font-semibold text-white hover:bg-pswm-dark disabled:opacity-40 disabled:cursor-default cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pswm';
export const INPUT = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus-visible:outline-2 focus-visible:outline-pswm';
export const TH = 'px-4 py-2.5 text-xs font-semibold text-slate-600 text-left';

const parse = (iso: string) => { const [y, m, d] = iso.slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
const toIso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const addDays = (iso: string, n: number) => { const d = parse(iso); d.setDate(d.getDate() + n); return toIso(d); };
export const day = (iso: string) => parse(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');
export const and = (a: string[]) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const failText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again.');

// ── Forms to parents ─────────────────────────────────────────────────────────
export type Kind = 'feedback' | 'info';
/** Group semesters and private packages have their own tab of forms. */
export type Side = 'Group' | 'Private';
export const onSide = (side: Side) => (x: { type?: Side }) => (x.type ?? 'Group') === side;
export interface Answer {
  type?: Side; id: number; studentId: number; name: string; at: string; contactName: string; contactPhone: string; medicalNone: boolean; medical: string | null;
  siblings: string | null; back: 'same' | 'other' | 'no' | null; backNote: string | null; oldName: string | null; oldPhone: string | null; oldMedical: string | null;
}
export interface Batch {
  type?: Side; batch: string; label: string; kind: Kind; at: string; by: string; students: number; parents: number; answered: number; waiting: number; failed: number; error: string | null;
  coach: number | null; progress: number | null; recommend: number | null;
}
export interface FormsData {
  ready: boolean; canSend: boolean; sending: boolean; groups: { key: string; label: string; ends: string | null; ended: boolean }[]; text: Record<Kind, string>;
  sent: Batch[]; review: Answer[]; open: { id: number; studentId: number; kind: Kind; expires: string; tries: number }[];
  auto: { package: boolean; semester: boolean; reminder: boolean };
}
export const BACK = { same: 'Yes, same day and time', other: 'Yes, another day or time', no: 'Not now' } as const;

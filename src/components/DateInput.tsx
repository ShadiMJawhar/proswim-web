// Date field that always reads and writes dd/mm/yyyy. The native
// <input type="date"> renders in the browser/OS region order (mm/dd on an
// en-US machine) and that cannot be styled away, so we own the text box.
//
// The calendar is our own popup too. It used to be a hidden native date input
// opened with showPicker(); Safari on the Mac only closes its picker when that
// input loses focus, and the hidden input never had focus, so the calendar
// stayed on screen (Add-on form, Dec 2026). This one closes on a pick, on
// Escape, on the icon again and on a click anywhere else, in every browser.
//
// Drop-in for <input type="date">: `value` is ISO yyyy-mm-dd and `onChange`
// receives an event-shaped object, so existing `(e) => set(e.target.value)`
// handlers work unchanged.

import { useEffect, useLayoutEffect, useRef, useState, type InputHTMLAttributes } from 'react';
import { createPortal } from 'react-dom';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';

type Native = InputHTMLAttributes<HTMLInputElement>;

interface Props extends Omit<Native, 'value' | 'onChange' | 'type'> {
  value: string; // ISO yyyy-mm-dd or ''
  onChange: (e: { target: { value: string } }) => void;
}

const pad = (n: number) => String(n).padStart(2, '0');
const isoOf = (y: number, m0: number, d: number) => `${y}-${pad(m0 + 1)}-${pad(d)}`;
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

function todayIso(): string {
  const t = new Date();
  return isoOf(t.getFullYear(), t.getMonth(), t.getDate());
}

/** ISO yyyy-mm-dd → dd/mm/yyyy ('' when empty/unparseable). */
function toDisplay(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

/** dd/mm/yyyy → ISO yyyy-mm-dd, or null when incomplete or not a real date. */
function toIso(text: string): string | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text.trim());
  if (!m) return null;
  const d = Number(m[1]), mo = Number(m[2]), y = Number(m[3]);
  const dt = new Date(y, mo - 1, d);
  // Reject roll-overs like 31/02 → 03/03.
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
  return `${y}-${pad(mo)}-${pad(d)}`;
}

export function DateInput({ value, onChange, className, disabled, min, max, ...rest }: Props) {
  const [text, setText] = useState(() => toDisplay(value));
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLSpanElement>(null);

  // Follow external value changes (defaults, resets, loads).
  useEffect(() => { setText(toDisplay(value)); }, [value]);
  useEffect(() => { if (disabled) setOpen(false); }, [disabled]);

  const emit = (iso: string) => onChange({ target: { value: iso } });

  // Auto-insert the slashes while the user types digits; commit as soon as a
  // full valid date is present so filters can auto-apply.
  function handleTyping(raw: string) {
    const digits = raw.replace(/\D/g, '').slice(0, 8);
    const t =
      digits.length > 4 ? `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`
      : digits.length > 2 ? `${digits.slice(0, 2)}/${digits.slice(2)}`
      : digits;
    setText(t);
    if (digits.length === 0) emit('');
    else if (digits.length === 8) { const iso = toIso(t); if (iso) emit(iso); }
  }

  // On blur, snap back to the last good value if what's typed isn't a date.
  function handleBlur() {
    if (text.trim() === '') { emit(''); return; }
    const iso = toIso(text);
    if (iso) emit(iso); else setText(toDisplay(value));
  }

  return (
    <span ref={anchor} className="relative inline-flex items-center">
      <input
        {...rest}
        type="text"
        inputMode="numeric"
        placeholder="dd/mm/yyyy"
        value={text}
        disabled={disabled}
        onChange={(e) => handleTyping(e.target.value)}
        onBlur={handleBlur}
        className={`${className ?? ''} pr-7`}
      />
      <button
        type="button"
        tabIndex={-1}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        aria-label={open ? 'Close calendar' : 'Open calendar'}
        aria-expanded={open}
        className="absolute right-1.5 text-slate-400 hover:text-slate-600 disabled:opacity-40"
      >
        <CalendarDays className="size-3.5" />
      </button>
      {open && anchor.current && (
        <Calendar
          anchor={anchor.current}
          value={toIso(text) ?? value}
          min={min == null ? '' : String(min)}
          max={max == null ? '' : String(max)}
          onPick={(iso) => { setText(toDisplay(iso)); emit(iso); setOpen(false); }}
          onClose={() => setOpen(false)}
        />
      )}
    </span>
  );
}

interface CalendarProps {
  anchor: HTMLElement;
  value: string;
  min: string;
  max: string;
  onPick: (iso: string) => void;
  onClose: () => void;
}

function Calendar({ anchor, value, min, max, onPick, onClose }: CalendarProps) {
  const today = todayIso();
  const shown = /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : today;
  const [view, setView] = useState(() => ({ y: Number(shown.slice(0, 4)), m: Number(shown.slice(5, 7)) - 1 }));
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  // Fixed to the page (in <body>), so a card with overflow hidden cannot cut
  // it off; placed under the field's right edge, or above it near the bottom.
  useLayoutEffect(() => {
    function place() {
      const el = box.current;
      if (!el) return;
      const r = anchor.getBoundingClientRect();
      const w = el.offsetWidth, h = el.offsetHeight;
      const left = Math.min(Math.max(8, r.right - w), window.innerWidth - w - 8);
      let top = r.bottom + 4;
      if (top + h > window.innerHeight - 8 && r.top - h - 4 >= 8) top = r.top - h - 4;
      setPos({ top, left });
    }
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); };
  }, [anchor]);

  useEffect(() => {
    function outside(e: PointerEvent) {
      const t = e.target as Node;
      if (box.current?.contains(t) || anchor.contains(t)) return;
      onClose();
    }
    function key(e: KeyboardEvent) { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', key, true);
    return () => { document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', key, true); };
  }, [anchor, onClose]);

  const first = new Date(view.y, view.m, 1);
  const lead = (first.getDay() + 6) % 7; // Monday first
  const cells = Array.from({ length: 42 }, (_, i) => {
    const d = new Date(view.y, view.m, 1 - lead + i);
    return { iso: isoOf(d.getFullYear(), d.getMonth(), d.getDate()), day: d.getDate(), inMonth: d.getMonth() === view.m };
  });
  const blocked = (iso: string) => (!!min && iso < min) || (!!max && iso > max);
  const step = (n: number) => setView((v) => { const d = new Date(v.y, v.m + n, 1); return { y: d.getFullYear(), m: d.getMonth() }; });

  return createPortal(
    <div
      ref={box}
      role="dialog"
      aria-label="Choose a date"
      // Keep focus (and the text box's blur) where it is while clicking inside.
      onMouseDown={(e) => e.preventDefault()}
      style={{ position: 'fixed', top: pos?.top ?? -9999, left: pos?.left ?? -9999 }}
      className="z-[200] w-64 rounded-xl border border-slate-200 bg-white p-3 shadow-lg select-none"
    >
      <div className="flex items-center justify-between mb-2">
        <button type="button" onClick={() => step(-1)} aria-label="Previous month"
          className="rounded-md p-1 text-slate-500 hover:bg-slate-100"><ChevronLeft className="size-4" /></button>
        <span className="text-sm font-semibold text-slate-700">{MONTH_NAMES[view.m]} {view.y}</span>
        <button type="button" onClick={() => step(1)} aria-label="Next month"
          className="rounded-md p-1 text-slate-500 hover:bg-slate-100"><ChevronRight className="size-4" /></button>
      </div>
      <div className="grid grid-cols-7 gap-0.5 text-center">
        {WEEKDAYS.map((w) => <span key={w} className="py-1 text-[11px] font-semibold text-slate-400">{w}</span>)}
        {cells.map((c) => {
          const picked = c.iso === value;
          const off = blocked(c.iso);
          return (
            <button
              key={c.iso}
              type="button"
              disabled={off}
              onClick={() => onPick(c.iso)}
              aria-label={toDisplay(c.iso)}
              aria-pressed={picked}
              className={`h-8 rounded-md text-sm tabular-nums transition-colors disabled:cursor-not-allowed disabled:opacity-30 ${
                picked ? 'bg-[#1e5c97] font-semibold text-white'
                : c.iso === today ? 'font-semibold text-[#1e5c97] ring-1 ring-inset ring-[#1e5c97]/40 hover:bg-slate-100'
                : c.inMonth ? 'text-slate-700 hover:bg-slate-100'
                : 'text-slate-300 hover:bg-slate-50'}`}
            >
              {c.day}
            </button>
          );
        })}
      </div>
      <div className="mt-2 flex justify-between border-t border-slate-100 pt-2">
        <button type="button" disabled={blocked(today)} onClick={() => onPick(today)}
          className="rounded-md px-2 py-1 text-xs font-semibold text-[#1e5c97] hover:bg-slate-100 disabled:opacity-30">Today</button>
        <button type="button" onClick={onClose}
          className="rounded-md px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100">Close</button>
      </div>
    </div>,
    document.body,
  );
}

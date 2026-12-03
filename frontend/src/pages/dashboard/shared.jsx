import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { BellRing, CalendarClock, Check, Unlock } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import api from '../../services/api';

// Grade colours
export const GRADE_COLORS = { A: '#10b981', B: '#3b82f6', C: '#f59e0b', D: '#ef4444' };

// Status labels + badge styles
export const STATUS_LABELS = {
  draft: 'Draft',
  submitted: 'Submitted',
  unit_reviewed: 'Unit Reviewed',
  admin_reviewed: 'HR Reviewed',
  completed: 'Completed',
};
export const STATUS_COLORS = ['#64748b', '#818cf8', '#f59e0b', '#3b82f6', '#10b981'];
export const STATUS_BADGES = {
  draft: 'bg-slate-500/10 text-slate-400',
  submitted: 'bg-indigo-500/10 text-indigo-400',
  unit_reviewed: 'bg-amber-500/10 text-amber-400',
  admin_reviewed: 'bg-blue-500/10 text-blue-400',
  completed: 'bg-emerald-500/10 text-emerald-400',
};

export function getAccentColor() {
  const root = document.documentElement;
  return root.style.getPropertyValue('--accent-500').trim() || '#6366f1';
}

export function getAccentColor400() {
  const root = document.documentElement;
  return root.style.getPropertyValue('--accent-400').trim() || '#818cf8';
}

export function ChartTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-surface-900 border border-white/10 rounded-lg px-3 py-2 shadow-xl text-xs">
      <p className="text-slate-300 font-medium mb-1">{label}</p>
      {payload.map((entry, i) => (
        <p key={i} style={{ color: entry.color }} className="font-semibold">
          {entry.name}: {typeof entry.value === 'number' ? entry.value.toFixed(1) : entry.value}
          {entry.name?.includes('%') || entry.dataKey?.includes('Achievement') ? '%' : ''}
        </p>
      ))}
    </div>
  );
}

export function StatCard({ label, value, sub, delay = 0 }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay }}
      className="bg-surface-900/60 border border-white/[0.06] rounded-xl px-5 py-4 flex flex-col"
    >
      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">{label}</span>
      <span className="text-2xl font-bold text-white tabular-nums mt-1">{value}</span>
      {sub && <span className="text-xs text-slate-400 mt-0.5">{sub}</span>}
    </motion.div>
  );
}

export function ChartCard({ title, children, delay = 0, className = '' }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay }}
      className={`bg-surface-900/60 border border-white/[0.06] rounded-2xl p-6 ${className}`}
    >
      <h3 className="text-sm font-semibold text-white mb-4">{title}</h3>
      {children}
    </motion.div>
  );
}

export function LoadingState() {
  return (
    <div className="flex items-center justify-center py-32">
      <div className="flex flex-col items-center gap-3">
        <div className="w-8 h-8 border-2 border-accent-500 border-t-transparent rounded-full animate-spin" />
        <span className="text-sm text-slate-400">Loading dashboard...</span>
      </div>
    </div>
  );
}


// ── The two review rounds in a year ──
// Appraisals are run twice: January to June, then July to December. Anything
// that needs to say which round we are in asks here, so the two halves are
// defined once rather than inferred from a date in four different places.
export const REVIEW_HALVES = [
  { key: 'H1', ordinal: '1st Half', months: 'Jan — Jun', longMonths: 'January — June', firstMonth: 0, lastMonth: 5 },
  { key: 'H2', ordinal: '2nd Half', months: 'Jul — Dec', longMonths: 'July — December', firstMonth: 6, lastMonth: 11 },
];

export function reviewPeriodFor(date = new Date()) {
  const d = new Date(date);
  const year = d.getFullYear();
  const half = REVIEW_HALVES[d.getMonth() < 6 ? 0 : 1];
  return {
    ...half,
    year,
    id: `${year}-${half.key}`,
    // Last day of the half: day 0 of the following month.
    from: new Date(year, half.firstMonth, 1),
    to: new Date(year, half.lastMonth + 1, 0),
    label: `${half.longMonths} ${year}`,
  };
}

// Which round an appraisal belongs to is decided by the day its period
// starts, so a cycle raised for Jan-Jun stays in that round all year.
export function isInReviewPeriod(appraisal, period = reviewPeriodFor()) {
  if (!appraisal?.reviewPeriodFrom) return false;
  const from = new Date(appraisal.reviewPeriodFrom);
  return from >= period.from && from <= period.to;
}

const DAY = 86400000;

function startOfDay(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

// "Friday 11 December", the way somebody would say it out loud.
export function formatDeadline(value) {
  return new Date(value).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
}

// Whole days between today and the deadline, counted by date rather than by
// the clock, so a deadline later today reads "today" and not "0 days".
export function deadlineState(value) {
  if (!value) return { set: false };
  const due = new Date(value);
  const days = Math.round((startOfDay(due) - startOfDay(new Date())) / DAY);
  return {
    set: true,
    due,
    days,
    passed: days < 0,
    text: formatDeadline(due),
    note: days < 0
      ? `${Math.abs(days)} ${Math.abs(days) === 1 ? 'day' : 'days'} ago`
      : days === 0
        ? 'today'
        : `${days} ${days === 1 ? 'day' : 'days'} left`,
  };
}

// The Friday of next week, which is what an admin almost always means by a
// submission deadline, so the date box opens on it rather than on nothing.
function defaultDeadline() {
  const d = new Date();
  // 8 days ahead at the earliest, so "next week" never lands on this week's.
  d.setDate(d.getDate() + 8);
  while (d.getDay() !== 5) d.setDate(d.getDate() + 1);
  return d.toISOString().slice(0, 10);
}

function toDateInput(value) {
  const d = new Date(value);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Shown at the top of every dashboard: both rounds of the year, with the one
// we are in now picked out, how far through it we are, and how long is left.
export function ReviewPeriodBanner({ appraisals, delay = 0 }) {
  const { activeOrg, orgRole } = useAuth();
  const toast = useToast();
  const isAdmin = orgRole === 'admin';

  // Held locally so saving a new date redraws straight away, rather than
  // waiting for the whole org to be fetched again.
  const [deadlineValue, setDeadlineValue] = useState(activeOrg?.appraisalDeadline || null);
  const [editingDeadline, setEditingDeadline] = useState(false);
  const [draftDate, setDraftDate] = useState('');
  const [savingDeadline, setSavingDeadline] = useState(false);
  const [chase, setChase] = useState(null);      // the list, once asked for
  const [loadingChase, setLoadingChase] = useState(false);
  const [sending, setSending] = useState(false);
  const [justSetDeadline, setJustSetDeadline] = useState(false);
  const [opening, setOpening] = useState(null);

  const deadline = deadlineState(deadlineValue);

  async function saveDeadline() {
    if (!activeOrg?.id) return;
    setSavingDeadline(true);
    try {
      const { data } = await api.patch(`/orgs/${activeOrg.id}/appraisal-deadline`, { deadline: draftDate || null });
      setDeadlineValue(data.appraisalDeadline);
      if (activeOrg) activeOrg.appraisalDeadline = data.appraisalDeadline;
      setEditingDeadline(false);
      toast.success(data.appraisalDeadline
        ? `Deadline set to ${formatDeadline(data.appraisalDeadline)}`
        : 'Deadline cleared');
      // A date nobody is told about changes nothing, so the people it is
      // waiting on are put straight in front of the admin, ready to chase.
      if (data.appraisalDeadline) {
        setJustSetDeadline(true);
        const people = await loadChase({ quiet: true });
        if (people.length === 0) setJustSetDeadline(false);
      }
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not save the deadline');
    } finally {
      setSavingDeadline(false);
    }
  }

  async function loadChase({ quiet = false } = {}) {
    if (!activeOrg?.id) return [];
    setLoadingChase(true);
    try {
      const { data } = await api.get(`/appraisals/org/${activeOrg.id}/unsubmitted`);
      const people = data.people || [];
      setChase(people);
      if (people.length === 0 && !quiet) toast.success('Everybody has submitted theirs');
      return people;
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not load the list');
      return [];
    } finally {
      setLoadingChase(false);
    }
  }

  async function openChase() {
    if (chase) { setChase(null); return; }
    await loadChase();
  }

  // The deadline shuts everybody's form at once; this is the way back in for
  // one person who missed it, without moving the date for the whole round.
  async function openForPerson(p) {
    setOpening(p.appraisalId);
    try {
      await api.post(`/appraisals/${p.appraisalId}/reopen`, {});
      setChase((list) => list.map((x) => (
        x.appraisalId === p.appraisalId ? { ...x, reopenedAt: new Date().toISOString() } : x
      )));
      toast.success(`${p.name} can submit again — they have been told`);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not open it');
    } finally {
      setOpening(null);
    }
  }

  async function sendReminders() {
    if (!activeOrg?.id || !chase?.length) return;
    setSending(true);
    try {
      const { data } = await api.post(`/appraisals/org/${activeOrg.id}/remind`, {});
      const n = data.sent.length;
      toast.success(`Reminder sent to ${n} ${n === 1 ? 'person' : 'people'}`);
      setJustSetDeadline(false);
      if (data.failed.length > 0) {
        toast.error(`Could not reach ${data.failed.map((f) => f.name).join(', ')}`);
      }
      setChase(chase.map((p) => (
        data.sent.some((x) => x.userId === p.userId) ? { ...p, remindedAt: data.remindedAt } : p
      )));
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not send the reminders');
    } finally {
      setSending(false);
    }
  }

  const now = new Date();
  const period = reviewPeriodFor(now);
  const span = Math.round((period.to - period.from) / DAY) + 1;
  const gone = Math.min(span, Math.max(0, Math.round((now - period.from) / DAY) + 1));
  const daysLeft = Math.max(0, Math.round((period.to - now) / DAY));
  const pct = Math.round((gone / span) * 100);
  const raised = Array.isArray(appraisals)
    ? appraisals.filter((a) => isInReviewPeriod(a, period)).length
    : null;

  const ends = period.to.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay }}
      className="bg-surface-900/60 border border-white/[0.06] rounded-2xl p-4 sm:p-5 mb-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
            Review period
          </span>
          <span className="text-sm font-bold text-white">{period.label}</span>
        </div>
        <div className="flex items-center gap-2">
          {deadline.set ? (
            <span
              className={`text-xs font-semibold px-2.5 py-1 rounded-full border ${
                deadline.passed
                  ? 'bg-red-500/10 text-red-300 border-red-500/30'
                  : deadline.days <= 3
                    ? 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                    : 'bg-white/[0.03] text-slate-300 border-white/[0.08]'
              }`}
            >
              {deadline.passed ? 'Deadline passed' : 'Submit by'} {deadline.text} · {deadline.note}
            </span>
          ) : (
            <span className="text-xs text-slate-500">No submission deadline set</span>
          )}
          {isAdmin && !editingDeadline && (
            <button
              onClick={() => { setDraftDate(deadlineValue ? toDateInput(deadlineValue) : defaultDeadline()); setEditingDeadline(true); }}
              className="text-xs font-semibold text-accent-400 hover:text-accent-300 flex items-center gap-1 cursor-pointer"
            >
              <CalendarClock className="w-3.5 h-3.5" />
              {deadline.set ? 'Change' : 'Set deadline'}
            </button>
          )}
        </div>
      </div>

      {isAdmin && editingDeadline && (
        <div className="flex flex-wrap items-center gap-2 mb-3 p-3 rounded-xl bg-white/[0.02] border border-white/[0.06]">
          <label className="text-xs text-slate-400">Everyone submits by</label>
          <input
            type="date"
            value={draftDate}
            onChange={(e) => setDraftDate(e.target.value)}
            className="px-2.5 py-1.5 bg-slate-800/60 border border-white/[0.08] rounded-lg text-sm text-slate-100 outline-none focus:border-accent-500/50 cursor-pointer"
          />
          <button
            onClick={saveDeadline}
            disabled={savingDeadline}
            className="px-3 py-1.5 rounded-lg bg-accent-500 text-white text-xs font-semibold hover:brightness-110 disabled:opacity-50 flex items-center gap-1 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            {savingDeadline ? 'Saving...' : 'Save'}
          </button>
          <button
            onClick={() => setEditingDeadline(false)}
            className="px-3 py-1.5 rounded-lg border border-white/[0.08] text-slate-400 text-xs font-semibold hover:text-slate-200 cursor-pointer"
          >
            Cancel
          </button>
          {deadlineValue && (
            <button
              onClick={() => { setDraftDate(''); }}
              className="text-xs text-slate-500 hover:text-red-300 ml-auto cursor-pointer"
            >
              Clear the date
            </button>
          )}
        </div>
      )}

      {/* Both rounds of the year, so it is clear there are two and which is live */}
      <div className="flex gap-2 mb-3">
        {REVIEW_HALVES.map((h) => {
          const isNow = h.key === period.key;
          return (
            <div
              key={h.key}
              className={`flex-1 rounded-xl border px-3 py-2 transition-all ${
                isNow
                  ? 'bg-accent-500/10 border-accent-500/40'
                  : 'bg-white/[0.02] border-white/[0.06]'
              }`}
            >
              <p className={`text-[11px] font-semibold uppercase tracking-wider ${isNow ? 'text-accent-300' : 'text-slate-500'}`}>
                {h.ordinal}
                {isNow && <span className="ml-1.5 normal-case tracking-normal font-medium">· now</span>}
              </p>
              <p className={`text-sm font-bold ${isNow ? 'text-white' : 'text-slate-500'}`}>
                {h.months} {period.year}
              </p>
            </div>
          );
        })}
      </div>

      <div className="h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
        <motion.div
          initial={{ width: 0 }}
          animate={{ width: `${pct}%` }}
          transition={{ delay: delay + 0.2, duration: 0.6 }}
          className="h-full rounded-full bg-accent-500"
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 mt-2">
        <p className="text-[11px] text-slate-500">
          {pct}% through this round · round ends {ends}
          {raised !== null && ` · ${raised} ${raised === 1 ? 'appraisal' : 'appraisals'} for it`}
        </p>

        {isAdmin && (
          <button
            onClick={openChase}
            disabled={loadingChase}
            className="text-xs font-semibold px-3 py-1.5 rounded-lg border border-white/[0.08] text-slate-300 hover:text-white hover:border-white/20 disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
          >
            <BellRing className="w-3.5 h-3.5" />
            {loadingChase ? 'Checking...' : chase ? 'Hide the list' : 'Who has not submitted?'}
          </button>
        )}
      </div>

      {/* The chase list: who is holding it up, and one button to nudge them */}
      <AnimatePresence>
        {isAdmin && chase && chase.length > 0 && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className="mt-3 pt-3 border-t border-white/[0.06]">
              {justSetDeadline && deadline.set && (
                <p className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-lg px-3 py-2 mb-2">
                  {chase.length === 1 ? 'One person has' : `${chase.length} people have`} not submitted and
                  {' '}{chase.length === 1 ? 'does' : 'do'} not know about {deadline.text} yet.
                </p>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <p className="text-xs text-slate-400">
                  <span className="font-semibold text-white">{chase.length}</span>
                  {chase.length === 1 ? ' person has' : ' people have'} not submitted
                </p>
                <button
                  onClick={sendReminders}
                  disabled={sending}
                  className="px-3 py-1.5 rounded-lg bg-accent-500 text-white text-xs font-semibold hover:brightness-110 disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
                >
                  <BellRing className="w-3.5 h-3.5" />
                  {sending
                    ? 'Sending...'
                    : justSetDeadline
                      ? `Tell all ${chase.length}`
                      : `Remind all ${chase.length}`}
                </button>
              </div>
              <div className="space-y-1">
                {chase.map((p) => {
                  const theirs = reviewPeriodFor(p.reviewPeriodFrom);
                  return (
                  <div key={p.appraisalId} className="flex items-center justify-between gap-3 text-xs py-1">
                    <span className="text-slate-300 truncate">
                      {p.name}
                      {theirs.id !== period.id && (
                        <span className="text-slate-600 ml-2">{theirs.months} {theirs.year}</span>
                      )}
                    </span>
                    <span className="flex items-center gap-3 shrink-0">
                      <span className="text-slate-600">
                        {p.remindedAt
                          ? `reminded ${new Date(p.remindedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`
                          : 'not reminded yet'}
                      </span>
                      {deadline.passed && (
                        p.reopenedAt ? (
                          <span className="text-emerald-400 font-semibold flex items-center gap-1">
                            <Unlock className="w-3 h-3" /> open
                          </span>
                        ) : (
                          <button
                            onClick={() => openForPerson(p)}
                            disabled={opening === p.appraisalId}
                            title={`Let ${p.name} submit after the deadline`}
                            className="text-accent-400 hover:text-accent-300 font-semibold flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                          >
                            <Unlock className="w-3 h-3" />
                            {opening === p.appraisalId ? 'opening...' : 'open it'}
                          </button>
                        )
                      )}
                    </span>
                  </div>
                  );
                })}
              </div>
              <p className="text-[11px] text-slate-600 mt-2">
                Each one gets the in-app alert and an email
                {deadline.set ? `, naming ${deadline.text} as the deadline.` : '. No deadline is set, so none is named.'}
                {deadline.passed && ' The deadline has passed, so their forms are closed — open one and that person alone can submit.'}
              </p>
            </div>
          </motion.div>
        )}
        {isAdmin && chase && chase.length === 0 && (
          <motion.p
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="text-xs text-emerald-400 mt-3 pt-3 border-t border-white/[0.06] flex items-center gap-1.5"
          >
            <Check className="w-3.5 h-3.5" /> Everybody has submitted theirs.
          </motion.p>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

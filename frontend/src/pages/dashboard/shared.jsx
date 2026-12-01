import { motion } from 'framer-motion';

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

// Shown at the top of every dashboard: both rounds of the year, with the one
// we are in now picked out, how far through it we are, and how long is left.
export function ReviewPeriodBanner({ appraisals, delay = 0 }) {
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
        <span className="text-xs text-slate-400">
          {daysLeft === 0 ? `Ends today, ${ends}` : `Ends ${ends} · ${daysLeft} ${daysLeft === 1 ? 'day' : 'days'} left`}
        </span>
      </div>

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
      <p className="text-[11px] text-slate-500 mt-2">
        {pct}% through this round
        {raised !== null && ` · ${raised} ${raised === 1 ? 'appraisal' : 'appraisals'} for it`}
      </p>
    </motion.div>
  );
}

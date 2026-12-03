import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import api from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import PageWrapper from '../../components/layout/PageWrapper';
import Button from '../../components/ui/Button';
import SendBackModal, { sectionsForStage } from '../../components/appraisal/SendBackModal';
import {
  FileText, DollarSign, Code2, Boxes, UsersRound, Building2,
  Eye, Info, Target, BarChart3, Trophy, CornerUpLeft, Lock,
} from 'lucide-react';

const STATUS_LABELS = {
  draft: 'Draft',
  submitted: 'Submitted',
  unit_reviewed: 'Unit Reviewed',
  admin_reviewed: 'HR Reviewed',
  completed: 'Completed',
};

// What the status actually means for the person being appraised. The badge
// alone ("Unit Reviewed") reads as a state, not as progress, and leaves them
// unsure whether anything is expected of them.
const EMPLOYEE_STAGE_NOTE = {
  draft: 'Not submitted yet. Fill in your sections and submit when you are ready.',
  submitted: 'Submitted. Waiting for your unit head to review it.',
  unit_reviewed: 'Your unit head has reviewed it. It is now with HR.',
  admin_reviewed: 'HR has reviewed it. It is now with the Managing Director for the final score.',
  completed: 'Completed. Your score and grade are under "My Result".',
};

const STATUS_COLORS = {
  draft: 'bg-slate-500/10 text-slate-400 border-slate-500/20',
  submitted: 'bg-amber-500/10 text-amber-400 border-amber-500/20',
  unit_reviewed: 'bg-blue-500/10 text-blue-400 border-blue-500/20',
  admin_reviewed: 'bg-accent-500/10 text-accent-400 border-accent-500/20',
  completed: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
};

// Same grade colours the dashboards use, so a grade reads the same everywhere
const GRADE_COLORS = { A: '#10b981', B: '#3b82f6', C: '#f59e0b', D: '#ef4444' };

const GRADE_MEANING = {
  A: 'Outstanding performance',
  B: 'Exceeds expectations',
  C: 'Meets expectations',
  D: 'Below expectations',
};

const ROLE_LABELS = {
  admin: 'Administrator',
  lead: 'Unit Head',
  md: 'Managing Director',
  chairman: 'Chairman',
  member: 'Employee',
};

export default function AppraisalDetailPage() {
  const { id } = useParams();
  const { user, orgRole, activeOrg } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [appraisal, setAppraisal] = useState(null);
  const [formStructure, setFormStructure] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [activeSection, setActiveSection] = useState(null); // set after load based on role
  const [showSendBack, setShowSendBack] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [workItemData, setWorkItemData] = useState(null);

  // Local form state
  const [selfAssessment, setSelfAssessment] = useState({});
  const [selfRatings, setSelfRatings] = useState({});
  const [selfRatingReasons, setSelfRatingReasons] = useState({});
  const [technicalAnswers, setTechnicalAnswers] = useState({});
  const [unitHeadScores, setUnitHeadScores] = useState({});
  const [unitHeadComment, setUnitHeadComment] = useState('');
  const [adminComment, setAdminComment] = useState('');
  const [mdComment, setMdComment] = useState('');
  const [mdScore, setMdScore] = useState(0);
  const [syncingTasks, setSyncingTasks] = useState(false);
  // Set once a save is refused, so the attributes still unscored are marked
  // in red. Twelve rows is too many to find the gap in by eye.
  const [showUnitHeadGaps, setShowUnitHeadGaps] = useState(false);

  useEffect(() => {
    async function load() {
      try {
        const appraisalRes = await api.get(`/appraisals/${id}`);
        const a = appraisalRes.data;
        setAppraisal(a);

        // Fetch form structure for this appraisal's department
        const structureRes = await api.get(
          `/appraisals/form-structure?department=${a.department || 'tech'}&orgId=${a.orgId}`
        );
        setFormStructure(structureRes.data);

        // Load existing data into form state
        setSelfAssessment(a.selfAssessment || {});
        setSelfRatings(a.selfRatings || {});
        setSelfRatingReasons(a.selfRatingReasons || {});
        setTechnicalAnswers(a.technicalAnswers || {});
        setUnitHeadScores(a.unitHeadScores || {});
        setUnitHeadComment(a.unitHeadComment || '');
        setAdminComment(a.adminComment || '');
        setMdComment(a.mdComment || '');
        setMdScore(a.mdScore || 0);
      } catch (err) {
        console.error('Failed to load appraisal:', err);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [id]);

  // Fetch ADO work items for this employee's review period
  useEffect(() => {
    async function loadWorkItems() {
      if (!appraisal) return;
      try {
        const { data } = await api.get(
          `/integrations/org/${appraisal.orgId}/member/${appraisal.employeeId}/work-items`,
          { params: { periodFrom: appraisal.reviewPeriodFrom, periodTo: appraisal.reviewPeriodTo } }
        );
        if (data) setWorkItemData(data);
      } catch {
        // Silently fail — work items are supplementary
      }
    }
    loadWorkItems();
  }, [appraisal]);

  // Pull Azure DevOps tasks for exactly this appraisal's review period, so the
  // counts line up with what is being reviewed rather than a rolling window.
  async function handleSyncReviewPeriod() {
    if (!appraisal) return;
    const periodFrom = appraisal.reviewPeriodFrom?.split('T')[0];
    const periodTo = appraisal.reviewPeriodTo?.split('T')[0];
    setSyncingTasks(true);
    try {
      const { data: result } = await api.post(`/integrations/org/${appraisal.orgId}/sync-members`, {
        periodFrom,
        periodTo,
      });
      const { data } = await api.get(
        `/integrations/org/${appraisal.orgId}/member/${appraisal.employeeId}/work-items`,
        { params: { periodFrom: appraisal.reviewPeriodFrom, periodTo: appraisal.reviewPeriodTo } }
      );
      setWorkItemData(data);
      toast.success(`Synced ${result.matched} of ${result.totalAdoUsers} Azure DevOps users for this period`);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not sync tasks for this period');
    } finally {
      setSyncingTasks(false);
    }
  }

  // ── Role-based access logic ──
  const isEmployee = appraisal?.employeeId === user?.id;
  const role = orgRole || 'member';
  const isUnitHead = role === 'lead';
  const isAdmin = role === 'admin';
  const isMd = role === 'md';
  const isChairman = role === 'chairman';
  const isExecutive = isMd || isChairman;
  const status = appraisal?.status;
  // Set by the API when the viewer is the person being appraised: management
  // does not disclose the unit head's review to them. Declared up here
  // because the section flags below read it.
  const unitHeadHidden = Boolean(appraisal?.unitHeadHidden);

  // What can each role SEE?
  const canSeeSection1 = true; // Everyone can see Section 1 (employee self-assessment)
  const canSeeDeptQuestions = true; // Everyone can see department questions
  // ...but not on their own appraisal: the scores are redacted for them, so
  // the tab would show twelve blank rows and read as a bug.
  const canSeeSection2 = (isUnitHead || isAdmin || isExecutive) && !unitHeadHidden;
  const canSeeSection3 = isAdmin || isExecutive;
  // Reviewers' working scores stay private while the appraisal is open, but
  // once it is final the employee is shown their own result rather than
  // having to download the PDF to learn their grade.
  const canSeeOwnResult = isEmployee && status === 'completed';

  // Declared before anything reads it. When this sat further down the file,
  // canSendBack reached it from inside the temporal dead zone and threw
  // "Cannot access before initialization" — which crashed the whole page for
  // every viewer of any appraisal at unit_reviewed, the one status where the
  // earlier operands do not short-circuit first.
  // Admins can read the HR section; only the named HR officer writes it
  const isHrOfficer = Boolean(activeOrg?.hrOfficerId) && activeOrg.hrOfficerId === user?.id;

  // Only whoever the appraisal currently sits with can return it a stage
  const canSendBack =
    (status === 'submitted' && (isUnitHead || isAdmin))
    || (status === 'unit_reviewed' && isHrOfficer)
    || (status === 'admin_reviewed' && isMd);

  // What can each role EDIT? (chairman edits nothing)
  // The deadline shuts the employee's half: the API refuses the save once it
  // has passed, so the page must not offer the form either. An admin can
  // open it again for one person, and the API says so here.
  const formOpen = appraisal?.employeeForm ? appraisal.employeeForm.open !== false : true;
  const formClosedReason = appraisal?.employeeForm?.closedReason || '';
  const canEditEmployee = isEmployee && status === 'draft' && formOpen;

  // The API decides this one and says so on the appraisal. Working it out
  // here from role and status alone was wrong in both directions: it offered
  // an editable form to any lead, on any department, including their own
  // appraisal, and withheld it from the MD — who is the only person entitled
  // to score a unit head.
  const unitHeadReview = appraisal?.unitHeadReview;
  const canEditUnitHead = Boolean(unitHeadReview?.canScore);
  const employeeIsLead = Boolean(unitHeadReview?.employeeIsLead);
  const canEditAdmin = isHrOfficer && (status === 'unit_reviewed' || status === 'admin_reviewed');
  // An admin stands in for the MD only where the org has no MD at all
  const canStandInForMd = isAdmin && activeOrg?.hasMd === false;
  const canEditMd = (isMd || canStandInForMd) && status === 'admin_reviewed';

  // Set default active section based on role
  useEffect(() => {
    if (!appraisal || activeSection) return;
    if (isHrOfficer || isMd) {
      // HR officer/MD default to the section they need to act on
      if (status === 'unit_reviewed') setActiveSection('section2');
      else if (status === 'admin_reviewed') setActiveSection('section3');
      else setActiveSection('section1');
    } else if (isUnitHead) {
      setActiveSection(status === 'submitted' || status === 'unit_reviewed' ? 'section2' : 'section1');
    } else if (isEmployee && status === 'completed') {
      setActiveSection('result');
    } else {
      setActiveSection('section1');
    }
  }, [appraisal, isHrOfficer, isMd, isUnitHead, status, activeSection]);

  const selfRatingTotal = Object.values(selfRatings).reduce((sum, v) => sum + (Number(v) || 0), 0);
  const unitHeadTotal = Object.values(unitHeadScores).reduce((sum, v) => sum + (Number(v) || 0), 0);
  // The API refuses the whole save unless all twelve are scored, so work out
  // the gaps here and say so on the page rather than at the point of failure.
  // A unit head's own appraisal is scored by the MD, so do not tell them to
  // wait for a unit head.
  const stageNote = status === 'submitted' && unitHeadReview?.reviewedBy === 'md'
    ? 'Submitted. Waiting for the Managing Director to review it.'
    : EMPLOYEE_STAGE_NOTE[status];
  const unitHeadAttrs = formStructure?.unitHeadAttributes || [];
  const unitHeadUnscored = unitHeadAttrs.filter((a) => !unitHeadScores[a.key]);

  const deptLabel = formStructure?.departmentLabel || 'Department';
  const hasDeptQuestions = formStructure?.departmentQuestions?.length > 0;

  // Who the appraisal lands with when it goes back a stage, and which of
  // their sections they can be asked to revisit.
  const sendBackTarget = status === 'submitted'
    ? { name: appraisal?.employee?.name || 'the employee', roleLabel: 'them' }
    : status === 'unit_reviewed'
      ? { name: appraisal?.reviewer?.name || 'the unit head', roleLabel: 'the unit head' }
      : { name: 'HR', roleLabel: 'HR' };

  const sendBackSections = sectionsForStage(status, {
    jobSectionLabel: hasDeptQuestions ? deptLabel : null,
    reasonsColumn: Boolean(formStructure?.selfRatingReasonsEnabled),
  });

  // Build visible tabs based on role
  const SECTIONS = [
    ...(canSeeSection1 ? [{ key: 'section1', label: 'Self Assessment', Icon: FileText }] : []),
    ...(canSeeDeptQuestions && hasDeptQuestions ? [{ key: 'department', label: deptLabel, Icon: appraisal?.department === 'sales' ? DollarSign : Code2 }] : []),
    ...((isUnitHead || isAdmin || isExecutive) ? [{ key: 'ado_tasks', label: 'Azure DevOps Tasks', Icon: Boxes }] : []),
    ...(canSeeSection2 ? [{ key: 'section2', label: 'Unit Head Review', Icon: UsersRound }] : []),
    ...(canSeeSection3 ? [{ key: 'section3', label: 'Management', Icon: Building2 }] : []),
    ...(canSeeOwnResult ? [{ key: 'result', label: 'My Result', Icon: Trophy }] : []),
  ];

  // The default-section effect above can pick a tab that is not on offer —
  // an HR officer or MD opening their OWN appraisal at unit_reviewed would be
  // sent to section2, which is hidden from them. Without this the content
  // area renders nothing at all.
  useEffect(() => {
    if (!appraisal || !activeSection) return;
    if (!SECTIONS.some((s) => s.key === activeSection)) {
      setActiveSection(SECTIONS[0]?.key || 'section1');
    }
  }, [appraisal, activeSection, SECTIONS.length]);

  async function handleSaveDraft() {
    setSaving(true);
    try {
      const { data } = await api.patch(`/appraisals/${id}/employee`, {
        selfAssessment,
        selfRatingReasons,
        selfRatings,
        technicalAnswers,
      });
      setAppraisal(data);
      toast.success('Draft saved!');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not save the draft. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  async function handleSubmit() {
    setSaving(true);
    try {
      await api.patch(`/appraisals/${id}/employee`, {
        selfAssessment,
        selfRatingReasons,
        selfRatings,
        technicalAnswers,
      });
      const { data } = await api.post(`/appraisals/${id}/submit`);
      setAppraisal(data);
      toast.success('Appraisal submitted for review!');
    } catch (err) {
      // A refused submit used to log to the console and otherwise do nothing,
      // so the button simply appeared not to work.
      const data = err.response?.data;
      if (data?.section === 'department') setActiveSection('department');
      else if (data?.section === 'self-assessment') setActiveSection('section1');
      toast.error(data?.error || 'Could not submit. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  // Hand the appraisal back a stage rather than delete and re-raise it
  async function handleSendBack(reason) {
    setSaving(true);
    try {
      const { data } = await api.post(`/appraisals/${id}/return`, { reason: reason.trim() });
      setShowSendBack(false);
      setAppraisal(data);
      toast.success(`Sent back to ${data.employee?.name || 'them'}`);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not send it back');
    } finally {
      setSaving(false);
    }
  }

  async function handleUnitHeadSave() {
    // Stop before the round trip so the unscored rows are marked immediately
    // instead of the button appearing to do nothing.
    if (unitHeadUnscored.length > 0) {
      setShowUnitHeadGaps(true);
      setActiveSection('section2');
      toast.error(
        `Score every attribute first — ${unitHeadUnscored.length} still unscored: ${unitHeadUnscored
          .map((a) => a.label)
          .join(', ')}`
      );
      return;
    }
    setSaving(true);
    try {
      const { data } = await api.patch(`/appraisals/${id}/unit-head`, {
        unitHeadScores,
        unitHeadComment,
      });
      setAppraisal(data);
      setShowUnitHeadGaps(false);
      toast.success(data.revised ? 'Unit Head review updated!' : 'Unit Head review saved!');
    } catch (err) {
      // This used to be console.error only, so a refused save looked like a
      // dead button. One unit head could not file a review for two days.
      const data = err.response?.data;
      if (Array.isArray(data?.missing) && data.missing.length > 0) setShowUnitHeadGaps(true);
      toast.error(data?.error || 'Could not save the review. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  async function handleAdminSave() {
    setSaving(true);
    try {
      const { data } = await api.patch(`/appraisals/${id}/admin`, { adminComment });
      setAppraisal(data);
      toast.success('Admin comment saved!');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not save the comment. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  async function handleMdSave() {
    setSaving(true);
    try {
      const { data } = await api.patch(`/appraisals/${id}/md`, { mdComment, mdScore: Number(mdScore) });
      setAppraisal(data);
      toast.success('MD comment saved. Appraisal completed!');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not save. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  async function handleExportPDF() {
    setExporting(true);
    try {
      const response = await api.get(`/exports/appraisals/${id}/pdf`, { responseType: 'blob' });
      const url = window.URL.createObjectURL(new Blob([response.data], { type: 'application/pdf' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `appraisal-${appraisal.employee?.name || 'report'}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      toast.error('Could not generate the PDF. Please try again.');
    } finally {
      setExporting(false);
    }
  }

  if (loading) {
    return (
      <PageWrapper>
        <div className="flex items-center justify-center py-32">
          <div className="w-8 h-8 border-2 border-accent-500 border-t-transparent rounded-full animate-spin" />
        </div>
      </PageWrapper>
    );
  }

  if (!appraisal || !formStructure) {
    return (
      <PageWrapper>
        <div className="text-center py-20 text-slate-400">Appraisal not found.</div>
      </PageWrapper>
    );
  }

  return (
    <PageWrapper>
      <div className="max-w-5xl">
        {/* Header */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-6">
          <div>
            <button onClick={() => navigate('/appraisals')} className="text-xs text-accent-400 hover:text-accent-300 mb-2 flex items-center gap-1 cursor-pointer">
              &larr; Back to Appraisals
            </button>
            <h2 className="text-2xl font-bold text-white">
              Performance Appraisal
            </h2>
            <div className="flex items-center gap-3 mt-1 flex-wrap">
              <span className="text-sm text-slate-400">{appraisal.employee?.name}</span>
              <span className="text-slate-600">&middot;</span>
              <span className="text-xs text-slate-500">
                {new Date(appraisal.reviewPeriodFrom).toLocaleDateString()} &mdash; {new Date(appraisal.reviewPeriodTo).toLocaleDateString()}
              </span>
              <span className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border ${STATUS_COLORS[appraisal.status]}`}>
                {STATUS_LABELS[appraisal.status]}
              </span>
              <span className="text-[10px] font-medium text-slate-500 bg-white/[0.04] px-2 py-0.5 rounded-full">
                Viewing as: {ROLE_LABELS[role] || role}
              </span>
            </div>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={handleExportPDF} disabled={exporting}>
              {exporting ? 'Exporting...' : 'Download PDF'}
            </Button>
            {/* Sits here rather than only inside a review tab: whoever the
                appraisal is with can send it back, and that is not always
                someone who can edit the tab it used to be buried in. */}
            {canSendBack && (
              <Button variant="secondary" onClick={() => setShowSendBack(true)} disabled={saving}>
                <CornerUpLeft className="w-4 h-4 mr-1.5" />
                Send back
              </Button>
            )}
            {canEditEmployee && (
              <>
                <Button variant="secondary" onClick={handleSaveDraft} disabled={saving}>
                  {saving ? 'Saving...' : 'Save Draft'}
                </Button>
                <Button onClick={handleSubmit} disabled={saving}>Submit</Button>
              </>
            )}
          </div>
        </div>

        <AnimatePresence>
          {showSendBack && (
            <SendBackModal
              recipientName={sendBackTarget.name}
              recipientRoleLabel={sendBackTarget.roleLabel}
              sections={sendBackSections}
              saving={saving}
              onCancel={() => setShowSendBack(false)}
              onConfirm={handleSendBack}
            />
          )}
        </AnimatePresence>

        {/* Role info banner for staff */}
        {role === 'member' && !isEmployee && (
          <div className="mb-4 px-4 py-3 bg-amber-500/10 border border-amber-500/20 rounded-lg text-sm text-amber-400">
            You can only view appraisals assigned to you.
          </div>
        )}

        {/* Section tabs */}
        <div className="flex gap-1 p-1 bg-surface-900/60 border border-white/[0.06] rounded-xl mb-6 overflow-x-auto">
          {SECTIONS.map((s) => (
            <button
              key={s.key}
              onClick={() => setActiveSection(s.key)}
              className={`px-4 py-2 rounded-lg text-xs font-medium transition-all flex items-center gap-2 whitespace-nowrap cursor-pointer
                ${activeSection === s.key
                  ? 'bg-accent-500/15 text-accent-400 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]'}`}
            >
              <s.Icon className="w-4 h-4" />
              {s.label}
            </button>
          ))}
        </div>

        {/* ── Where it is now, for the person being appraised ── */}
        {isEmployee && stageNote && formOpen && !(appraisal.returnReason && status !== 'completed') && (
          <div className="mb-5 flex items-start gap-3 px-4 py-3 bg-surface-900/60 border border-white/[0.06] rounded-xl">
            <Info className="w-4 h-4 text-accent-400 mt-0.5 shrink-0" />
            <p className="text-sm text-slate-300">{stageNote}</p>
          </div>
        )}

        {/* ── Shut by the deadline ── */}
        {isEmployee && status === 'draft' && !formOpen && (
          <div className="mb-5 flex items-start gap-3 px-4 py-3 bg-red-500/5 border border-red-500/20 rounded-xl">
            <Lock className="w-4 h-4 text-red-300 mt-0.5 shrink-0" />
            <div>
              <p className="text-sm text-red-300 font-semibold">This is closed</p>
              <p className="text-xs text-red-200/80 mt-0.5">{formClosedReason}</p>
            </div>
          </div>
        )}

        {/* ── Opened again just for them ── */}
        {isEmployee && status === 'draft' && formOpen && appraisal?.employeeForm?.reopened && (
          <div className="mb-5 flex items-start gap-3 px-4 py-3 bg-emerald-500/5 border border-emerald-500/20 rounded-xl">
            <Info className="w-4 h-4 text-emerald-300 mt-0.5 shrink-0" />
            <div>
              <p className="text-sm text-emerald-300 font-semibold">Opened for you after the deadline</p>
              <p className="text-xs text-emerald-200/80 mt-0.5">
                An admin opened this so you can still submit it. Please do not leave it any longer.
              </p>
            </div>
          </div>
        )}

        {/* ── SECTION 1: Self Assessment ── */}
        {/* ── Why it came back, for whoever has to act on it again ── */}
        {appraisal.returnReason && status !== 'completed' && (
          <div className="mb-5 flex items-start gap-3 px-4 py-3 bg-amber-500/5 border border-amber-500/20 rounded-xl">
            <Info className="w-4 h-4 text-amber-300 mt-0.5 shrink-0" />
            <div>
              <p className="text-sm text-amber-300 font-semibold">This appraisal was sent back</p>
              <p className="text-xs text-amber-200/80 mt-0.5">{appraisal.returnReason}</p>
            </div>
          </div>
        )}

        {/* ── The employee's own result, once it is final ── */}
        {activeSection === 'result' && canSeeOwnResult && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-6">
            <div className="bg-surface-900/60 border border-white/[0.06] rounded-2xl p-6">
              <div className="flex items-center gap-5 flex-wrap">
                <div
                  className="w-20 h-20 rounded-2xl flex items-center justify-center text-4xl font-bold shrink-0"
                  style={{
                    color: GRADE_COLORS[appraisal.grade] || '#fff',
                    backgroundColor: `${GRADE_COLORS[appraisal.grade] || '#64748b'}1a`,
                    border: `2px solid ${GRADE_COLORS[appraisal.grade] || '#64748b'}33`,
                  }}
                >
                  {appraisal.grade || '--'}
                </div>
                <div>
                  <div className="text-3xl font-bold text-white tabular-nums">
                    {appraisal.finalScore?.toFixed(1) ?? '--'}
                    <span className="text-base text-slate-500 font-normal"> / 100</span>
                  </div>
                  <p className="text-sm text-slate-400 mt-1">
                    {GRADE_MEANING[appraisal.grade] || 'Final result'} · {new Date(appraisal.reviewPeriodFrom).toLocaleDateString()} to {new Date(appraisal.reviewPeriodTo).toLocaleDateString()}
                  </p>
                </div>
              </div>
            </div>

            <div className="bg-surface-900/60 border border-white/[0.06] rounded-2xl p-6">
              <h3 className="text-sm font-bold text-white mb-1">How this was calculated</h3>
              <p className="text-xs text-slate-500 mb-4">Self rating 30% · Unit head 50% · MD 20%</p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="p-4 bg-slate-800/30 rounded-xl border border-white/[0.04] text-center">
                  <div className="text-[10px] text-accent-400 uppercase tracking-wider font-bold mb-1">Your rating (30%)</div>
                  <div className="text-2xl font-bold text-white tabular-nums">{selfRatingTotal}</div>
                  <div className="text-[10px] text-slate-500">/ {formStructure.scoring?.selfRatingMax ?? 140}</div>
                </div>
                <div className="p-4 bg-slate-800/30 rounded-xl border border-white/[0.04] text-center">
                  <div className="text-[10px] text-emerald-400 uppercase tracking-wider font-bold mb-1">Unit head (50%)</div>
                  {unitHeadHidden ? (
                    <>
                      <div className="text-sm font-semibold text-slate-400 mt-2">Not disclosed</div>
                      <div className="text-[10px] text-slate-600">Counted in your final score</div>
                    </>
                  ) : (
                    <>
                      <div className="text-2xl font-bold text-white tabular-nums">{unitHeadTotal}</div>
                      <div className="text-[10px] text-slate-500">/ {formStructure.scoring?.unitHeadMax ?? 96}</div>
                    </>
                  )}
                </div>
                <div className="p-4 bg-slate-800/30 rounded-xl border border-white/[0.04] text-center">
                  <div className="text-[10px] text-amber-400 uppercase tracking-wider font-bold mb-1">MD (20%)</div>
                  <div className="text-2xl font-bold text-white tabular-nums">{appraisal.mdScore || 0}</div>
                  <div className="text-[10px] text-slate-500">/ 100</div>
                </div>
              </div>
            </div>

            <div className="bg-surface-900/60 border border-white/[0.06] rounded-2xl p-6 space-y-5">
              <h3 className="text-sm font-bold text-white">Feedback on your appraisal</h3>
              {[
                // The unit head's comment is withheld from the employee, so it
                // is left out rather than shown as "No comment recorded" —
                // which would read as the unit head having skipped it.
                ...(unitHeadHidden ? [] : [{ label: 'Your unit head', value: appraisal.unitHeadComment }]),
                { label: 'HR', value: appraisal.adminComment },
                { label: 'Managing Director', value: appraisal.mdComment },
              ].map((c) => (
                <div key={c.label}>
                  <div className="text-xs font-semibold text-slate-300 mb-1.5">{c.label}</div>
                  <p className={`px-4 py-2.5 rounded-lg text-sm whitespace-pre-wrap ${c.value
                    ? 'bg-slate-800/50 border border-white/[0.06] text-slate-200'
                    : 'bg-slate-800/30 border border-dashed border-white/[0.08] text-slate-500 italic'}`}
                  >
                    {c.value || 'No comment recorded'}
                  </p>
                </div>
              ))}
            </div>

            <p className="text-[11px] text-slate-600">
              {unitHeadHidden
                ? 'Your unit head’s own scoring and comments are not disclosed. Speak to HR if anything here does not look right.'
                : 'Speak to your unit head if anything here does not look right. Download PDF gives you the full record.'}
            </p>
          </motion.div>
        )}

        {activeSection === 'section1' && canSeeSection1 && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-6">
            {/* Read-only banner for non-employees */}
            {!isEmployee && (
              <div className="px-4 py-2 bg-slate-800/50 border border-white/[0.06] rounded-lg text-xs text-slate-500 flex items-center gap-2">
                <Eye className="w-3.5 h-3.5" /> You are viewing the employee&apos;s self-assessment (read-only)
              </div>
            )}

            {/* A1 Self-assessment questions */}
            <div className="bg-surface-900/60 border border-white/[0.06] rounded-xl p-6">
              <h3 className="text-sm font-bold text-white mb-1 flex items-center gap-2">
                <span className="text-accent-400">A1</span> Discussion Points
              </h3>
              <p className="text-xs text-slate-500 mb-4">Answer these questions about your role and performance</p>

              <div className="space-y-4">
                {formStructure.selfAssessmentQuestions.map((q) => (
                  <div key={q.key}>
                    <label className="text-xs font-medium text-slate-300 block mb-1.5">{q.label}</label>
                    {/* A reviewer reads these. An empty disabled box looks broken,
                        so say plainly that the question went unanswered. */}
                    {!canEditEmployee && !selfAssessment[q.key] ? (
                      <p className="px-4 py-2.5 bg-slate-800/30 border border-dashed border-white/[0.08] rounded-lg text-sm text-slate-500 italic">
                        Not answered
                      </p>
                    ) : (
                      <textarea
                        rows={3}
                        className="w-full px-4 py-2.5 bg-slate-800/50 border border-white/[0.06] rounded-lg text-sm text-slate-100 placeholder-slate-600 outline-none focus:border-accent-500/50 focus:ring-2 focus:ring-accent-500/20 transition-all resize-y disabled:opacity-60 disabled:cursor-not-allowed"
                        value={selfAssessment[q.key] || ''}
                        onChange={(e) => setSelfAssessment((prev) => ({ ...prev, [q.key]: e.target.value }))}
                        disabled={!canEditEmployee}
                        placeholder={canEditEmployee ? 'Your answer...' : ''}
                      />
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Self-rating attributes */}
            <div className="bg-surface-900/60 border border-white/[0.06] rounded-xl p-6">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <span className="text-accent-400">A2</span> Self-Rating
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">Rate yourself on the following attributes (max 10 each)</p>
                </div>
                <div className="text-right">
                  <div className="text-lg font-bold text-white tabular-nums">{selfRatingTotal}</div>
                  <div className="text-[10px] text-slate-500 uppercase tracking-wider">/ {formStructure.selfRatingAttributes.length * 10}</div>
                </div>
              </div>

              <div className="space-y-2">
                {formStructure.selfRatingAttributes.map((attr) => (
                  <div key={attr.key} className="p-3 bg-slate-800/30 border border-white/[0.04] rounded-lg">
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-slate-300 flex-1 pr-4">{attr.label}</span>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min="0"
                          max={attr.maxScore}
                          className="w-16 px-2 py-1 bg-slate-800/80 border border-white/[0.08] rounded-lg text-sm text-center text-white outline-none focus:border-accent-500/50 transition-all disabled:opacity-60 disabled:cursor-not-allowed"
                          value={selfRatings[attr.key] ?? ''}
                          onChange={(e) => {
                            const val = Math.min(Number(e.target.value), attr.maxScore);
                            setSelfRatings((prev) => ({ ...prev, [attr.key]: val }));
                          }}
                          disabled={!canEditEmployee}
                        />
                        <span className="text-[10px] text-slate-600 w-6">/{attr.maxScore}</span>
                      </div>
                    </div>
                    {/* The CR form carries a Give Reason column; the (T) form does not */}
                    {formStructure.selfRatingReasonsEnabled && (canEditEmployee || selfRatingReasons[attr.key]) && (
                      <input
                        type="text"
                        placeholder={canEditEmployee ? 'Give reason' : ''}
                        className="mt-2 w-full px-3 py-1.5 bg-slate-800/60 border border-white/[0.06] rounded-lg text-xs text-slate-200 placeholder-slate-600 outline-none focus:border-accent-500/40 transition-all disabled:opacity-60 disabled:cursor-not-allowed"
                        value={selfRatingReasons[attr.key] || ''}
                        onChange={(e) => setSelfRatingReasons((prev) => ({ ...prev, [attr.key]: e.target.value }))}
                        disabled={!canEditEmployee}
                      />
                    )}
                  </div>
                ))}
              </div>
            </div>
          </motion.div>
        )}

        {/* ── DEPARTMENT-SPECIFIC SECTION ── */}
        {activeSection === 'department' && canSeeDeptQuestions && hasDeptQuestions && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            {/* Read-only banner for non-employees */}
            {!isEmployee && (
              <div className="mb-4 px-4 py-2 bg-slate-800/50 border border-white/[0.06] rounded-lg text-xs text-slate-500 flex items-center gap-2">
                <Eye className="w-3.5 h-3.5" /> You are viewing the employee&apos;s department responses (read-only)
              </div>
            )}

            <div className="bg-surface-900/60 border border-white/[0.06] rounded-xl p-6">
              <h3 className="text-sm font-bold text-white mb-1 flex items-center gap-2">
                {appraisal?.department === 'sales'
                  ? <DollarSign className="w-4 h-4 text-accent-400" />
                  : <Code2 className="w-4 h-4 text-accent-400" />}
                {deptLabel}
              </h3>
              <p className="text-xs text-slate-500 mb-4">
                {appraisal?.department === 'sales'
                  ? 'Answer questions about your sales performance, marketing, and client engagement'
                  : 'Answer questions about your technical work and contributions'}
              </p>

              <div className="space-y-4">
                {formStructure.departmentQuestions.map((q) => (
                  <div key={q.key}>
                    <label className="text-xs font-medium text-slate-300 block mb-1.5">{q.label}</label>
                    <textarea
                      rows={3}
                      className="w-full px-4 py-2.5 bg-slate-800/50 border border-white/[0.06] rounded-lg text-sm text-slate-100 placeholder-slate-600 outline-none focus:border-accent-500/50 focus:ring-2 focus:ring-accent-500/20 transition-all resize-y disabled:opacity-60 disabled:cursor-not-allowed"
                      value={technicalAnswers[q.key] || ''}
                      onChange={(e) => setTechnicalAnswers((prev) => ({ ...prev, [q.key]: e.target.value }))}
                      disabled={!canEditEmployee}
                      placeholder={canEditEmployee ? 'Your answer...' : ''}
                    />
                  </div>
                ))}
              </div>
            </div>
          </motion.div>
        )}

        {/* ── ADO TASKS TAB ── */}
        {activeSection === 'ado_tasks' && !workItemData && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-center py-16">
            <p className="text-sm text-slate-400">
              No Azure DevOps tasks synced for this review period yet.
            </p>
            <p className="text-[11px] text-slate-600 mt-1">
              {new Date(appraisal.reviewPeriodFrom).toLocaleDateString()} – {new Date(appraisal.reviewPeriodTo).toLocaleDateString()}
            </p>
            {(isUnitHead || isAdmin) && (
              <div className="mt-4">
                <Button onClick={handleSyncReviewPeriod} disabled={syncingTasks}>
                  {syncingTasks ? 'Syncing...' : 'Sync tasks for this period'}
                </Button>
              </div>
            )}
          </motion.div>
        )}

        {activeSection === 'ado_tasks' && workItemData && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-6">
            {/* Summary cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div className="p-4 bg-surface-900/60 border border-white/[0.06] rounded-xl text-center">
                <div className="text-2xl font-bold text-white tabular-nums">{workItemData.totalItems}</div>
                <div className="text-[10px] text-slate-500 uppercase tracking-wider mt-1">Total Items</div>
              </div>
              <div className="p-4 bg-emerald-500/10 border border-emerald-500/20 rounded-xl text-center">
                <div className="text-2xl font-bold text-emerald-400 tabular-nums">{workItemData.completedItems}</div>
                <div className="text-[10px] text-slate-500 uppercase tracking-wider mt-1">Completed</div>
              </div>
              <div className="p-4 bg-blue-500/10 border border-blue-500/20 rounded-xl text-center">
                <div className="text-2xl font-bold text-blue-400 tabular-nums">{workItemData.activeItems}</div>
                <div className="text-[10px] text-slate-500 uppercase tracking-wider mt-1">Active</div>
              </div>
              <div className="p-4 bg-accent-500/10 border border-accent-500/20 rounded-xl text-center">
                <div className="text-2xl font-bold text-accent-400 tabular-nums">{workItemData.totalStoryPoints ?? '--'}</div>
                <div className="text-[10px] text-slate-500 uppercase tracking-wider mt-1">Story Points</div>
              </div>
            </div>

            {/* Work items table */}
            <div className="bg-surface-900/60 border border-white/[0.06] rounded-xl overflow-hidden">
              <div className="px-5 py-3 border-b border-white/[0.06] flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-white">Work Items from Azure DevOps</h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    ADO email: {workItemData.externalEmail} &middot; Synced: {new Date(workItemData.syncedAt).toLocaleString()}
                  </p>
                  <p className="text-[11px] text-slate-600 mt-0.5">
                    Review period: {new Date(appraisal.reviewPeriodFrom).toLocaleDateString()} – {new Date(appraisal.reviewPeriodTo).toLocaleDateString()}
                  </p>
                </div>
                {(isUnitHead || isAdmin) && (
                  <Button variant="outline" onClick={handleSyncReviewPeriod} disabled={syncingTasks}>
                    {syncingTasks ? 'Syncing...' : 'Re-sync period'}
                  </Button>
                )}
              </div>

              {(workItemData.items || []).length === 0 ? (
                <div className="px-5 py-8 text-center text-sm text-slate-500">No work items found for this period.</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full">
                    <thead>
                      <tr className="border-b border-white/[0.06]">
                        <th className="text-left px-4 py-2.5 text-[10px] uppercase tracking-wider font-semibold text-slate-500 bg-surface-900/80">ID</th>
                        <th className="text-left px-4 py-2.5 text-[10px] uppercase tracking-wider font-semibold text-slate-500 bg-surface-900/80">Title</th>
                        <th className="text-left px-4 py-2.5 text-[10px] uppercase tracking-wider font-semibold text-slate-500 bg-surface-900/80">Project</th>
                        <th className="text-left px-4 py-2.5 text-[10px] uppercase tracking-wider font-semibold text-slate-500 bg-surface-900/80">Type</th>
                        <th className="text-left px-4 py-2.5 text-[10px] uppercase tracking-wider font-semibold text-slate-500 bg-surface-900/80">State</th>
                        <th className="text-left px-4 py-2.5 text-[10px] uppercase tracking-wider font-semibold text-slate-500 bg-surface-900/80">Points</th>
                      </tr>
                    </thead>
                    <tbody>
                      {workItemData.items.map((item, i) => {
                        const state = (item.state || '').toLowerCase();
                        const stateStyle = (state === 'done' || state === 'closed' || state === 'resolved')
                          ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                          : (state === 'active' || state === 'in progress')
                            ? 'bg-blue-500/10 text-blue-400 border-blue-500/20'
                            : 'bg-slate-500/10 text-slate-400 border-slate-500/20';
                        return (
                          <tr key={item.id} className={i < workItemData.items.length - 1 ? 'border-b border-white/[0.04]' : ''}>
                            <td className="px-4 py-2.5 text-xs text-slate-500 tabular-nums">#{item.id}</td>
                            <td className="px-4 py-2.5 text-sm text-slate-200 max-w-xs truncate">{item.title}</td>
                            <td className="px-4 py-2.5 text-xs text-slate-400">{item.project || '--'}</td>
                            <td className="px-4 py-2.5 text-xs text-slate-400">{item.type}</td>
                            <td className="px-4 py-2.5">
                              <span className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border ${stateStyle}`}>
                                {item.state}
                              </span>
                            </td>
                            <td className="px-4 py-2.5 text-xs text-slate-400 tabular-nums">{item.storyPoints ?? '--'}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </motion.div>
        )}

        {/* ── SECTION 2: Unit Head Review ── */}
        {activeSection === 'section2' && canSeeSection2 && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-6">
            {/* Saved, but still theirs to change until someone downstream acts */}
            {canEditUnitHead && status === 'unit_reviewed' && (
              <div className="px-4 py-2.5 bg-emerald-500/[0.07] border border-emerald-500/20 rounded-lg text-xs text-emerald-300 flex items-start gap-2">
                <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                Saved and passed to HR. You can still change these scores until HR or the MD acts on this appraisal.
              </div>
            )}

            {/* Friendlier than the rule's own wording for the common case */}
            {isUnitHead && status === 'draft' && (
              <div className="px-4 py-2 bg-slate-800/50 border border-white/[0.06] rounded-lg text-xs text-slate-500 flex items-center gap-2">
                <Info className="w-3.5 h-3.5" />
                Waiting for employee to submit their self-assessment
              </div>
            )}

            {/* Says why the form is read-only rather than letting someone
                fill twelve scores and discover at Save that it is not theirs.
                Covers the locked stages too, not just submitted. */}
            {!canEditUnitHead && status !== 'draft' && unitHeadReview?.blockedReason && (
              <div className="mb-4 px-4 py-3 bg-amber-500/10 border border-amber-500/20 rounded-lg text-sm text-amber-400 flex items-center gap-2">
                <Info className="w-3.5 h-3.5 shrink-0" />
                {unitHeadReview.blockedReason}
              </div>
            )}

            <div className="bg-surface-900/60 border border-white/[0.06] rounded-xl p-6">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <UsersRound className="w-4 h-4 text-accent-400" />
                    {employeeIsLead ? 'Unit Head Scoring — by the MD' : 'Unit Head Scoring'}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">Score: 8=Excellent, 6=Good, 4=Improve, 2=Poor</p>
                  {employeeIsLead && (
                    <p className="text-xs text-amber-400/80 mt-1">
                      {appraisal.employee?.name} is a unit head, so this stage is the MD&apos;s, not another unit head&apos;s.
                    </p>
                  )}
                </div>
                <div className="text-right">
                  <div className="text-lg font-bold text-white tabular-nums">{unitHeadTotal}</div>
                  <div className="text-[10px] text-slate-500 uppercase tracking-wider">/ {formStructure.unitHeadAttributes.length * 8}</div>
                  {canEditUnitHead && (
                    <div
                      className={`text-[10px] mt-1 font-semibold ${
                        unitHeadUnscored.length > 0 ? 'text-amber-400' : 'text-emerald-400'
                      }`}
                    >
                      {unitHeadAttrs.length - unitHeadUnscored.length} of {unitHeadAttrs.length} scored
                    </div>
                  )}
                </div>
              </div>

              {/* Score legend */}
              <div className="flex gap-3 mb-4 flex-wrap">
                {[{ s: 8, l: 'Excellent' }, { s: 6, l: 'Good' }, { s: 4, l: 'Improve' }, { s: 2, l: 'Poor' }].map((item) => (
                  <span key={item.s} className="text-[10px] text-slate-500 bg-white/[0.04] px-2 py-0.5 rounded-full">
                    {item.s} = {item.l}
                  </span>
                ))}
              </div>

              <div className="space-y-2">
                {formStructure.unitHeadAttributes.map((attr, i) => {
                  const isGap = showUnitHeadGaps && canEditUnitHead && !unitHeadScores[attr.key];
                  return (
                  <div
                    key={attr.key}
                    className={`flex items-center justify-between p-3 rounded-lg border ${
                      isGap
                        ? 'bg-red-500/[0.07] border-red-500/40'
                        : 'bg-slate-800/30 border-white/[0.04]'
                    }`}
                  >
                    <span className={`text-xs flex-1 pr-4 ${isGap ? 'text-red-300' : 'text-slate-300'}`}>
                      <span className="text-slate-500 mr-2">{i + 1}.</span>
                      {attr.label}
                      {isGap && <span className="ml-2 text-[10px] text-red-400 font-semibold">not scored</span>}
                    </span>
                    <div className="flex gap-1">
                      {[8, 6, 4, 2].map((score) => (
                        <button
                          key={score}
                          onClick={() => canEditUnitHead && setUnitHeadScores((prev) => ({ ...prev, [attr.key]: score }))}
                          disabled={!canEditUnitHead}
                          className={`w-8 h-8 rounded-lg text-xs font-bold transition-all
                            ${canEditUnitHead ? 'cursor-pointer' : 'cursor-not-allowed opacity-70'}
                            ${unitHeadScores[attr.key] === score
                              ? score >= 6
                                ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                                : score >= 4
                                  ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                                  : 'bg-red-500/20 text-red-400 border border-red-500/30'
                              : 'bg-white/[0.04] text-slate-500 border border-transparent hover:bg-white/[0.08]'}`}
                        >
                          {score}
                        </button>
                      ))}
                    </div>
                  </div>
                  );
                })}
              </div>
            </div>

            {/* Unit Head Comment */}
            <div className="bg-surface-900/60 border border-white/[0.06] rounded-xl p-6">
              <h3 className="text-sm font-bold text-white mb-3">Comment by Unit Head</h3>
              <textarea
                rows={4}
                className="w-full px-4 py-2.5 bg-slate-800/50 border border-white/[0.06] rounded-lg text-sm text-slate-100 placeholder-slate-600 outline-none focus:border-accent-500/50 focus:ring-2 focus:ring-accent-500/20 transition-all resize-y disabled:opacity-60 disabled:cursor-not-allowed"
                value={unitHeadComment}
                onChange={(e) => setUnitHeadComment(e.target.value)}
                disabled={!canEditUnitHead}
                placeholder={canEditUnitHead ? 'Your comments on this employee\'s performance...' : ''}
              />
              {canEditUnitHead && (
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button onClick={handleUnitHeadSave} disabled={saving}>
                    {saving ? 'Saving...' : status === 'unit_reviewed' ? 'Update Unit Head Review' : 'Save Unit Head Review'}
                  </Button>
                  {canSendBack && (
                    <Button variant="secondary" onClick={() => setShowSendBack(true)} disabled={saving}>
                      Send back to employee
                    </Button>
                  )}
                </div>
              )}
            </div>

            {/* HR comment — written by the named HR officer alone */}
            {isAdmin && (
              <div className="bg-surface-900/60 border border-white/[0.06] rounded-xl p-6">
                <h3 className="text-sm font-bold text-white mb-1 flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-accent-400" />
                  HR / Admin Comment
                </h3>
                <p className="text-[11px] text-slate-500 mb-3">
                  {isHrOfficer
                    ? 'You are this organisation’s HR officer, so this section is yours to complete after the unit head review.'
                    : `Only ${activeOrg?.hrOfficerName || 'the named HR officer'} can write this section. You can read it here.`}
                  {' '}The MD adds their own comments and score separately in the Management section.
                </p>
                <textarea
                  rows={4}
                  className="w-full px-4 py-2.5 bg-slate-800/50 border border-white/[0.06] rounded-lg text-sm text-slate-100 placeholder-slate-600 outline-none focus:border-accent-500/50 focus:ring-2 focus:ring-accent-500/20 transition-all resize-y disabled:opacity-60 disabled:cursor-not-allowed"
                  value={adminComment}
                  onChange={(e) => setAdminComment(e.target.value)}
                  disabled={!canEditAdmin}
                  placeholder={canEditAdmin ? 'Your comments on this appraisal...' : ''}
                />
                {canEditAdmin && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button onClick={handleAdminSave} disabled={saving}>
                      {saving ? 'Saving...' : 'Save HR Comment'}
                    </Button>
                    {canSendBack && (
                      <Button variant="secondary" onClick={() => setShowSendBack(true)} disabled={saving}>
                        Send back to unit head
                      </Button>
                    )}
                  </div>
                )}
              </div>
            )}
          </motion.div>
        )}

        {/* ── SECTION 3: Management / MD Comments (Admin only) ── */}
        {activeSection === 'section3' && canSeeSection3 && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-6">
            {/* MD Comment */}
            <div className="bg-surface-900/60 border border-white/[0.06] rounded-xl p-6">
              <h3 className="text-sm font-bold text-white mb-1 flex items-center gap-2">
                <Building2 className="w-4 h-4 text-accent-400" />
                Managing Director&apos;s Overall Comments
              </h3>
              <p className="text-xs text-slate-500 mb-4">Final review and comments from management</p>

              <textarea
                rows={5}
                className="w-full px-4 py-2.5 bg-slate-800/50 border border-white/[0.06] rounded-lg text-sm text-slate-100 placeholder-slate-600 outline-none focus:border-accent-500/50 focus:ring-2 focus:ring-accent-500/20 transition-all resize-y disabled:opacity-60 disabled:cursor-not-allowed"
                value={mdComment}
                onChange={(e) => setMdComment(e.target.value)}
                disabled={!canEditMd}
                placeholder={canEditMd ? 'Managing Director\'s overall comments on this appraisal...' : ''}
              />
            </div>

            {/* MD Score */}
            <div className="bg-surface-900/60 border border-white/[0.06] rounded-xl p-6">
              <h3 className="text-sm font-bold text-white mb-1 flex items-center gap-2">
                <Target className="w-4 h-4 text-accent-400" />
                MD Performance Score
              </h3>
              <p className="text-xs text-slate-500 mb-4">Rate this employee&apos;s overall performance (0-100)</p>

              <div className="flex items-center gap-4">
                <input
                  type="number"
                  min="0"
                  max="100"
                  className="w-24 px-4 py-3 bg-slate-800/80 border border-white/[0.08] rounded-xl text-xl text-center font-bold text-white outline-none focus:border-accent-500/50 focus:ring-2 focus:ring-accent-500/20 transition-all disabled:opacity-60 disabled:cursor-not-allowed"
                  value={mdScore}
                  onChange={(e) => setMdScore(Math.min(100, Math.max(0, Number(e.target.value) || 0)))}
                  disabled={!canEditMd}
                />
                <span className="text-sm text-slate-500">/ 100</span>

                {/* Score preview bar */}
                <div className="flex-1 h-3 bg-slate-800/50 rounded-full overflow-hidden border border-white/[0.04]">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      mdScore >= 96 ? 'bg-emerald-500' :
                      mdScore >= 81 ? 'bg-blue-500' :
                      mdScore >= 65 ? 'bg-amber-500' : 'bg-red-500'
                    }`}
                    style={{ width: `${mdScore}%` }}
                  />
                </div>
              </div>

              {canEditMd && (
                <div className="mt-4">
                  <Button onClick={handleMdSave} disabled={saving}>
                    {saving ? 'Saving...' : 'Save & Complete Appraisal'}
                  </Button>
                  {canSendBack && (
                    <Button variant="secondary" onClick={() => setShowSendBack(true)} disabled={saving}>
                      Send back to HR
                    </Button>
                  )}
                </div>
              )}
            </div>

            {/* Scoring breakdown & weights */}
            <div className="bg-surface-900/60 border border-white/[0.06] rounded-xl p-6">
              <h3 className="text-sm font-bold text-white mb-4 flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-accent-400" />
                Score Breakdown & Weights
              </h3>
              <p className="text-xs text-slate-500 mb-4">Final score = Self Rating (30%) + Unit Head (50%) + MD Score (20%)</p>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
                <div className="p-4 bg-slate-800/30 rounded-xl border border-white/[0.04] text-center">
                  <div className="text-[10px] text-accent-400 uppercase tracking-wider font-bold mb-1">Self Rating (30%)</div>
                  <div className="text-2xl font-bold text-white tabular-nums">{selfRatingTotal}</div>
                  <div className="text-[10px] text-slate-500">/ {formStructure.selfRatingAttributes.length * 10}</div>
                  <div className="text-xs text-slate-400 mt-1">
                    {formStructure.scoring?.selfRatingMax > 0
                      ? `${((selfRatingTotal / formStructure.scoring.selfRatingMax) * 100).toFixed(1)}%`
                      : '0%'}
                  </div>
                </div>
                <div className="p-4 bg-slate-800/30 rounded-xl border border-white/[0.04] text-center">
                  <div className="text-[10px] text-emerald-400 uppercase tracking-wider font-bold mb-1">Unit Head (50%)</div>
                  <div className="text-2xl font-bold text-white tabular-nums">{unitHeadTotal}</div>
                  <div className="text-[10px] text-slate-500">/ {formStructure.unitHeadAttributes.length * 8}</div>
                  <div className="text-xs text-slate-400 mt-1">
                    {formStructure.scoring?.unitHeadMax > 0
                      ? `${((unitHeadTotal / formStructure.scoring.unitHeadMax) * 100).toFixed(1)}%`
                      : '0%'}
                  </div>
                </div>
                <div className="p-4 bg-slate-800/30 rounded-xl border border-white/[0.04] text-center">
                  <div className="text-[10px] text-amber-400 uppercase tracking-wider font-bold mb-1">MD Score (20%)</div>
                  <div className="text-2xl font-bold text-white tabular-nums">{mdScore}</div>
                  <div className="text-[10px] text-slate-500">/ 100</div>
                  <div className="text-xs text-slate-400 mt-1">{mdScore}%</div>
                </div>
              </div>

              {/* Grade table */}
              <div className="space-y-1.5">
                {[
                  { grade: 'A', min: 96, max: 100, label: 'Outstanding Performance', color: 'emerald' },
                  { grade: 'B', min: 81, max: 95, label: 'Good Performance', color: 'blue' },
                  { grade: 'C', min: 65, max: 80, label: 'Satisfactory Performance', color: 'amber' },
                  { grade: 'D', min: 0, max: 64, label: 'Below Standard — Staff advised to resign', color: 'red' },
                ].map((g) => (
                  <div
                    key={g.grade}
                    className={`flex items-center justify-between p-3 rounded-lg border transition-all
                      ${appraisal.grade === g.grade
                        ? `bg-${g.color}-500/15 border-${g.color}-500/30`
                        : 'bg-slate-800/20 border-white/[0.04]'}`}
                  >
                    <div className="flex items-center gap-3">
                      <span className={`w-8 h-8 rounded-lg flex items-center justify-center font-bold text-sm
                        ${g.color === 'emerald' ? 'bg-emerald-500/20 text-emerald-400' :
                          g.color === 'blue' ? 'bg-blue-500/20 text-blue-400' :
                          g.color === 'amber' ? 'bg-amber-500/20 text-amber-400' :
                          'bg-red-500/20 text-red-400'}`}>
                        {g.grade}
                      </span>
                      <div>
                        <span className="text-xs font-medium text-slate-300">{g.label}</span>
                        <span className="text-[10px] text-slate-500 ml-2">{g.min}% — {g.max}%</span>
                      </div>
                    </div>
                    {appraisal.grade === g.grade && (
                      <span className="text-[10px] font-bold uppercase tracking-wider text-white bg-white/[0.1] px-2 py-0.5 rounded-full">
                        Current
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Final result (only when completed) */}
            {appraisal.status === 'completed' && appraisal.finalScore > 0 && (
              <div className={`rounded-xl p-6 border-2 text-center
                ${appraisal.grade === 'A' ? 'bg-emerald-500/10 border-emerald-500/30' :
                  appraisal.grade === 'B' ? 'bg-blue-500/10 border-blue-500/30' :
                  appraisal.grade === 'C' ? 'bg-amber-500/10 border-amber-500/30' :
                  'bg-red-500/10 border-red-500/30'}`}
              >
                <div className="text-xs uppercase tracking-widest text-slate-400 mb-2">Final Appraisal Result</div>
                <div className="text-5xl font-black text-white tabular-nums mb-1">{appraisal.finalScore}%</div>
                <div className={`text-3xl font-black mb-2
                  ${appraisal.grade === 'A' ? 'text-emerald-400' :
                    appraisal.grade === 'B' ? 'text-blue-400' :
                    appraisal.grade === 'C' ? 'text-amber-400' : 'text-red-400'}`}>
                  Grade {appraisal.grade}
                </div>
                <div className="text-sm text-slate-400">
                  {appraisal.grade === 'A' ? 'Outstanding Performance' :
                   appraisal.grade === 'B' ? 'Good Performance' :
                   appraisal.grade === 'C' ? 'Satisfactory Performance' :
                   'Below Standard — Staff advised to resign'}
                </div>
              </div>
            )}
          </motion.div>
        )}

        {/* Bottom save bar for employee */}
        {canEditEmployee && (
          <div className="mt-6 flex justify-end gap-2">
            <Button variant="secondary" onClick={handleSaveDraft} disabled={saving}>
              {saving ? 'Saving...' : 'Save Draft'}
            </Button>
            <Button onClick={handleSubmit} disabled={saving}>Submit for Review</Button>
          </div>
        )}
      </div>
    </PageWrapper>
  );
}

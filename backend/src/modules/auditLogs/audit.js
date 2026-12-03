const { createAuditLog } = require('./auditLogs.service');

// ── Appraisal Audit Triggers ──

async function auditAppraisalCreated(appraisal, userId) {
  const employeeName = appraisal.employee?.name || appraisal.employee?.email || appraisal.employeeId;
  await createAuditLog({
    userId,
    orgId: appraisal.orgId,
    action: 'create',
    entityType: 'Appraisal',
    entityId: appraisal.id,
    description: `Created appraisal for ${employeeName}`,
    newValues: { department: appraisal.department, employeeId: appraisal.employeeId, status: 'draft' },
  });
}

async function auditAppraisalUpdated(appraisal, changes, userId) {
  const employeeName = appraisal.employee?.name || appraisal.employee?.email || appraisal.employeeId;
  await createAuditLog({
    userId,
    orgId: appraisal.orgId,
    action: 'update',
    entityType: 'Appraisal',
    entityId: appraisal.id,
    description: `Updated employee section for ${employeeName}`,
    newValues: changes,
  });
}

async function auditAppraisalStatusChanged(appraisal, oldStatus, newStatus, userId) {
  const employeeName = appraisal.employee?.name || appraisal.employee?.email || appraisal.employeeId;
  const labels = {
    draft: 'Draft',
    submitted: 'Submitted',
    unit_reviewed: 'Unit Reviewed',
    admin_reviewed: 'HR Reviewed',
    completed: 'Completed',
  };
  await createAuditLog({
    userId,
    orgId: appraisal.orgId,
    action: 'status_change',
    entityType: 'Appraisal',
    entityId: appraisal.id,
    description: `Appraisal for ${employeeName}: ${labels[oldStatus] || oldStatus} → ${labels[newStatus] || newStatus}`,
    oldValues: { status: oldStatus },
    newValues: { status: newStatus, grade: appraisal.grade || undefined, finalScore: appraisal.finalScore || undefined },
  });
}

async function auditAppraisalDeleted(appraisal, userId) {
  const employeeName = appraisal.employee?.name || appraisal.employee?.email || appraisal.employeeId;
  await createAuditLog({
    userId,
    orgId: appraisal.orgId,
    action: 'delete',
    entityType: 'Appraisal',
    entityId: appraisal.id,
    description: `Deleted appraisal for ${employeeName}`,
    oldValues: { department: appraisal.department, status: appraisal.status, employeeId: appraisal.employeeId },
  });
}

// ── KPI Audit Triggers ──

async function auditKpiCreated(kpi, userId) {
  await createAuditLog({
    userId,
    orgId: kpi.orgId,
    action: 'create',
    entityType: 'KPI',
    entityId: kpi.id,
    description: `Created KPI "${kpi.name}"`,
    newValues: { name: kpi.name, unit: kpi.unit, target: kpi.target, category: kpi.category },
  });
}

async function auditKpiUpdated(kpi, oldValues, userId) {
  await createAuditLog({
    userId,
    orgId: kpi.orgId,
    action: 'update',
    entityType: 'KPI',
    entityId: kpi.id,
    description: `Updated KPI "${kpi.name}"`,
    oldValues,
    newValues: { value: kpi.value, target: kpi.target },
  });
}

async function auditKpiDeleted(kpi, userId) {
  await createAuditLog({
    userId,
    orgId: kpi.orgId,
    action: 'delete',
    entityType: 'KPI',
    entityId: kpi.id,
    description: `Deleted KPI "${kpi.name}"`,
    oldValues: { name: kpi.name, value: kpi.value, target: kpi.target, category: kpi.category },
  });
}

async function auditKpiReadingRecorded(kpi, reading, userId) {
  const period = new Date(reading.recordedFor).toISOString().slice(0, 10);
  await createAuditLog({
    userId,
    orgId: kpi.orgId,
    action: 'update',
    entityType: 'KPI',
    entityId: kpi.id,
    description: `Recorded "${kpi.name}" for ${period}: ${reading.value} ${kpi.unit}`.trim(),
    newValues: { value: reading.value, recordedFor: period, note: reading.note },
  });
}

async function auditKpiReadingDeleted(kpi, reading, userId) {
  const period = new Date(reading.recordedFor).toISOString().slice(0, 10);
  await createAuditLog({
    userId,
    orgId: kpi.orgId,
    action: 'delete',
    entityType: 'KPI',
    entityId: kpi.id,
    description: `Removed "${kpi.name}" reading for ${period}`,
    oldValues: { value: reading.value, recordedFor: period },
  });
}

// ── Org Member Audit Triggers ──

async function auditMemberInvited(member, userId) {
  const name = member.user?.name || member.user?.email || member.userId;
  await createAuditLog({
    userId,
    orgId: member.orgId,
    action: 'create',
    entityType: 'OrgMember',
    entityId: member.id,
    description: `Invited ${name} as ${member.role}`,
    newValues: { role: member.role, email: member.user?.email },
  });
}

async function auditMemberRoleChanged(member, oldRole, userId) {
  const name = member.user?.name || member.user?.email || member.userId;
  await createAuditLog({
    userId,
    orgId: member.orgId,
    action: 'update',
    entityType: 'OrgMember',
    entityId: member.id,
    description: `Changed ${name}'s role from ${oldRole} to ${member.role}`,
    oldValues: { role: oldRole },
    newValues: { role: member.role },
  });
}

async function auditMemberDepartmentChanged(member, oldDeptId, userId) {
  const name = member.user?.name || member.user?.email || member.userId;
  const deptName = member.department?.name || member.departmentId || 'None';
  await createAuditLog({
    userId,
    orgId: member.orgId,
    action: 'update',
    entityType: 'OrgMember',
    entityId: member.id,
    description: `Changed ${name}'s department to ${deptName}`,
    oldValues: { departmentId: oldDeptId },
    newValues: { departmentId: member.departmentId },
  });
}

async function auditMemberLevelChanged(member, oldLevel, userId) {
  const name = member.name || member.user?.name || member.userId;
  const from = oldLevel ? `Level ${oldLevel}` : 'no level';
  const to = member.level ? `Level ${member.level}` : 'no level';
  await createAuditLog({
    userId,
    orgId: member.orgId,
    action: 'update',
    entityType: 'OrgMember',
    entityId: member.id,
    description: `Changed ${name}'s level from ${from} to ${to}`,
    oldValues: { level: oldLevel },
    newValues: { level: member.level },
  });
}

async function auditMemberStaffTypeChanged(member, oldStaffType, userId) {
  const name = member.name || member.user?.name || member.userId;
  await createAuditLog({
    userId,
    orgId: member.orgId,
    action: 'update',
    entityType: 'OrgMember',
    entityId: member.id,
    description: `Changed ${name} from ${oldStaffType} to ${member.staffType} staff`,
    oldValues: { staffType: oldStaffType },
    newValues: { staffType: member.staffType },
  });
}

function describeDeadline(value) {
  return value
    ? new Date(value).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
    : 'no deadline';
}

async function auditAppraisalDeadlineChanged(orgId, result, userId) {
  await createAuditLog({
    userId,
    orgId,
    action: 'update',
    entityType: 'Organisation',
    entityId: orgId,
    description: `Changed the appraisal deadline from ${describeDeadline(result.previousDeadline)} to ${describeDeadline(result.appraisalDeadline)}`,
    oldValues: { appraisalDeadline: result.previousDeadline },
    newValues: { appraisalDeadline: result.appraisalDeadline },
  });
}

async function auditHrOfficerChanged(orgId, result, userId) {
  await createAuditLog({
    userId,
    orgId,
    action: 'update',
    entityType: 'Organisation',
    entityId: orgId,
    description: result.hrOfficerName
      ? `Named ${result.hrOfficerName} as HR officer`
      : 'Cleared the HR officer',
    oldValues: { hrOfficerId: result.previousHrOfficerId },
    newValues: { hrOfficerId: result.hrOfficerId },
  });
}

async function auditMemberUserUpdated(orgId, result, userId) {
  const fields = result.changed.join(', ');
  const emailMoved = result.changed.includes('email')
    ? ` (${result.previous.email} to ${result.email})`
    : '';
  await createAuditLog({
    userId,
    orgId,
    action: 'update',
    entityType: 'OrgMember',
    entityId: result.memberId,
    description: `Updated ${result.name}'s ${fields}${emailMoved}`,
    oldValues: {
      name: result.previous.name,
      email: result.previous.email,
      integrationEmail: result.previous.integrationEmail,
    },
    newValues: { name: result.name, email: result.email, integrationEmail: result.integrationEmail },
  });
}

async function auditMemberPasswordReset(orgId, result, userId) {
  await createAuditLog({
    userId,
    orgId,
    action: 'update',
    entityType: 'OrgMember',
    entityId: result.memberId,
    description: `Reset ${result.name}'s password`,
  });
}

async function auditMemberRemoved(member, userId) {
  const name = member.user?.name || member.user?.email || member.userId;
  await createAuditLog({
    userId,
    orgId: member.orgId,
    action: 'delete',
    entityType: 'OrgMember',
    entityId: member.id,
    description: `Removed ${name} from organisation`,
    oldValues: { role: member.role, email: member.user?.email },
  });
}

module.exports = {
  auditAppraisalCreated,
  auditAppraisalUpdated,
  auditAppraisalStatusChanged,
  auditAppraisalDeleted,
  auditKpiCreated,
  auditKpiUpdated,
  auditKpiDeleted,
  auditKpiReadingRecorded,
  auditKpiReadingDeleted,
  auditMemberInvited,
  auditMemberRoleChanged,
  auditMemberDepartmentChanged,
  auditMemberLevelChanged,
  auditMemberStaffTypeChanged,
  auditHrOfficerChanged,
  auditAppraisalDeadlineChanged,
  auditMemberUserUpdated,
  auditMemberPasswordReset,
  auditMemberRemoved,
};

const prisma = require('../../config/db');
const { normaliseEmail, findUserByEmail } = require('../../utils/email');
const bcrypt = require('bcryptjs');
const { sendStaffInviteEmail, sendAdminPasswordResetEmail } = require('../../utils/mailer');
const { seedDefaultDepartments } = require('../departments/departments.service');

const SALT_ROUNDS = 12;
const STAFF_TYPES = ['permanent', 'contract'];
const MAX_LEVEL = 20;

// Levels arrive from JSON bodies as numbers or strings; '' / null means "not set".
function normaliseLevel(value) {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > MAX_LEVEL) {
    throw new Error('Invalid level');
  }
  return n;
}

async function createOrg({ name, userId }) {
  // Onboarding is reachable by any signed-in user, so without this an
  // existing member can run it again and stand up a parallel org — which
  // is how a near-duplicate of the company org got created. Colleagues
  // join by invitation from the Staff page, never by self-onboarding.
  const existingMembership = await prisma.orgMember.findFirst({
    where: { userId },
    include: { org: { select: { name: true } } },
  });
  if (existingMembership) {
    throw new Error(`You already belong to ${existingMembership.org.name}`);
  }

  const org = await prisma.organisation.create({
    data: {
      name,
      // The founder signs off appraisals until they hand the job over
      hrOfficerId: userId,
      members: {
        create: {
          role: 'admin',
          userId,
        },
      },
    },
    include: {
      members: { include: { user: { select: { id: true, email: true, name: true } } } },
    },
  });

  // Seed default departments for the new org
  await seedDefaultDepartments(org.id).catch(() => {});

  return org;
}

async function getOrgById(orgId, userId) {
  // Verify user is a member
  const membership = await prisma.orgMember.findUnique({
    where: { userId_orgId: { userId, orgId } },
  });

  if (!membership) {
    throw new Error('Not a member of this organisation');
  }

  const org = await prisma.organisation.findUnique({
    where: { id: orgId },
    include: {
      members: { include: { user: { select: { id: true, email: true, name: true } } } },
      // Newest first, capped — the KPI cards chart the recent run rather than
      // the whole history, and the full series has its own endpoint.
      kpis: {
        include: {
          readings: {
            orderBy: { recordedFor: 'desc' },
            take: 36,
            include: { recordedBy: { select: { id: true, name: true } } },
          },
        },
      },
    },
  });

  if (!org) {
    throw new Error('Organisation not found');
  }

  return org;
}

async function inviteToOrg({ orgId, email: rawEmail, name, role = 'member', departmentId, level, staffType = 'permanent', inviterId }) {
  const email = normaliseEmail(rawEmail);
  if (!['admin', 'lead', 'member', 'md', 'chairman'].includes(role)) {
    throw new Error('Invalid role');
  }
  if (!STAFF_TYPES.includes(staffType)) throw new Error('Invalid staff type');
  const parsedLevel = normaliseLevel(level);
  // Verify inviter is admin
  const inviterMembership = await prisma.orgMember.findUnique({
    where: { userId_orgId: { userId: inviterId, orgId } },
  });

  if (!inviterMembership || inviterMembership.role !== 'admin') {
    throw new Error('Only admins can invite members');
  }

  // Find or create user by email
  let user = await findUserByEmail(prisma, email);

  if (!user) {
    // Auto-create account for the staff member with a default password
    // Use email prefix as fallback name if none provided
    const staffName = name || email.split('@')[0];

    const defaultPassword = 'Welcome@123';
    const hashedPassword = await bcrypt.hash(defaultPassword, SALT_ROUNDS);

    user = await prisma.user.create({
      data: {
        email,
        name: staffName,
        password: hashedPassword,
      },
    });
  }

  // Check if already a member
  const existing = await prisma.orgMember.findUnique({
    where: { userId_orgId: { userId: user.id, orgId } },
  });

  if (existing) {
    throw new Error('User is already a member');
  }

  const memberData = { role, userId: user.id, orgId, staffType };
  if (departmentId) memberData.departmentId = departmentId;
  if (parsedLevel !== null) memberData.level = parsedLevel;

  const member = await prisma.orgMember.create({
    data: memberData,
    include: {
      user: { select: { id: true, email: true, name: true } },
      department: { select: { id: true, name: true, slug: true } },
    },
  });

  // Get org name and inviter name for the email
  const [org, inviter] = await Promise.all([
    prisma.organisation.findUnique({ where: { id: orgId }, select: { name: true } }),
    prisma.user.findUnique({ where: { id: inviterId }, select: { name: true } }),
  ]);

  // Send invite email (fire-and-forget)
  const isNewAccount = !existing; // new account was just created
  sendStaffInviteEmail({
    email,
    name: member.user.name,
    orgName: org?.name || 'your organisation',
    inviterName: inviter?.name || 'An admin',
    isNewAccount,
  }).catch(() => {});

  return {
    id: member.id,
    role: member.role,
    level: member.level,
    staffType: member.staffType,
    userId: member.userId,
    name: member.user.name,
    email: member.user.email,
    department: member.department || null,
    isNewAccount,
  };
}

async function getUserOrgs(userId) {
  const memberships = await prisma.orgMember.findMany({
    where: { userId },
    include: {
      org: {
        include: {
          _count: { select: { members: true, kpis: true } },
          members: { where: { role: 'md' }, select: { id: true } },
          hrOfficer: { select: { id: true, name: true } },
        },
      },
    },
    // Without this the order is whatever Postgres returns, and the client
    // takes the first org — so a second membership could silently swap which
    // org (and which role) the whole app ran as. Oldest first is stable.
    orderBy: { org: { createdAt: 'asc' } },
  });

  return memberships.map((m) => {
    // eslint-disable-next-line no-unused-vars
    const { members, hrOfficer, ...org } = m.org;
    return {
      ...org,
      hrOfficerId: hrOfficer?.id || null,
      hrOfficerName: hrOfficer?.name || null,
      role: m.role,
      // Lets the UI offer the MD section to an admin only where no MD exists
      hasMd: members.length > 0,
      memberCount: m.org._count.members,
      kpiCount: m.org._count.kpis,
    };
  });
}

// ── Get org members ──
async function getOrgMembers(orgId, requesterId) {
  // Verify requester is a member
  const membership = await prisma.orgMember.findUnique({
    where: { userId_orgId: { userId: requesterId, orgId } },
  });
  if (!membership) throw new Error('Not a member of this organisation');
  // The staff list carries every colleague's email, role and level. The nav
  // hides it from employees; without this the route still served it to them.
  if (membership.role === 'member') throw new Error('Only staff with a management role can view the staff list');

  const org = await prisma.organisation.findUnique({
    where: { id: orgId },
    select: { hrOfficerId: true },
  });

  const members = await prisma.orgMember.findMany({
    where: { orgId },
    include: {
      user: { select: { id: true, email: true, name: true, integrationEmail: true, createdAt: true } },
      department: { select: { id: true, name: true, slug: true } },
      levelChanges: {
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: { fromLevel: true, toLevel: true, createdAt: true },
      },
    },
    orderBy: { user: { name: 'asc' } },
  });

  return members.map((m) => ({
    id: m.id,
    role: m.role,
    isHrOfficer: m.userId === org?.hrOfficerId,
    level: m.level,
    staffType: m.staffType,
    lastLevelChange: m.levelChanges[0] || null,
    userId: m.userId,
    name: m.user.name,
    email: m.user.email,
    integrationEmail: m.user.integrationEmail,
    department: m.department || null,
    joinedAt: m.user.createdAt,
  }));
}

// ── Update member role ──
async function updateMemberRole(orgId, memberId, newRole, requesterId) {
  // Verify requester is admin
  const requester = await prisma.orgMember.findUnique({
    where: { userId_orgId: { userId: requesterId, orgId } },
  });
  if (!requester || requester.role !== 'admin') {
    throw new Error('Only admins can change roles');
  }

  // Can't change your own role
  const target = await prisma.orgMember.findUnique({ where: { id: memberId } });
  if (!target) throw new Error('Member not found');
  if (target.userId === requesterId) throw new Error('Cannot change your own role');

  // Valid roles
  if (!['admin', 'lead', 'member', 'md', 'chairman'].includes(newRole)) {
    throw new Error('Invalid role');
  }

  const updated = await prisma.orgMember.update({
    where: { id: memberId },
    data: { role: newRole },
    include: { user: { select: { id: true, email: true, name: true } } },
  });

  return { id: updated.id, role: updated.role, userId: updated.userId, name: updated.user.name, email: updated.user.email };
}

// ── Remove member ──
async function removeMember(orgId, memberId, requesterId) {
  // Verify requester is admin
  const requester = await prisma.orgMember.findUnique({
    where: { userId_orgId: { userId: requesterId, orgId } },
  });
  if (!requester || requester.role !== 'admin') {
    throw new Error('Only admins can remove members');
  }

  const target = await prisma.orgMember.findUnique({ where: { id: memberId } });
  if (!target) throw new Error('Member not found');
  if (target.userId === requesterId) throw new Error('Cannot remove yourself');

  await prisma.orgMember.delete({ where: { id: memberId } });
  return { success: true };
}

// ── Update member level ──
// Every change is recorded in LevelChange so the promotion trail survives,
// not just the latest value.
async function updateMemberLevel(orgId, memberId, { level, note = '' }, requesterId) {
  const requester = await prisma.orgMember.findUnique({
    where: { userId_orgId: { userId: requesterId, orgId } },
  });
  if (!requester || requester.role !== 'admin') {
    throw new Error('Only admins can change levels');
  }

  // An empty value clears the level. It used to be rejected, so a level given
  // by mistake could never be taken back; `undefined` still is, so an empty
  // body cannot wipe somebody's level by accident.
  if (level === undefined) throw new Error('Invalid level');
  const newLevel = normaliseLevel(level);

  const target = await prisma.orgMember.findUnique({ where: { id: memberId } });
  if (!target) throw new Error('Member not found');
  if (target.orgId !== orgId) throw new Error('Member not found');
  if (target.level === newLevel) {
    throw new Error(newLevel === null ? 'Member already has no level' : 'Member is already on that level');
  }

  // Levels are the permanent staff's grade bands, so somebody on no level is
  // on contract. Moving them off levels moves their employment with it,
  // rather than leaving the two columns contradicting each other.
  const staffType = newLevel === null ? 'contract' : target.staffType;

  const [updated] = await prisma.$transaction([
    prisma.orgMember.update({
      where: { id: memberId },
      data: { level: newLevel, staffType },
      include: { user: { select: { id: true, email: true, name: true } } },
    }),
    prisma.levelChange.create({
      data: {
        memberId,
        orgId,
        fromLevel: target.level,
        toLevel: newLevel,
        note,
        changedById: requesterId,
      },
    }),
  ]);

  return {
    id: updated.id,
    role: updated.role,
    level: updated.level,
    staffType: updated.staffType,
    userId: updated.userId,
    name: updated.user.name,
    email: updated.user.email,
    previousLevel: target.level,
    previousStaffType: target.staffType,
  };
}

// ── Edit a member's user record ──
// Name, login email and the email their work items are matched on. An admin
// needs this to fix a typo in an address nobody can otherwise log in with.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function updateMemberUser(orgId, memberId, { name, email, integrationEmail }, requesterId) {
  const requester = await prisma.orgMember.findUnique({
    where: { userId_orgId: { userId: requesterId, orgId } },
  });
  if (!requester || requester.role !== 'admin') {
    throw new Error('Only admins can edit staff details');
  }

  const target = await prisma.orgMember.findUnique({
    where: { id: memberId },
    include: { user: { select: { id: true, name: true, email: true, integrationEmail: true } } },
  });
  if (!target || target.orgId !== orgId) throw new Error('Member not found');

  const data = {};

  if (name !== undefined) {
    const trimmed = String(name).trim();
    if (!trimmed) throw new Error('Name cannot be empty');
    data.name = trimmed;
  }

  if (email !== undefined) {
    const trimmed = String(email).trim().toLowerCase();
    if (!EMAIL_RE.test(trimmed)) throw new Error('That email address is not valid');
    if (trimmed !== target.user.email.toLowerCase()) {
      const taken = await findUserByEmail(prisma, trimmed);
      if (taken) throw new Error('Another account already uses that email');
      data.email = trimmed;
    }
  }

  // Empty string clears it — the ADO sync then falls back to the login email
  if (integrationEmail !== undefined) {
    const trimmed = String(integrationEmail).trim().toLowerCase();
    if (trimmed && !EMAIL_RE.test(trimmed)) throw new Error('That integration email is not valid');
    data.integrationEmail = trimmed || null;
  }

  if (Object.keys(data).length === 0) {
    return { ...target.user, memberId: target.id, changed: [] };
  }

  const updated = await prisma.user.update({
    where: { id: target.userId },
    data,
    select: { id: true, name: true, email: true, integrationEmail: true },
  });

  return {
    ...updated,
    memberId: target.id,
    previous: target.user,
    changed: Object.keys(data),
  };
}

// ── Reset a member's password ──
// For the common case of someone locked out who cannot receive the
// self-service reset mail. Returns the temporary password once so the admin
// can pass it on by hand; it is also emailed to the person.
function generateTempPassword() {
  // No look-alike characters — this gets read aloud and retyped
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  let out = '';
  for (let i = 0; i < 10; i += 1) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return `Kpi-${out}`;
}

async function resetMemberPassword(orgId, memberId, requesterId) {
  const requester = await prisma.orgMember.findUnique({
    where: { userId_orgId: { userId: requesterId, orgId } },
    include: { user: { select: { name: true } } },
  });
  if (!requester || requester.role !== 'admin') {
    throw new Error('Only admins can reset passwords');
  }

  const target = await prisma.orgMember.findUnique({
    where: { id: memberId },
    include: { user: { select: { id: true, name: true, email: true } } },
  });
  if (!target || target.orgId !== orgId) throw new Error('Member not found');
  if (target.userId === requesterId) {
    throw new Error('Change your own password from Settings');
  }

  const tempPassword = generateTempPassword();
  const hashed = await bcrypt.hash(tempPassword, SALT_ROUNDS);
  await prisma.user.update({ where: { id: target.userId }, data: { password: hashed } });

  sendAdminPasswordResetEmail({
    email: target.user.email,
    name: target.user.name,
    tempPassword,
    adminName: requester.user?.name || 'An administrator',
  }).catch(() => {});

  return {
    memberId: target.id,
    name: target.user.name,
    email: target.user.email,
    tempPassword,
  };
}

// ── Name the HR officer ──
// Exactly one per org by construction: setting it replaces whoever held it.
async function setHrOfficer(orgId, userId, requesterId) {
  const requester = await prisma.orgMember.findUnique({
    where: { userId_orgId: { userId: requesterId, orgId } },
  });
  if (!requester || requester.role !== 'admin') {
    throw new Error('Only admins can name the HR officer');
  }

  const org = await prisma.organisation.findUnique({
    where: { id: orgId },
    select: { hrOfficerId: true },
  });
  if (!org) throw new Error('Organisation not found');

  if (userId !== null) {
    const target = await prisma.orgMember.findUnique({
      where: { userId_orgId: { userId, orgId } },
      include: { user: { select: { name: true } } },
    });
    if (!target) throw new Error('That person is not a member of this organisation');
  }

  const updated = await prisma.organisation.update({
    where: { id: orgId },
    data: { hrOfficerId: userId },
    include: { hrOfficer: { select: { id: true, name: true } } },
  });

  return {
    hrOfficerId: updated.hrOfficer?.id || null,
    hrOfficerName: updated.hrOfficer?.name || null,
    previousHrOfficerId: org.hrOfficerId,
  };
}

// ── Update member staff type (permanent | contract) ──
async function updateMemberStaffType(orgId, memberId, staffType, requesterId) {
  const requester = await prisma.orgMember.findUnique({
    where: { userId_orgId: { userId: requesterId, orgId } },
  });
  if (!requester || requester.role !== 'admin') {
    throw new Error('Only admins can change staff type');
  }
  if (!STAFF_TYPES.includes(staffType)) throw new Error('Invalid staff type');

  const target = await prisma.orgMember.findUnique({ where: { id: memberId } });
  if (!target || target.orgId !== orgId) throw new Error('Member not found');

  const updated = await prisma.orgMember.update({
    where: { id: memberId },
    data: { staffType },
    include: { user: { select: { id: true, email: true, name: true } } },
  });

  return {
    id: updated.id,
    role: updated.role,
    level: updated.level,
    staffType: updated.staffType,
    userId: updated.userId,
    name: updated.user.name,
    email: updated.user.email,
    previousStaffType: target.staffType,
  };
}

// ── Level history for one member ──
async function getMemberLevelHistory(orgId, memberId, requesterId) {
  const requester = await prisma.orgMember.findUnique({
    where: { userId_orgId: { userId: requesterId, orgId } },
  });
  if (!requester) throw new Error('Not a member of this organisation');

  const target = await prisma.orgMember.findUnique({ where: { id: memberId } });
  if (!target || target.orgId !== orgId) throw new Error('Member not found');

  // Staff can see their own trail; everyone above member level sees anyone's
  if (requester.role === 'member' && target.userId !== requesterId) {
    throw new Error('You can only view your own level history');
  }

  const changes = await prisma.levelChange.findMany({
    where: { memberId },
    orderBy: { createdAt: 'desc' },
    include: { changedBy: { select: { name: true } } },
  });

  return changes.map((c) => ({
    id: c.id,
    fromLevel: c.fromLevel,
    toLevel: c.toLevel,
    note: c.note,
    changedBy: c.changedBy?.name || 'Unknown',
    createdAt: c.createdAt,
  }));
}

// ── Update member department ──
async function updateMemberDepartment(orgId, memberId, departmentId, requesterId) {
  const requester = await prisma.orgMember.findUnique({
    where: { userId_orgId: { userId: requesterId, orgId } },
  });
  if (!requester || requester.role !== 'admin') {
    throw new Error('Only admins can change departments');
  }

  const target = await prisma.orgMember.findUnique({ where: { id: memberId } });
  if (!target) throw new Error('Member not found');

  const updated = await prisma.orgMember.update({
    where: { id: memberId },
    data: { departmentId: departmentId || null },
    include: {
      user: { select: { id: true, email: true, name: true } },
      department: { select: { id: true, name: true, slug: true } },
    },
  });

  return {
    id: updated.id,
    role: updated.role,
    userId: updated.userId,
    name: updated.user.name,
    email: updated.user.email,
    department: updated.department || null,
  };
}

// ── Update theme colour ──
async function updateThemeColor(orgId, themeColor, requesterId) {
  const requester = await prisma.orgMember.findUnique({
    where: { userId_orgId: { userId: requesterId, orgId } },
  });
  if (!requester || requester.role !== 'admin') {
    throw new Error('Only admins can change theme');
  }

  const org = await prisma.organisation.update({
    where: { id: orgId },
    data: { themeColor },
  });

  return { themeColor: org.themeColor };
}

// ── The submission deadline for the round now open ──
// Staff were told to fill their appraisal in but never told by when, so
// there was nothing to chase them against. One date per organisation,
// because one round runs at a time; passing null clears it.
async function updateAppraisalDeadline(orgId, deadline, requesterId) {
  const requester = await prisma.orgMember.findUnique({
    where: { userId_orgId: { userId: requesterId, orgId } },
  });
  if (!requester || requester.role !== 'admin') {
    throw new Error('Only admins can set the deadline');
  }

  let value = null;
  if (deadline !== null && deadline !== undefined && deadline !== '') {
    // A date-only input means the end of that day, not midnight at its
    // start — a Friday deadline is not missed at one minute past midnight.
    const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(String(deadline)) ? `${deadline}T23:59:59` : deadline);
    if (Number.isNaN(d.getTime())) throw new Error('Invalid deadline');
    value = d;
  }

  const before = await prisma.organisation.findUnique({
    where: { id: orgId },
    select: { appraisalDeadline: true },
  });
  const org = await prisma.organisation.update({
    where: { id: orgId },
    data: { appraisalDeadline: value },
    select: { id: true, appraisalDeadline: true },
  });

  return { ...org, previousDeadline: before?.appraisalDeadline || null };
}

module.exports = {
  createOrg,
  getOrgById,
  inviteToOrg,
  getUserOrgs,
  getOrgMembers,
  updateMemberRole,
  updateMemberDepartment,
  updateMemberLevel,
  updateMemberStaffType,
  setHrOfficer,
  updateMemberUser,
  resetMemberPassword,
  getMemberLevelHistory,
  removeMember,
  updateThemeColor,
  updateAppraisalDeadline,
  STAFF_TYPES,
  MAX_LEVEL,
};

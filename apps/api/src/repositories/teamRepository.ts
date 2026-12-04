import type { TeamDto, TeamMemberSummaryDto, UserRole } from '@worksphere/shared';
import type { SqliteDb } from '../db/sqlite';

interface TeamRow {
  id: string;
  organization_id: string;
  name: string;
  description: string;
  lead_user_id: string | null;
  lead_name: string | null;
  created_at: string;
}

interface TeamMemberRow {
  team_id: string;
  id: string;
  full_name: string;
  email: string;
  role: UserRole;
  job_title: string;
}

export function findTeamsByOrg(db: SqliteDb, organizationId: string): TeamDto[] {
  const teams = db
    .prepare(
      `SELECT t.id, t.organization_id, t.name, t.description, t.lead_user_id,
              u.full_name AS lead_name, t.created_at
       FROM teams t
       LEFT JOIN users u ON u.id = t.lead_user_id
       WHERE t.organization_id = ?
       ORDER BY t.created_at DESC`,
    )
    .all(organizationId) as unknown as TeamRow[];

  const members = db
    .prepare(
      `SELECT tm.team_id, u.id, u.full_name, u.email, u.role, u.job_title
       FROM team_members tm
       JOIN teams t ON t.id = tm.team_id
       JOIN users u ON u.id = tm.user_id
       WHERE t.organization_id = ?
       ORDER BY tm.added_at ASC`,
    )
    .all(organizationId) as unknown as TeamMemberRow[];

  const membersByTeam = new Map<string, TeamMemberSummaryDto[]>();
  for (const m of members) {
    const list = membersByTeam.get(m.team_id) ?? [];
    list.push({
      id: m.id,
      fullName: m.full_name,
      email: m.email,
      role: m.role,
      jobTitle: m.job_title,
    });
    membersByTeam.set(m.team_id, list);
  }

  return teams.map((t) => {
    const teamMembers = membersByTeam.get(t.id) ?? [];
    return {
      id: t.id,
      organizationId: t.organization_id,
      name: t.name,
      description: t.description,
      leadUserId: t.lead_user_id,
      leadName: t.lead_name,
      memberCount: teamMembers.length,
      members: teamMembers,
      createdAt: t.created_at,
    };
  });
}

export function findTeamRawById(
  db: SqliteDb,
  teamId: string,
): { id: string; organization_id: string; name: string } | undefined {
  return db
    .prepare('SELECT id, organization_id, name FROM teams WHERE id = ?')
    .get(teamId) as { id: string; organization_id: string; name: string } | undefined;
}

export function findTeamById(db: SqliteDb, organizationId: string, teamId: string): TeamDto | null {
  return findTeamsByOrg(db, organizationId).find((t) => t.id === teamId) ?? null;
}

export function insertTeam(
  db: SqliteDb,
  params: {
    id: string;
    organizationId: string;
    name: string;
    description: string;
    leadUserId: string | null;
    now: string;
  },
): void {
  db.prepare(
    `INSERT INTO teams (id, organization_id, name, description, lead_user_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    params.id,
    params.organizationId,
    params.name,
    params.description,
    params.leadUserId,
    params.now,
    params.now,
  );
}

export function insertTeamMember(db: SqliteDb, teamId: string, userId: string, now: string): void {
  db.prepare(
    `INSERT OR IGNORE INTO team_members (team_id, user_id, added_at) VALUES (?, ?, ?)`,
  ).run(teamId, userId, now);
}

export function deleteTeamMember(db: SqliteDb, teamId: string, userId: string): number {
  const result = db
    .prepare('DELETE FROM team_members WHERE team_id = ? AND user_id = ?')
    .run(teamId, userId);
  return Number(result.changes);
}

export function deleteTeamById(db: SqliteDb, teamId: string, organizationId: string): void {
  db.prepare('DELETE FROM teams WHERE id = ? AND organization_id = ?').run(teamId, organizationId);
}

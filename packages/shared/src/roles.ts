export const USER_ROLES = [
  'platform_admin',
  'organization_owner',
  'project_manager',
  'team_member',
  'auditor',
] as const;

export type UserRole = (typeof USER_ROLES)[number];

export const ORG_INVITABLE_ROLES = [
  'organization_owner',
  'project_manager',
  'team_member',
  'auditor',
] as const;

export type OrgInvitableRole = (typeof ORG_INVITABLE_ROLES)[number];

export const ROLE_HOME_ROUTE: Record<UserRole, string> = {
  platform_admin: '/platform',
  organization_owner: '/owner',
  project_manager: '/manager',
  team_member: '/member',
  auditor: '/auditor',
};

export const ROLE_LABELS: Record<UserRole, string> = {
  platform_admin: 'Platform Administrator',
  organization_owner: 'Organization Owner',
  project_manager: 'Project Manager',
  team_member: 'Team Member',
  auditor: 'Compliance Auditor',
};

export const ROLE_BADGE_TONE: Record<UserRole, string> = {
  platform_admin: 'slate',
  organization_owner: 'blue',
  project_manager: 'teal',
  team_member: 'zinc',
  auditor: 'amber',
};

export type Permission =
  | 'platform:orgs:read'
  | 'platform:orgs:write'
  | 'platform:audit:read'
  | 'org:members:read'
  | 'org:members:write'
  | 'org:invitations:read'
  | 'org:invitations:write'
  | 'org:projects:read'
  | 'org:projects:write'
  | 'org:tasks:read'
  | 'org:tasks:write'
  | 'org:tasks:update_assigned'
  | 'org:audit:read';

export const ROLE_PERMISSIONS: Record<UserRole, readonly Permission[]> = {
  platform_admin: [
    'platform:orgs:read',
    'platform:orgs:write',
    'platform:audit:read',
  ],
  organization_owner: [
    'org:members:read',
    'org:members:write',
    'org:invitations:read',
    'org:invitations:write',
    'org:projects:read',
    'org:projects:write',
    'org:tasks:read',
    'org:tasks:write',
    'org:tasks:update_assigned',
    'org:audit:read',
  ],
  project_manager: [
    'org:members:read',
    'org:projects:read',
    'org:projects:write',
    'org:tasks:read',
    'org:tasks:write',
    'org:tasks:update_assigned',
  ],
  team_member: [
    'org:members:read',
    'org:projects:read',
    'org:tasks:read',
    'org:tasks:update_assigned',
  ],
  auditor: [
    'org:members:read',
    'org:invitations:read',
    'org:projects:read',
    'org:tasks:read',
    'org:audit:read',
  ],
};

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

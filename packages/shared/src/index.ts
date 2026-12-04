export * from './roles';
export * from './schemas';

import type {
  UserRole,
  OrganizationPlan,
  OrganizationStatus,
  ProjectStatus,
  TaskStatus,
  TaskPriority,
  MilestoneStatus,
} from './index';

export interface AuthUser {
  id: string;
  organizationId: string | null;
  organizationName: string | null;
  organizationSlug: string | null;
  email: string;
  fullName: string;
  role: UserRole;
  jobTitle: string;
}

export interface OrganizationDto {
  id: string;
  name: string;
  slug: string;
  plan: OrganizationPlan;
  status: OrganizationStatus;
  memberCount: number;
  projectCount: number;
  createdAt: string;
}

export interface MemberDto {
  id: string;
  organizationId: string;
  email: string;
  fullName: string;
  role: UserRole;
  status: 'active' | 'inactive';
  jobTitle: string;
  createdAt: string;
}

export interface InvitationDto {
  id: string;
  organizationId: string;
  email: string;
  fullName: string;
  role: UserRole;
  invitedByName: string;
  status: 'pending' | 'accepted' | 'revoked';
  expiresAt: string;
  createdAt: string;
}

export interface ProjectDto {
  id: string;
  organizationId: string;
  projectKey: string;
  name: string;
  description: string;
  status: ProjectStatus;
  leadUserId: string | null;
  leadName: string | null;
  targetDate: string;
  taskCount: number;
  completedTaskCount: number;
  version: number;
  createdAt: string;
}

export interface TaskDto {
  id: string;
  organizationId: string;
  projectId: string;
  projectKey: string;
  projectName: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  assigneeId: string | null;
  assigneeName: string | null;
  dueDate: string;
  createdByName: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogDto {
  id: string;
  organizationId: string | null;
  organizationName: string | null;
  actorEmail: string;
  action: string;
  resourceType: string;
  resourceId: string;
  metadata: Record<string, unknown>;
  requestId: string;
  createdAt: string;
}

export interface TeamMemberSummaryDto {
  id: string;
  fullName: string;
  email: string;
  role: UserRole;
  jobTitle: string;
}

export interface TeamDto {
  id: string;
  organizationId: string;
  name: string;
  description: string;
  leadUserId: string | null;
  leadName: string | null;
  memberCount: number;
  members: TeamMemberSummaryDto[];
  createdAt: string;
}

export interface MilestoneDto {
  id: string;
  organizationId: string;
  projectId: string;
  projectKey: string;
  projectName: string;
  title: string;
  description: string;
  dueDate: string;
  status: MilestoneStatus;
  createdAt: string;
  updatedAt: string;
}

export interface CommentDto {
  id: string;
  organizationId: string;
  taskId: string;
  authorId: string;
  authorName: string;
  authorRole: UserRole;
  body: string;
  createdAt: string;
}

export interface ActivityEventDto {
  id: string;
  organizationId: string;
  actorId: string | null;
  actorName: string;
  entityType: string;
  entityId: string;
  eventType: string;
  summary: string;
  createdAt: string;
}

export interface AttachmentDto {
  id: string;
  organizationId: string;
  taskId: string;
  uploadedById: string;
  uploadedByName: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  checksumSha256: string;
  storageKey: string;
  createdAt: string;
}

export interface MembershipDto {
  id: string;
  organizationId: string;
  userId: string;
  role: UserRole;
  status: 'active' | 'inactive';
  joinedAt: string;
}

export interface AuthSessionDto {
  id: string;
  familyId: string;
  userAgent: string;
  ipAddress: string;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
  isCurrent: boolean;
}

export interface ApiMeta {
  page?: number;
  pageSize?: number;
  total?: number;
}

export interface ApiSuccessEnvelope<T> {
  data: T;
  meta?: ApiMeta;
  requestId: string;
}

export interface ApiErrorEnvelope {
  error: {
    code: string;
    message: string;
    details?: Record<string, string[]>;
    requestId: string;
  };
}

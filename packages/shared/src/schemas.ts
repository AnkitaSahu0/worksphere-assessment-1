import { z } from 'zod';
import { ORG_INVITABLE_ROLES } from './roles';

export const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid work email address').max(255),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
});

export type LoginInput = z.infer<typeof loginSchema>;

export const ORGANIZATION_PLANS = ['starter', 'growth', 'enterprise'] as const;
export type OrganizationPlan = (typeof ORGANIZATION_PLANS)[number];

export const registerOrganizationSchema = z.object({
  organizationName: z
    .string()
    .trim()
    .min(2, 'Organization name must be at least 2 characters')
    .max(120, 'Organization name cannot exceed 120 characters'),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(2, 'Workspace URL slug must be at least 2 characters')
    .max(60, 'Workspace URL slug cannot exceed 60 characters')
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use only lowercase letters, numbers, and hyphens'),
  plan: z.enum(ORGANIZATION_PLANS).default('growth'),
  fullName: z
    .string()
    .trim()
    .min(2, 'Full name must be at least 2 characters')
    .max(120),
  email: z.string().trim().email('Enter a valid work email address').max(255),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128),
});

export type RegisterOrganizationInput = z.infer<typeof registerOrganizationSchema>;

export const acceptInvitationSchema = z.object({
  invitationId: z.string().trim().min(4, 'Enter a valid invitation code'),
  email: z.string().trim().email('Enter the invited email address').max(255),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128),
});

export type AcceptInvitationInput = z.infer<typeof acceptInvitationSchema>;

export const ORGANIZATION_STATUSES = ['active', 'suspended'] as const;
export type OrganizationStatus = (typeof ORGANIZATION_STATUSES)[number];

export const createOrganizationSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Organization name must be at least 2 characters')
    .max(120, 'Organization name cannot exceed 120 characters'),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(2, 'Slug must be at least 2 characters')
    .max(60, 'Slug cannot exceed 60 characters')
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug may only contain lowercase letters, numbers, and hyphens'),
  plan: z.enum(ORGANIZATION_PLANS),
  ownerEmail: z.string().trim().email('Enter a valid owner email').max(255),
  ownerName: z.string().trim().min(2, 'Owner name must be at least 2 characters').max(120),
});

export type CreateOrganizationInput = z.infer<typeof createOrganizationSchema>;

export const updateOrganizationStatusSchema = z.object({
  status: z.enum(ORGANIZATION_STATUSES),
});

export type UpdateOrganizationStatusInput = z.infer<typeof updateOrganizationStatusSchema>;

export const createInvitationSchema = z.object({
  email: z.string().trim().email('Enter a valid email address').max(255),
  fullName: z.string().trim().min(2, 'Full name must be at least 2 characters').max(120),
  role: z.enum(ORG_INVITABLE_ROLES),
});

export type CreateInvitationInput = z.infer<typeof createInvitationSchema>;

export const updateMemberRoleSchema = z.object({
  role: z.enum(ORG_INVITABLE_ROLES),
});

export type UpdateMemberRoleInput = z.infer<typeof updateMemberRoleSchema>;

export const PROJECT_STATUSES = ['planning', 'active', 'at_risk', 'completed'] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const createProjectSchema = z.object({
  projectKey: z
    .string()
    .trim()
    .toUpperCase()
    .min(2, 'Project key must be 2–10 characters')
    .max(10, 'Project key must be 2–10 characters')
    .regex(/^[A-Z][A-Z0-9]*$/, 'Project key must start with a letter and contain only A–Z and 0–9'),
  name: z
    .string()
    .trim()
    .min(3, 'Project name must be at least 3 characters')
    .max(140, 'Project name cannot exceed 140 characters'),
  description: z.string().trim().max(2000, 'Description cannot exceed 2000 characters').default(''),
  status: z.enum(PROJECT_STATUSES).default('active'),
  leadUserId: z.string().trim().min(1, 'Select a project lead'),
  targetDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Target date must use YYYY-MM-DD format'),
});

export type CreateProjectInput = z.infer<typeof createProjectSchema>;

export const updateProjectSchema = createProjectSchema
  .partial()
  .extend({
    expectedVersion: z.number().int().positive().optional(),
  })
  .refine(
    (data) => Object.keys(data).filter((k) => k !== 'expectedVersion').length > 0,
    { message: 'Provide at least one field to update' },
  );

export type UpdateProjectInput = z.infer<typeof updateProjectSchema>;

export const TASK_STATUSES = ['todo', 'in_progress', 'in_review', 'done'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const createTaskSchema = z.object({
  projectId: z.string().trim().min(1, 'Select a project'),
  title: z
    .string()
    .trim()
    .min(3, 'Task title must be at least 3 characters')
    .max(180, 'Task title cannot exceed 180 characters'),
  description: z.string().trim().max(2000, 'Description cannot exceed 2000 characters').default(''),
  status: z.enum(TASK_STATUSES).default('todo'),
  priority: z.enum(TASK_PRIORITIES).default('medium'),
  assigneeId: z.string().trim().nullable().optional(),
  dueDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Due date must use YYYY-MM-DD format'),
});

export type CreateTaskInput = z.infer<typeof createTaskSchema>;

export const updateTaskSchema = z
  .object({
    title: z.string().trim().min(3).max(180).optional(),
    description: z.string().trim().max(2000).optional(),
    status: z.enum(TASK_STATUSES).optional(),
    priority: z.enum(TASK_PRIORITIES).optional(),
    assigneeId: z.string().trim().nullable().optional(),
    dueDate: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Due date must use YYYY-MM-DD format')
      .optional(),
    expectedVersion: z.number().int().positive().optional(),
  })
  .refine(
    (data) => Object.keys(data).filter((k) => k !== 'expectedVersion').length > 0,
    {
      message: 'Provide at least one task field to update',
    },
  );

export type UpdateTaskInput = z.infer<typeof updateTaskSchema>;

export const createTeamSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Team name must be at least 2 characters')
    .max(100, 'Team name cannot exceed 100 characters'),
  description: z.string().trim().max(500, 'Description cannot exceed 500 characters').default(''),
  leadUserId: z.string().trim().nullable().optional(),
});

export type CreateTeamInput = z.infer<typeof createTeamSchema>;

export const addTeamMemberSchema = z.object({
  userId: z.string().trim().min(1, 'Select a team member'),
});

export type AddTeamMemberInput = z.infer<typeof addTeamMemberSchema>;

export const MILESTONE_STATUSES = ['open', 'in_progress', 'completed'] as const;
export type MilestoneStatus = (typeof MILESTONE_STATUSES)[number];

export const createMilestoneSchema = z.object({
  title: z
    .string()
    .trim()
    .min(3, 'Milestone title must be at least 3 characters')
    .max(140, 'Milestone title cannot exceed 140 characters'),
  description: z.string().trim().max(1000, 'Description cannot exceed 1000 characters').default(''),
  dueDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Due date must use YYYY-MM-DD format'),
  status: z.enum(MILESTONE_STATUSES).default('open'),
});

export type CreateMilestoneInput = z.infer<typeof createMilestoneSchema>;

export const updateMilestoneSchema = createMilestoneSchema.partial().refine(
  (data) => Object.keys(data).length > 0,
  { message: 'Provide at least one milestone field to update' },
);

export type UpdateMilestoneInput = z.infer<typeof updateMilestoneSchema>;

export const createCommentSchema = z.object({
  body: z
    .string()
    .trim()
    .min(1, 'Comment cannot be empty')
    .max(2000, 'Comment cannot exceed 2000 characters'),
});

export type CreateCommentInput = z.infer<typeof createCommentSchema>;

export const ALLOWED_ATTACHMENT_MIME_TYPES = [
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'text/plain',
  'text/csv',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
] as const;

export const createAttachmentSchema = z.object({
  fileName: z
    .string()
    .trim()
    .min(1, 'File name is required')
    .max(180, 'File name cannot exceed 180 characters')
    .regex(/^[a-zA-Z0-9._ -]+$/, 'File name contains unsupported characters'),
  mimeType: z.enum(ALLOWED_ATTACHMENT_MIME_TYPES, {
    errorMap: () => ({ message: 'Unsupported file type' }),
  }),
  sizeBytes: z
    .number()
    .int('File size must be an integer byte count')
    .min(1, 'File cannot be empty')
    .max(26_214_400, 'File size cannot exceed 25 MB'),
  checksumSha256: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-f0-9]{64}$/, 'checksumSha256 must be a valid 64-character hex SHA-256 digest'),
});

export type CreateAttachmentInput = z.infer<typeof createAttachmentSchema>;

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(8, 'Enter your current password').max(128),
    newPassword: z
      .string()
      .min(8, 'New password must be at least 8 characters')
      .max(128)
      .regex(/[A-Z]/, 'New password must include at least one uppercase letter')
      .regex(/[0-9]/, 'New password must include at least one number'),
  })
  .refine((data) => data.currentPassword !== data.newPassword, {
    message: 'New password must be different from your current password',
    path: ['newPassword'],
  });

export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export const JOB_TYPES = [
  'notification.dispatch',
  'reminder.overdue',
  'analytics.snapshot',
  'webhook.deliver',
  'email.send',
] as const;
export type BackgroundJobType = (typeof JOB_TYPES)[number];

export const enqueueJobSchema = z.object({
  jobType: z.enum(JOB_TYPES),
  payload: z.record(z.unknown()).default({}),
  idempotencyKey: z.string().trim().min(3).max(120).optional(),
  maxAttempts: z.number().int().min(1).max(10).default(3),
  simulateFailure: z.boolean().optional(),
});

export type EnqueueJobInput = z.infer<typeof enqueueJobSchema>;

export const sendEmailSchema = z.object({
  recipientEmail: z.string().trim().email('Enter a valid recipient email'),
  subject: z.string().trim().min(3, 'Subject must be at least 3 characters').max(140),
  message: z.string().trim().min(5, 'Message must be at least 5 characters').max(2000),
});

export type SendEmailInput = z.infer<typeof sendEmailSchema>;

export const registerWebhookSchema = z.object({
  targetUrl: z
    .string()
    .trim()
    .url('Enter a valid HTTPS or HTTP webhook URL')
    .max(300),
  eventTypes: z
    .array(z.string().trim().min(2).max(60))
    .min(1, 'Select at least one event type')
    .default(['task.updated', 'project.updated']),
});

export type RegisterWebhookInput = z.infer<typeof registerWebhookSchema>;

export const checkoutSubscriptionSchema = z.object({
  plan: z.enum(['starter', 'growth', 'enterprise']),
});

export type CheckoutSubscriptionInput = z.infer<typeof checkoutSubscriptionSchema>;

export const presignStorageSchema = z.object({
  taskId: z.string().trim().min(1, 'Task ID is required'),
  fileName: z
    .string()
    .trim()
    .min(1, 'File name is required')
    .max(180)
    .regex(/^[a-zA-Z0-9._ -]+$/, 'File name contains unsupported characters'),
  mimeType: z.enum(ALLOWED_ATTACHMENT_MIME_TYPES),
});

export type PresignStorageInput = z.infer<typeof presignStorageSchema>;


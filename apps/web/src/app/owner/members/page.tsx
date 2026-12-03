import type { InvitationDto, MemberDto } from '@worksphere/shared';
import { requireServerRole } from '@/lib/auth-guard';
import { serverFetch } from '@/lib/server-api';
import { OwnerMembersClient } from '@/components/workspaces/OwnerMembersClient';

export default async function OwnerMembersPage() {
  const user = await requireServerRole(['organization_owner']);
  const [members, invitations] = await Promise.all([
    serverFetch<MemberDto[]>('/org/members'),
    serverFetch<InvitationDto[]>('/org/invitations'),
  ]);

  return (
    <OwnerMembersClient
      initialMembers={members}
      initialInvitations={invitations}
      currentUserId={user.id}
    />
  );
}

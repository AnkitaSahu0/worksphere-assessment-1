'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, UserPlus } from 'lucide-react';
import {
  ORG_INVITABLE_ROLES,
  ROLE_LABELS,
  type InvitationDto,
  type MemberDto,
  type OrgInvitableRole,
} from '@worksphere/shared';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import { Modal } from '@/components/ui/Modal';
import { FormAlert } from '@/components/ui/FormPrimitives';
import { RoleBadge } from '@/components/ui/StatusBadge';
import { InviteMemberForm } from '@/components/forms/InviteMemberForm';

export function OwnerMembersClient({
  initialMembers,
  initialInvitations,
  currentUserId,
}: {
  initialMembers: MemberDto[];
  initialInvitations: InvitationDto[];
  currentUserId: string;
}) {
  const queryClient = useQueryClient();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);

  const membersQuery = useQuery({
    queryKey: ['org', 'members'],
    queryFn: () => apiRequest<MemberDto[]>('/org/members'),
    initialData: initialMembers,
  });

  const invitationsQuery = useQuery({
    queryKey: ['org', 'invitations'],
    queryFn: () => apiRequest<InvitationDto[]>('/org/invitations'),
    initialData: initialInvitations,
  });

  const roleMutation = useMutation({
    mutationFn: ({ memberId, role }: { memberId: string; role: OrgInvitableRole }) =>
      apiRequest<MemberDto>(`/org/members/${memberId}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      }),
    onSuccess: (updated) => {
      setBannerError(null);
      setBannerSuccess(`Updated role for ${updated.fullName} to ${ROLE_LABELS[updated.role]}.`);
      queryClient.invalidateQueries({ queryKey: ['org', 'members'] });
    },
    onError: (err) => {
      setBannerSuccess(null);
      setBannerError(err instanceof ApiClientError ? err.message : 'Unable to update role');
    },
  });

  const revokeMutation = useMutation({
    mutationFn: (invitationId: string) =>
      apiRequest<{ revoked: boolean }>(`/org/invitations/${invitationId}`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      setBannerError(null);
      setBannerSuccess('Invitation revoked.');
      queryClient.invalidateQueries({ queryKey: ['org', 'invitations'] });
    },
    onError: (err) => {
      setBannerSuccess(null);
      setBannerError(err instanceof ApiClientError ? err.message : 'Unable to revoke invitation');
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Team &amp; Invitations
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Manage team member roles and send or cancel invitations for your organization.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setInviteOpen(true)}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-blue-700"
        >
          <UserPlus className="h-4 w-4" aria-hidden="true" />
          <span>Invite member</span>
        </button>
      </div>

      {bannerError && <FormAlert tone="error" message={bannerError} />}
      {bannerSuccess && <FormAlert tone="success" message={bannerSuccess} />}

      <section aria-labelledby="members-heading" className="rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 id="members-heading" className="text-sm font-semibold text-slate-900">
            Active Organization Members ({membersQuery.data.length})
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th scope="col" className="px-5 py-3">
                  Member
                </th>
                <th scope="col" className="px-5 py-3">
                  Title
                </th>
                <th scope="col" className="px-5 py-3">
                  Current Role
                </th>
                <th scope="col" className="px-5 py-3 text-right">
                  Change Role
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 bg-white">
              {membersQuery.data.map((member) => (
                <tr key={member.id} className="hover:bg-slate-50/70">
                  <td className="px-5 py-3.5">
                    <p className="font-medium text-slate-900">
                      {member.fullName}
                      {member.id === currentUserId && (
                        <span className="ml-2 text-xs font-normal text-slate-500">(You)</span>
                      )}
                    </p>
                    <p className="text-xs text-slate-500">{member.email}</p>
                  </td>
                  <td className="px-5 py-3.5 text-slate-600">{member.jobTitle || '—'}</td>
                  <td className="px-5 py-3.5">
                    <RoleBadge role={member.role} />
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    <select
                      aria-label={`Role for ${member.fullName}`}
                      value={member.role}
                      disabled={member.id === currentUserId || roleMutation.isPending}
                      onChange={(e) =>
                        roleMutation.mutate({
                          memberId: member.id,
                          role: e.target.value as OrgInvitableRole,
                        })
                      }
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 disabled:cursor-not-allowed disabled:bg-slate-100"
                    >
                      {ORG_INVITABLE_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {ROLE_LABELS[r]}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section
        aria-labelledby="invitations-heading"
        className="rounded-xl border border-slate-200 bg-white"
      >
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 id="invitations-heading" className="text-sm font-semibold text-slate-900">
            Invitations ({invitationsQuery.data.length})
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th scope="col" className="px-5 py-3">
                  Invitee
                </th>
                <th scope="col" className="px-5 py-3">
                  Role
                </th>
                <th scope="col" className="px-5 py-3">
                  Invited By
                </th>
                <th scope="col" className="px-5 py-3">
                  Status
                </th>
                <th scope="col" className="px-5 py-3 text-right">
                  Action
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 bg-white">
              {invitationsQuery.data.map((inv) => (
                <tr key={inv.id} className="hover:bg-slate-50/70">
                  <td className="px-5 py-3.5">
                    <p className="font-medium text-slate-900">{inv.fullName}</p>
                    <p className="text-xs text-slate-500">{inv.email}</p>
                  </td>
                  <td className="px-5 py-3.5">
                    <RoleBadge role={inv.role} />
                  </td>
                  <td className="px-5 py-3.5 text-slate-600">{inv.invitedByName}</td>
                  <td className="px-5 py-3.5">
                    <span
                      className={`inline-flex rounded-md border px-2 py-0.5 text-xs font-medium capitalize ${
                        inv.status === 'pending'
                          ? 'border-amber-200 bg-amber-50 text-amber-800'
                          : inv.status === 'revoked'
                            ? 'border-slate-200 bg-slate-100 text-slate-600'
                            : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      }`}
                    >
                      {inv.status}
                    </span>
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    {inv.status === 'pending' ? (
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            const url = `${window.location.origin}/accept-invite?id=${encodeURIComponent(inv.id)}&email=${encodeURIComponent(inv.email)}`;
                            await navigator.clipboard?.writeText(url);
                            setBannerError(null);
                            setBannerSuccess(`Copied invite link for ${inv.email} (Code: ${inv.id}).`);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <Copy className="h-3 w-3" aria-hidden="true" />
                          <span>Copy link</span>
                        </button>
                        <button
                          type="button"
                          disabled={revokeMutation.isPending}
                          onClick={() => revokeMutation.mutate(inv.id)}
                          className="rounded-lg border border-rose-200 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                        >
                          Revoke
                        </button>
                      </div>
                    ) : (
                      <span className="text-xs text-slate-400">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <Modal
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title="Invite organization member"
        description="Send a role-assigned workspace invitation."
      >
        <InviteMemberForm
          onSuccess={(inv) => {
            setInviteOpen(false);
            setBannerError(null);
            setBannerSuccess(`Invitation created for ${inv.email}.`);
            queryClient.invalidateQueries({ queryKey: ['org', 'invitations'] });
          }}
        />
      </Modal>
    </div>
  );
}

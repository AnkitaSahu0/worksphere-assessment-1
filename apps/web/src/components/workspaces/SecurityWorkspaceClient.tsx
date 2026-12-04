'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { KeyRound, Laptop, LogOut, ShieldCheck, Trash2 } from 'lucide-react';
import {
  changePasswordSchema,
  ROLE_LABELS,
  type AuthSessionDto,
  type AuthUser,
  type ChangePasswordInput,
} from '@worksphere/shared';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import {
  FormAlert,
  FormField,
  inputClassName,
  inputErrorClassName,
  SubmitButton,
} from '@/components/ui/FormPrimitives';

export function SecurityWorkspaceClient({
  user,
  initialSessions,
}: {
  user: AuthUser;
  initialSessions: AuthSessionDto[];
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);

  const sessionsQuery = useQuery({
    queryKey: ['auth', 'sessions'],
    queryFn: () => apiRequest<AuthSessionDto[]>('/auth/sessions'),
    initialData: initialSessions,
    staleTime: 15_000,
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ChangePasswordInput>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { currentPassword: '', newPassword: '' },
  });

  async function onChangePassword(values: ChangePasswordInput) {
    setBannerError(null);
    setBannerSuccess(null);
    try {
      await apiRequest('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify(values),
      });
      reset();
      setBannerSuccess('Password updated and previous sessions revoked.');
      queryClient.invalidateQueries({ queryKey: ['auth', 'sessions'] });
    } catch (err) {
      setBannerError(
        err instanceof ApiClientError ? err.message : 'Unable to change password',
      );
    }
  }

  const revokeMutation = useMutation({
    mutationFn: (sessionId: string) =>
      apiRequest<{ revoked: boolean }>(`/auth/sessions/${sessionId}`, { method: 'DELETE' }),
    onSuccess: () => {
      setBannerError(null);
      setBannerSuccess('Session revoked.');
      queryClient.invalidateQueries({ queryKey: ['auth', 'sessions'] });
    },
    onError: (err) => {
      setBannerError(err instanceof ApiClientError ? err.message : 'Unable to revoke session');
    },
  });

  const logoutAllMutation = useMutation({
    mutationFn: () => apiRequest<{ loggedOutAll: boolean }>('/auth/logout-all', { method: 'POST' }),
    onSuccess: () => {
      router.push('/login');
      router.refresh();
    },
    onError: (err) => {
      setBannerError(
        err instanceof ApiClientError ? err.message : 'Unable to revoke all sessions',
      );
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Account Security &amp; Sessions
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Manage active refresh sessions, revoke tokens across devices, and update your password.
          </p>
        </div>

        <button
          type="button"
          disabled={logoutAllMutation.isPending}
          onClick={() => logoutAllMutation.mutate()}
          className="inline-flex items-center gap-2 rounded-lg border border-rose-200 bg-white px-3.5 py-2 text-sm font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50"
        >
          <LogOut className="h-4 w-4" aria-hidden="true" />
          <span>Sign out all devices</span>
        </button>
      </div>

      {bannerError && <FormAlert tone="error" message={bannerError} />}
      {bannerSuccess && <FormAlert tone="success" message={bannerSuccess} />}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-5">
          <div className="flex items-center gap-2.5 border-b border-slate-200 pb-4">
            <KeyRound className="h-4 w-4 text-blue-700" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-slate-900">Change Password</h2>
          </div>

          <form onSubmit={handleSubmit(onChangePassword)} noValidate className="mt-4 space-y-4">
            <FormField
              id="current-password"
              label="Current password"
              required
              error={errors.currentPassword?.message}
            >
              <input
                id="current-password"
                type="password"
                autoComplete="current-password"
                className={`${inputClassName} ${
                  errors.currentPassword ? inputErrorClassName : ''
                }`}
                {...register('currentPassword')}
              />
            </FormField>

            <FormField
              id="new-password"
              label="New password"
              required
              hint="Minimum 8 chars, including 1 uppercase letter and 1 number"
              error={errors.newPassword?.message}
            >
              <input
                id="new-password"
                type="password"
                autoComplete="new-password"
                className={`${inputClassName} ${errors.newPassword ? inputErrorClassName : ''}`}
                {...register('newPassword')}
              />
            </FormField>

            <SubmitButton
              pending={isSubmitting}
              label="Update password"
              pendingLabel="Updating..."
            />
          </form>

          <div className="mt-6 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 text-xs text-slate-600">
            <div className="flex items-center gap-2 font-semibold text-slate-900">
              <ShieldCheck className="h-4 w-4 text-emerald-600" aria-hidden="true" />
              <span>Active Authorization Context</span>
            </div>
            <p className="mt-1">
              Role: <span className="font-medium text-slate-900">{ROLE_LABELS[user.role]}</span>
            </p>
            <p className="mt-0.5">
              Organization:{' '}
              <span className="font-medium text-slate-900">
                {user.organizationName ?? 'Platform Global'}
              </span>
            </p>
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white lg:col-span-7">
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 className="text-sm font-semibold text-slate-900">
              Active Sessions ({sessionsQuery.data.length})
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Each session tracks a rotating refresh token family. Revoking a session blocks future
              refreshes on that device.
            </p>
          </div>

          <div className="divide-y divide-slate-200">
            {sessionsQuery.data.length === 0 ? (
              <p className="px-5 py-8 text-center text-sm text-slate-500">
                No active refresh sessions found.
              </p>
            ) : (
              sessionsQuery.data.map((s) => (
                <div key={s.id} className="flex items-center justify-between gap-3 px-5 py-4">
                  <div className="flex min-w-0 items-start gap-3">
                    <Laptop className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate text-xs font-semibold text-slate-900">
                          {s.userAgent}
                        </p>
                        {s.isCurrent && (
                          <span className="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                            Current session
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                        IP: {s.ipAddress} · Issued {new Date(s.createdAt).toLocaleString()}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={revokeMutation.isPending}
                    onClick={() => revokeMutation.mutate(s.id)}
                    aria-label="Revoke session"
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

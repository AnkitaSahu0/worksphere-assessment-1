'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Activity,
  Bell,
  Calendar,
  CreditCard,
  Download,
  Mail,
  Play,
  RefreshCw,
  RotateCcw,
  Trash2,
  Webhook,
} from 'lucide-react';
import {
  hasPermission,
  ROLE_HOME_ROUTE,
  type AnalyticsSummaryDto,
  type AuthUser,
  type BackgroundJobDto,
  type NotificationDto,
  type OrganizationPlan,
  type OutboundEmailDto,
  type SubscriptionDto,
  type WebhookEndpointDto,
  type WebhookEventDto,
} from '@worksphere/shared';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import { FormAlert } from '@/components/ui/FormPrimitives';

type TabKey = 'analytics' | 'queues' | 'integrations';

export function OperationsWorkspaceClient({
  user,
  initialAnalytics,
  initialJobs,
  initialNotifications,
  initialIntegrations,
}: {
  user: AuthUser;
  initialAnalytics: AnalyticsSummaryDto;
  initialJobs: BackgroundJobDto[];
  initialNotifications: NotificationDto[];
  initialIntegrations: {
    subscription: SubscriptionDto | null;
    emails: OutboundEmailDto[];
    webhooks: WebhookEndpointDto[];
    webhookEvents: WebhookEventDto[];
  } | null;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<TabKey>('analytics');
  const [analytics, setAnalytics] = useState(initialAnalytics);
  const [jobs, setJobs] = useState(initialJobs);
  const [notifications, setNotifications] = useState(initialNotifications);
  const [integrations, setIntegrations] = useState(initialIntegrations);

  const [banner, setBanner] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Email form
  const [recipientEmail, setRecipientEmail] = useState('member@bharatcloud.in');
  const [emailSubject, setEmailSubject] = useState('Sprint Delivery Update');
  const [emailMessage, setEmailMessage] = useState(
    'Please check your assigned tasks and upcoming sprint milestones.',
  );

  // Webhook form
  const [webhookUrl, setWebhookUrl] = useState('https://hooks.bharatcloud.in/worksphere');
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);

  const canManageJobs = hasPermission(user.role, 'org:jobs:write');
  const canManageIntegrations = hasPermission(user.role, 'org:integrations:write');
  const canViewIntegrations = hasPermission(user.role, 'org:integrations:read');

  async function refreshAll() {
    setErrorMsg(null);
    try {
      const [nextAnalytics, nextJobs, nextNotifs] = await Promise.all([
        apiRequest<AnalyticsSummaryDto>('/analytics/summary'),
        apiRequest<BackgroundJobDto[]>('/jobs'),
        apiRequest<NotificationDto[]>('/jobs/notifications'),
      ]);
      setAnalytics(nextAnalytics);
      setJobs(nextJobs);
      setNotifications(nextNotifs);
      if (canViewIntegrations) {
        const nextInt = await apiRequest<{
          subscription: SubscriptionDto | null;
          emails: OutboundEmailDto[];
          webhooks: WebhookEndpointDto[];
          webhookEvents: WebhookEventDto[];
        }>('/integrations/overview');
        setIntegrations(nextInt);
      }
      router.refresh();
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Unable to refresh operations data');
    }
  }

  async function handleEnqueueJob(
    jobType: 'reminder.overdue' | 'analytics.snapshot' | 'notification.dispatch',
    simulateFailure = false,
  ) {
    setBusy(true);
    setErrorMsg(null);
    setBanner(null);
    try {
      await apiRequest('/jobs', {
        method: 'POST',
        body: JSON.stringify({
          jobType,
          maxAttempts: simulateFailure ? 1 : 3,
          simulateFailure,
          payload:
            jobType === 'notification.dispatch'
              ? {
                  title: 'Delivery Check-in',
                  message: 'Team status check triggered from Operations console.',
                }
              : {},
        }),
      });
      await apiRequest('/jobs/process', { method: 'POST' });
      await refreshAll();
      setBanner(
        simulateFailure
          ? 'Simulated job failed and was routed cleanly to Dead-Letter Queue.'
          : `Queued and processed ${jobType} background job.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Job operation failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleProcessQueue() {
    setBusy(true);
    setErrorMsg(null);
    setBanner(null);
    try {
      const res = await apiRequest<{
        processed: number;
        completed: number;
        retried: number;
        deadLettered: number;
      }>('/jobs/process', { method: 'POST' });
      await refreshAll();
      setBanner(
        `Processed ${res.processed} job(s): ${res.completed} completed, ${res.retried} scheduled for retry, ${res.deadLettered} dead-lettered.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Unable to process queue');
    } finally {
      setBusy(false);
    }
  }

  async function handleRetryJob(jobId: string) {
    setBusy(true);
    setErrorMsg(null);
    try {
      await apiRequest(`/jobs/${jobId}/retry`, { method: 'POST' });
      await refreshAll();
      setBanner(`Re-queued dead-letter job ${jobId} to pending.`);
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Unable to retry job');
    } finally {
      setBusy(false);
    }
  }

  async function handleMarkNotifRead(notificationId: string) {
    try {
      const updated = await apiRequest<NotificationDto>(
        `/jobs/notifications/${notificationId}/read`,
        { method: 'POST' },
      );
      setNotifications((prev) => prev.map((n) => (n.id === updated.id ? updated : n)));
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Unable to update notification');
    }
  }

  async function handleSendEmail(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setBanner(null);
    try {
      await apiRequest('/integrations/emails', {
        method: 'POST',
        body: JSON.stringify({
          recipientEmail,
          subject: emailSubject,
          message: emailMessage,
        }),
      });
      await refreshAll();
      setBanner(`Transactional email dispatched to ${recipientEmail}.`);
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Failed to send email');
    } finally {
      setBusy(false);
    }
  }

  async function handleAddWebhook(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setRevealedSecret(null);
    try {
      const res = await apiRequest<{ endpoint: WebhookEndpointDto; signingSecret: string }>(
        '/integrations/webhooks',
        {
          method: 'POST',
          body: JSON.stringify({
            targetUrl: webhookUrl,
            eventTypes: ['task.updated', 'project.updated', 'subscription.updated'],
          }),
        },
      );
      setRevealedSecret(res.signingSecret);
      await refreshAll();
      setBanner('Webhook registered. Copy the signing secret now — it will not be shown again.');
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Failed to register webhook');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteWebhook(endpointId: string) {
    setBusy(true);
    setErrorMsg(null);
    try {
      await apiRequest(`/integrations/webhooks/${endpointId}`, { method: 'DELETE' });
      await refreshAll();
      setBanner('Webhook endpoint removed.');
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Failed to remove webhook');
    } finally {
      setBusy(false);
    }
  }

  async function handlePlanUpgrade(plan: OrganizationPlan) {
    setBusy(true);
    setErrorMsg(null);
    setBanner(null);
    try {
      const res = await apiRequest<{ webhookEventId: string; plan: OrganizationPlan }>(
        '/integrations/billing/checkout',
        {
          method: 'POST',
          body: JSON.stringify({ plan }),
        },
      );
      await refreshAll();
      setBanner(
        `Verified billing webhook (${res.webhookEventId}) updated subscription to ${plan.toUpperCase()}.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Subscription checkout failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Analytics, Queues &amp; Integrations
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Delivery health analytics, background worker queues, live SSE notifications, and third-party connectors.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={refreshAll}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Refresh
          </button>
          <Link
            href={ROLE_HOME_ROUTE[user.role]}
            className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Back to Workspace
          </Link>
        </div>
      </div>

      {banner && <FormAlert tone="success" title="Updated" message={banner} />}
      {errorMsg && <FormAlert tone="error" title="Action failed" message={errorMsg} />}

      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'analytics'}
          onClick={() => setTab('analytics')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold ${
            tab === 'analytics'
              ? 'bg-blue-700 text-white'
              : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          <Activity className="h-3.5 w-3.5" aria-hidden="true" />
          Delivery Analytics &amp; Exports
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'queues'}
          onClick={() => setTab('queues')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold ${
            tab === 'queues'
              ? 'bg-blue-700 text-white'
              : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          <Bell className="h-3.5 w-3.5" aria-hidden="true" />
          Background Jobs &amp; Notifications ({notifications.filter((n) => !n.readAt).length})
        </button>
        {canViewIntegrations && (
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'integrations'}
            onClick={() => setTab('integrations')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold ${
              tab === 'integrations'
                ? 'bg-blue-700 text-white'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Webhook className="h-3.5 w-3.5" aria-hidden="true" />
            Integrations, Calendar &amp; Billing
          </button>
        )}
      </div>

      {tab === 'analytics' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Analytics Engine ({analytics.source})
              </p>
              <p className="mt-0.5 text-sm text-slate-700">
                Export structured CSV activity logs or review project health &amp; team workload as of{' '}
                <span className="font-mono">{analytics.asOfDate}</span>.
              </p>
            </div>
            <a
              href="/api/v1/analytics/export.csv"
              download="worksphere-task-activity.csv"
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Export Activity CSV
            </a>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <p className="text-xs font-medium text-slate-500">Completion Rate</p>
              <p className="mt-1 text-2xl font-bold text-slate-900">
                {analytics.delivery.completion_rate_pct}%
              </p>
              <p className="mt-0.5 text-xs text-slate-500">
                {analytics.delivery.completed_tasks} of {analytics.delivery.total_tasks} tasks done
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <p className="text-xs font-medium text-slate-500">Overdue Backlog</p>
              <p className="mt-1 text-2xl font-bold text-rose-700">
                {analytics.delivery.overdue_tasks}
              </p>
              <p className="mt-0.5 text-xs text-slate-500">
                {analytics.delivery.overdue_ratio_pct}% of open workload
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <p className="text-xs font-medium text-slate-500">Avg Cycle Time</p>
              <p className="mt-1 text-2xl font-bold text-slate-900">
                {analytics.cycleTime.avg_cycle_hours}h
              </p>
              <p className="mt-0.5 text-xs text-slate-500">
                Median {analytics.cycleTime.median_cycle_hours}h · P90 {analytics.cycleTime.p90_cycle_hours}h
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <p className="text-xs font-medium text-slate-500">Open Workload</p>
              <p className="mt-1 text-2xl font-bold text-slate-900">
                {analytics.delivery.open_tasks}
              </p>
              <p className="mt-0.5 text-xs text-slate-500">
                Active assignees: {analytics.workload.length}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              <h2 className="text-sm font-semibold text-slate-900">Project Health</h2>
              <div className="mt-3 overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-xs">
                  <thead>
                    <tr className="text-left text-slate-500">
                      <th className="py-2 pr-3 font-medium">Project</th>
                      <th className="py-2 pr-3 font-medium">Progress</th>
                      <th className="py-2 pr-3 font-medium">Overdue</th>
                      <th className="py-2 font-medium">Health</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {analytics.projectHealth.map((proj) => (
                      <tr key={proj.project_id}>
                        <td className="py-2 pr-3 font-medium text-slate-900">
                          <span className="mr-1.5 font-mono text-slate-500">{proj.project_key}</span>
                          {proj.name}
                        </td>
                        <td className="py-2 pr-3 text-slate-600">{proj.completion_pct}%</td>
                        <td className="py-2 pr-3 text-slate-600">{proj.overdue_tasks}</td>
                        <td className="py-2">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              proj.health_rating === 'critical'
                                ? 'bg-rose-100 text-rose-800'
                                : proj.health_rating === 'at_risk'
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {proj.health_rating.replace('_', ' ')}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              <h2 className="text-sm font-semibold text-slate-900">Team Workload Distribution</h2>
              <div className="mt-3 overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-xs">
                  <thead>
                    <tr className="text-left text-slate-500">
                      <th className="py-2 pr-3 font-medium">Assignee</th>
                      <th className="py-2 pr-3 font-medium">Open</th>
                      <th className="py-2 pr-3 font-medium">Done</th>
                      <th className="py-2 font-medium">Load</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {analytics.workload.map((member) => (
                      <tr key={member.assignee}>
                        <td className="py-2 pr-3 font-medium text-slate-900">{member.assignee}</td>
                        <td className="py-2 pr-3 text-slate-600">{member.open_tasks}</td>
                        <td className="py-2 pr-3 text-slate-600">{member.completed_tasks}</td>
                        <td className="py-2">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              member.load_level === 'overloaded'
                                ? 'bg-rose-100 text-rose-800'
                                : member.load_level === 'high'
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {member.load_level}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </div>
      )}

      {tab === 'queues' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">Background Job Queue &amp; DLQ</h2>
              {canManageJobs && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleEnqueueJob('reminder.overdue', false)}
                    className="rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
                  >
                    Scan Overdue Reminders
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleProcessQueue}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Play className="h-3 w-3" aria-hidden="true" />
                    Process Pending
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleEnqueueJob('analytics.snapshot', true)}
                    className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100"
                  >
                    Test DLQ Failure
                  </button>
                </div>
              )}
            </div>

            {jobs.length === 0 ? (
              <p className="text-xs text-slate-500">No background jobs recorded yet.</p>
            ) : (
              <div className="space-y-2">
                {jobs.map((job) => (
                  <div
                    key={job.id}
                    className="flex flex-col justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3 sm:flex-row sm:items-center"
                  >
                    <div>
                      <p className="text-xs font-semibold text-slate-900">
                        {job.jobType}{' '}
                        <span
                          className={`ml-1 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                            job.status === 'dead_letter'
                              ? 'bg-rose-100 text-rose-800'
                              : job.status === 'completed'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-blue-100 text-blue-800'
                          }`}
                        >
                          {job.status}
                        </span>
                      </p>
                      <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                        {job.id} · attempts {job.attempts}/{job.maxAttempts}
                      </p>
                      {job.lastError && (
                        <p className="mt-1 text-[11px] text-rose-700">{job.lastError}</p>
                      )}
                    </div>
                    {canManageJobs && job.status === 'dead_letter' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleRetryJob(job.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50"
                      >
                        <RotateCcw className="h-3 w-3" aria-hidden="true" />
                        Retry DLQ
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <h2 className="text-sm font-semibold text-slate-900">Notifications Feed</h2>
            {notifications.length === 0 ? (
              <p className="text-xs text-slate-500">No notifications yet.</p>
            ) : (
              <div className="space-y-2">
                {notifications.map((n) => (
                  <div
                    key={n.id}
                    className={`rounded-lg border p-3 ${
                      n.readAt ? 'border-slate-200 bg-white' : 'border-blue-200 bg-blue-50/50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold text-slate-900">{n.title}</p>
                        <p className="mt-0.5 text-xs text-slate-600">{n.message}</p>
                        <p className="mt-1 text-[11px] text-slate-400">
                          {new Date(n.createdAt).toLocaleString()}
                        </p>
                      </div>
                      {!n.readAt && (
                        <button
                          type="button"
                          onClick={() => handleMarkNotifRead(n.id)}
                          className="shrink-0 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Mark read
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {tab === 'integrations' && integrations && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <CreditCard className="h-4 w-4 text-blue-700" aria-hidden="true" />
                  <h2 className="text-sm font-semibold text-slate-900">
                    Subscription &amp; Sandbox Billing
                  </h2>
                </div>
                <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-semibold uppercase text-blue-800">
                  {integrations.subscription?.plan ?? 'starter'}
                </span>
              </div>
              <p className="text-xs text-slate-600">
                Provider: <span className="font-mono">{integrations.subscription?.provider ?? 'stripe-sandbox'}</span> ·
                Status: <span className="font-semibold">{integrations.subscription?.status ?? 'active'}</span>
              </p>
              {canManageIntegrations && (
                <div className="flex flex-wrap gap-2">
                  {(['starter', 'growth', 'enterprise'] as const).map((plan) => (
                    <button
                      key={plan}
                      type="button"
                      disabled={busy || integrations.subscription?.plan === plan}
                      onClick={() => handlePlanUpgrade(plan)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold capitalize ${
                        integrations.subscription?.plan === plan
                          ? 'bg-slate-900 text-white'
                          : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {integrations.subscription?.plan === plan ? `Current: ${plan}` : `Switch to ${plan}`}
                    </button>
                  ))}
                </div>
              )}

              <div className="border-t border-slate-200 pt-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Calendar className="h-4 w-4 text-slate-600" aria-hidden="true" />
                    <h3 className="text-xs font-semibold text-slate-900">Calendar Feed (.ics)</h3>
                  </div>
                  <a
                    href="/api/v1/integrations/calendar.ics"
                    download="worksphere-schedule.ics"
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Download iCal (.ics)
                  </a>
                </div>
              </div>
            </section>

            <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex items-center gap-2">
                <Mail className="h-4 w-4 text-blue-700" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-slate-900">Email Provider Outbox</h2>
              </div>
              {canManageIntegrations && (
                <form onSubmit={handleSendEmail} className="space-y-2.5">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <input
                      type="email"
                      value={recipientEmail}
                      onChange={(e) => setRecipientEmail(e.target.value)}
                      placeholder="Recipient email"
                      required
                      className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                    />
                    <input
                      type="text"
                      value={emailSubject}
                      onChange={(e) => setEmailSubject(e.target.value)}
                      placeholder="Subject"
                      required
                      className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                    />
                  </div>
                  <textarea
                    rows={2}
                    value={emailMessage}
                    onChange={(e) => setEmailMessage(e.target.value)}
                    required
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
                  >
                    Send Email
                  </button>
                </form>
              )}
              <div className="max-h-40 space-y-1.5 overflow-y-auto pt-1">
                {integrations.emails.map((eml) => (
                  <div
                    key={eml.id}
                    className="rounded border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs"
                  >
                    <p className="font-medium text-slate-900">
                      {eml.subject} → {eml.recipientEmail}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {eml.provider} · {eml.status} · {eml.providerMessageId}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          </div>

          <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <h2 className="text-sm font-semibold text-slate-900">
              Outbound Webhooks &amp; Verified Inbound Events
            </h2>
            {canManageIntegrations && (
              <form onSubmit={handleAddWebhook} className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="url"
                  value={webhookUrl}
                  onChange={(e) => setWebhookUrl(e.target.value)}
                  placeholder="https://hooks.example.com/worksphere"
                  required
                  className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                >
                  Register Webhook
                </button>
              </form>
            )}
            {revealedSecret && (
              <FormAlert
                tone="success"
                title="Signing secret (copy now)"
                message={revealedSecret}
              />
            )}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="space-y-2">
                <p className="text-xs font-medium text-slate-500">Registered Endpoints</p>
                {integrations.webhooks.map((wh) => (
                  <div
                    key={wh.id}
                    className="flex items-center justify-between gap-2 rounded border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-mono text-slate-900">{wh.targetUrl}</p>
                      <p className="text-[11px] text-slate-500">
                        Secret ••••{wh.secretLast4} · {wh.eventTypes.join(', ')}
                      </p>
                    </div>
                    {canManageIntegrations && (
                      <button
                        type="button"
                        onClick={() => handleDeleteWebhook(wh.id)}
                        className="rounded p-1 text-rose-700 hover:bg-rose-50"
                        aria-label={`Delete webhook ${wh.targetUrl}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <div className="space-y-2">
                <p className="text-xs font-medium text-slate-500">Processed Inbound Webhook Events</p>
                {integrations.webhookEvents.length === 0 ? (
                  <p className="text-xs text-slate-500">No inbound webhook events processed yet.</p>
                ) : (
                  integrations.webhookEvents.map((ev) => (
                    <div
                      key={`${ev.provider}:${ev.eventId}`}
                      className="rounded border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                    >
                      <p className="font-mono text-slate-900">
                        {ev.eventType} ({ev.eventId})
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {ev.provider} · {ev.status}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

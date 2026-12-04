'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Paperclip, Trash2 } from 'lucide-react';
import {
  ALLOWED_ATTACHMENT_MIME_TYPES,
  ROLE_LABELS,
  type AttachmentDto,
  type CommentDto,
  type TaskDto,
} from '@worksphere/shared';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import { Modal } from '@/components/ui/Modal';
import { FormAlert, inputClassName, SubmitButton } from '@/components/ui/FormPrimitives';

async function computeSha256Hex(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function TaskCommentsModal({
  task,
  onClose,
  canPost = true,
}: {
  task: TaskDto | null;
  onClose: () => void;
  canPost?: boolean;
}) {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<'comments' | 'attachments'>('comments');
  const [body, setBody] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const commentsQuery = useQuery({
    queryKey: ['task-comments', task?.id],
    queryFn: () => apiRequest<CommentDto[]>(`/tasks/${task!.id}/comments`),
    enabled: Boolean(task),
  });

  const attachmentsQuery = useQuery({
    queryKey: ['task-attachments', task?.id],
    queryFn: () => apiRequest<AttachmentDto[]>(`/tasks/${task!.id}/attachments`),
    enabled: Boolean(task),
  });

  const postMutation = useMutation({
    mutationFn: (commentBody: string) =>
      apiRequest<CommentDto>(`/tasks/${task!.id}/comments`, {
        method: 'POST',
        headers: { 'Idempotency-Key': crypto.randomUUID() },
        body: JSON.stringify({ body: commentBody }),
      }),
    onSuccess: () => {
      setBody('');
      setError(null);
      queryClient.invalidateQueries({ queryKey: ['task-comments', task?.id] });
      queryClient.invalidateQueries({ queryKey: ['activity'] });
    },
    onError: (err) => {
      setError(err instanceof ApiClientError ? err.message : 'Unable to post comment');
    },
  });

  const deleteCommentMutation = useMutation({
    mutationFn: (commentId: string) =>
      apiRequest<{ deleted: boolean }>(`/comments/${commentId}`, { method: 'DELETE' }),
    onSuccess: () => {
      setError(null);
      queryClient.invalidateQueries({ queryKey: ['task-comments', task?.id] });
    },
    onError: (err) => {
      setError(err instanceof ApiClientError ? err.message : 'Unable to delete comment');
    },
  });

  const deleteAttachmentMutation = useMutation({
    mutationFn: (attachmentId: string) =>
      apiRequest<{ deleted: boolean }>(`/attachments/${attachmentId}`, { method: 'DELETE' }),
    onSuccess: () => {
      setError(null);
      queryClient.invalidateQueries({ queryKey: ['task-attachments', task?.id] });
      queryClient.invalidateQueries({ queryKey: ['activity'] });
    },
    onError: (err) => {
      setError(err instanceof ApiClientError ? err.message : 'Unable to remove attachment');
    },
  });

  async function handleFileSelect(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !task) return;

    setError(null);
    const mimeType = file.type || 'text/plain';
    if (!ALLOWED_ATTACHMENT_MIME_TYPES.includes(mimeType as (typeof ALLOWED_ATTACHMENT_MIME_TYPES)[number])) {
      setError(`Unsupported file type (${mimeType}). Use PDF, PNG, JPEG, WEBP, TXT, CSV, DOCX, or XLSX.`);
      return;
    }

    setUploading(true);
    try {
      const checksumSha256 = await computeSha256Hex(file);
      await apiRequest<AttachmentDto>(`/tasks/${task.id}/attachments`, {
        method: 'POST',
        headers: { 'Idempotency-Key': `${task.id}-${checksumSha256}` },
        body: JSON.stringify({
          fileName: file.name,
          mimeType,
          sizeBytes: file.size,
          checksumSha256,
        }),
      });
      queryClient.invalidateQueries({ queryKey: ['task-attachments', task.id] });
      queryClient.invalidateQueries({ queryKey: ['activity'] });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to register attachment');
    } finally {
      setUploading(false);
    }
  }

  if (!task) return null;

  return (
    <Modal
      open={Boolean(task)}
      onClose={onClose}
      title={`${task.projectKey} · ${task.title}`}
      description="Task discussion, files, and review notes"
    >
      <div className="space-y-4">
        <div className="flex gap-2 border-b border-slate-200 pb-2">
          <button
            type="button"
            onClick={() => {
              setError(null);
              setActiveTab('comments');
            }}
            className={`rounded-md px-3 py-1 text-xs font-semibold ${
              activeTab === 'comments'
                ? 'bg-blue-50 text-blue-800'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            Comments ({commentsQuery.data?.length ?? 0})
          </button>
          <button
            type="button"
            onClick={() => {
              setError(null);
              setActiveTab('attachments');
            }}
            className={`rounded-md px-3 py-1 text-xs font-semibold ${
              activeTab === 'attachments'
                ? 'bg-blue-50 text-blue-800'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            Attachments ({attachmentsQuery.data?.length ?? 0})
          </button>
        </div>

        {error && <FormAlert tone="error" message={error} />}

        {activeTab === 'comments' ? (
          <>
            <div className="max-h-60 space-y-2.5 overflow-y-auto pr-1">
              {commentsQuery.isLoading ? (
                <p className="text-xs text-slate-500">Loading comments...</p>
              ) : (commentsQuery.data?.length ?? 0) === 0 ? (
                <p className="rounded-lg border border-dashed border-slate-200 px-3 py-5 text-center text-xs text-slate-500">
                  No comments yet. Start the discussion below.
                </p>
              ) : (
                commentsQuery.data?.map((c) => (
                  <div key={c.id} className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold text-slate-900">
                          {c.authorName}{' '}
                          <span className="font-normal text-slate-500">
                            · {ROLE_LABELS[c.authorRole]}
                          </span>
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {new Date(c.createdAt).toLocaleString()}
                        </p>
                      </div>
                      {canPost && (
                        <button
                          type="button"
                          onClick={() => deleteCommentMutation.mutate(c.id)}
                          aria-label="Delete comment"
                          className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                    <p className="mt-2 text-sm text-slate-700">{c.body}</p>
                  </div>
                ))
              )}
            </div>

            {canPost && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!body.trim()) {
                    setError('Enter a comment before posting.');
                    return;
                  }
                  postMutation.mutate(body.trim());
                }}
                className="space-y-2 border-t border-slate-200 pt-3"
              >
                <label htmlFor="comment-body" className="block text-xs font-medium text-slate-700">
                  Add a comment
                </label>
                <textarea
                  id="comment-body"
                  rows={2}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder="Share a status update or question..."
                  className={inputClassName}
                />
                <div className="flex justify-end">
                  <SubmitButton
                    pending={postMutation.isPending}
                    label="Post comment"
                    pendingLabel="Posting..."
                  />
                </div>
              </form>
            )}
          </>
        ) : (
          <div className="space-y-4">
            <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
              {attachmentsQuery.isLoading ? (
                <p className="text-xs text-slate-500">Loading attachments...</p>
              ) : (attachmentsQuery.data?.length ?? 0) === 0 ? (
                <p className="rounded-lg border border-dashed border-slate-200 px-3 py-5 text-center text-xs text-slate-500">
                  No files attached to this task yet.
                </p>
              ) : (
                attachmentsQuery.data?.map((att) => (
                  <div
                    key={att.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Paperclip className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-slate-900">
                          {att.fileName}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {formatBytes(att.sizeBytes)} · Uploaded by {att.uploadedByName}
                        </p>
                      </div>
                    </div>
                    {canPost && (
                      <button
                        type="button"
                        onClick={() => deleteAttachmentMutation.mutate(att.id)}
                        aria-label={`Remove ${att.fileName}`}
                        className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>

            {canPost && (
              <div className="border-t border-slate-200 pt-3">
                <label
                  htmlFor="task-attachment-input"
                  className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Paperclip className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{uploading ? 'Attaching file...' : 'Attach file (PDF, image, CSV, doc)'}</span>
                </label>
                <input
                  id="task-attachment-input"
                  type="file"
                  disabled={uploading}
                  onChange={handleFileSelect}
                  className="sr-only"
                />
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}

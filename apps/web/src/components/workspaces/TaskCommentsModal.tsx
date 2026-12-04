'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { ROLE_LABELS, type CommentDto, type TaskDto } from '@worksphere/shared';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import { Modal } from '@/components/ui/Modal';
import { FormAlert, inputClassName, SubmitButton } from '@/components/ui/FormPrimitives';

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
  const [body, setBody] = useState('');
  const [error, setError] = useState<string | null>(null);

  const commentsQuery = useQuery({
    queryKey: ['task-comments', task?.id],
    queryFn: () => apiRequest<CommentDto[]>(`/tasks/${task!.id}/comments`),
    enabled: Boolean(task),
  });

  const postMutation = useMutation({
    mutationFn: (commentBody: string) =>
      apiRequest<CommentDto>(`/tasks/${task!.id}/comments`, {
        method: 'POST',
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

  const deleteMutation = useMutation({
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

  if (!task) return null;

  return (
    <Modal
      open={Boolean(task)}
      onClose={onClose}
      title={`${task.projectKey} · ${task.title}`}
      description="Task discussion and review notes"
    >
      <div className="space-y-4">
        {error && <FormAlert tone="error" message={error} />}

        <div className="max-h-64 space-y-2.5 overflow-y-auto pr-1">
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
                      onClick={() => deleteMutation.mutate(c.id)}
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
      </div>
    </Modal>
  );
}

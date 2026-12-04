import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { CornerUpLeft, Pencil, SendHorizonal, Trash2, X } from 'lucide-react';
import type { RoomComment } from '../../api/rooms';
import { Button } from '../ui/button';
import { Textarea } from '../ui/textarea';
import PersonAvatar from '../PersonAvatar';

/** "just now", "5 min ago", "2 h ago", "3 d ago", then a date. */
export function timeAgo(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`;
  if (s < 86_400) return `${Math.round(s / 3600)} h ago`;
  if (s < 7 * 86_400) return `${Math.round(s / 86_400)} d ago`;
  return new Date(iso).toLocaleDateString();
}

/** A message box: Enter sends, Shift+Enter adds a line. */
export function Composer({
  onSend,
  placeholder = 'Write a message…',
  replyingTo,
  onCancelReply,
  autoFocus,
  extra,
  busy
}: {
  onSend: (body: string) => Promise<unknown> | void;
  placeholder?: string;
  replyingTo?: RoomComment | null;
  onCancelReply?: () => void;
  autoFocus?: boolean;
  /** Extra controls shown beside the send button (e.g. attach-to-page). */
  extra?: React.ReactNode;
  busy?: boolean;
}) {
  const [body, setBody] = useState('');
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (replyingTo) ref.current?.focus();
  }, [replyingTo]);

  const send = async () => {
    const text = body.trim();
    if (!text || busy) return;
    setBody('');
    try {
      await onSend(text);
    } catch {
      setBody(text); // keep what they typed if it failed
    }
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    }
  };

  return (
    <div className="flex flex-col gap-2">
      {replyingTo && (
        <div className="flex items-start gap-2 rounded-lg bg-muted px-3 py-2 text-xs">
          <CornerUpLeft className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
          <div className="min-w-0 flex-1">
            <span className="font-medium">Replying to {replyingTo.authorName}</span>
            <p className="m-0 truncate text-muted-foreground">{replyingTo.deleted ? 'Deleted comment' : replyingTo.body}</p>
          </div>
          <button type="button" aria-label="Cancel reply" onClick={onCancelReply} className="rounded p-0.5 text-muted-foreground hover:text-foreground">
            <X className="size-3.5" />
          </button>
        </div>
      )}
      <div className="flex items-end gap-2">
        <Textarea
          ref={ref}
          value={body}
          onChange={e => setBody(e.target.value)}
          onKeyDown={onKey}
          placeholder={placeholder}
          rows={2}
          maxLength={4000}
          autoFocus={autoFocus}
          aria-label={placeholder}
          className="min-h-14 resize-none"
        />
        <Button size="icon" aria-label="Send" title="Send (Enter)" disabled={!body.trim() || busy} onClick={() => void send()}>
          <SendHorizonal className="size-4" />
        </Button>
      </div>
      {extra}
    </div>
  );
}

/** One comment, with its reply quote and the actions you are allowed to take. */
export function CommentItem({
  comment,
  myUserId,
  isOwner,
  onReply,
  onEdit,
  onDelete,
  onJumpToPage
}: {
  comment: RoomComment;
  myUserId: number;
  isOwner: boolean;
  onReply?: (c: RoomComment) => void;
  onEdit: (id: number, body: string) => Promise<unknown> | void;
  onDelete: (id: number) => void;
  onJumpToPage?: (page: number) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(comment.body);
  const mine = comment.userId === myUserId;

  return (
    <div className="flex gap-2.5" data-comment-id={comment.id}>
      <PersonAvatar name={comment.authorName} size="sm" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2 text-xs">
          <span className="text-sm font-medium">{mine ? 'You' : comment.authorName}</span>
          <span className="text-muted-foreground">{timeAgo(comment.createdAt)}</span>
          {comment.editedAt && !comment.deleted && <span className="text-muted-foreground">(edited)</span>}
          {comment.page && onJumpToPage && !comment.annotationId && (
            <button type="button" onClick={() => onJumpToPage(comment.page!)} className="rounded-md bg-accent px-1.5 py-0.5 font-medium text-accent-foreground hover:bg-accent/70">
              p. {comment.page}
            </button>
          )}
        </div>

        {comment.replyPreview && (
          <blockquote className="m-0 mt-1 border-l-2 border-gilt/70 pl-2 text-xs text-muted-foreground">
            <span className="font-medium text-foreground/80">{comment.replyPreview.authorName}</span>{' '}
            {comment.replyPreview.deleted ? <em>Deleted comment</em> : <span className="line-clamp-2">{comment.replyPreview.body}</span>}
          </blockquote>
        )}

        {comment.deleted ? (
          <p className="m-0 mt-1 text-sm italic text-muted-foreground">This comment was deleted.</p>
        ) : editing ? (
          <div className="mt-1 flex flex-col gap-2">
            <Textarea value={draft} onChange={e => setDraft(e.target.value)} rows={3} maxLength={4000} aria-label="Edit comment" autoFocus />
            <div className="flex gap-2">
              <Button
                size="sm"
                disabled={!draft.trim() || draft.trim() === comment.body}
                onClick={async () => {
                  await onEdit(comment.id, draft.trim());
                  setEditing(false);
                }}
              >
                Save
              </Button>
              <Button size="sm" variant="ghost" onClick={() => { setEditing(false); setDraft(comment.body); }}>Cancel</Button>
            </div>
          </div>
        ) : (
          <p className="m-0 mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed">{comment.body}</p>
        )}

        {!comment.deleted && !editing && (
          <div className="mt-1 flex gap-0.5 text-muted-foreground">
            {onReply && (
              <Button variant="ghost" size="xs" onClick={() => onReply(comment)}>
                <CornerUpLeft className="size-3" /> Reply
              </Button>
            )}
            {mine && (
              <Button variant="ghost" size="xs" onClick={() => { setDraft(comment.body); setEditing(true); }}>
                <Pencil className="size-3" /> Edit
              </Button>
            )}
            {(mine || isOwner) && (
              <Button variant="ghost" size="xs" className="hover:text-destructive" onClick={() => onDelete(comment.id)}>
                <Trash2 className="size-3" /> Delete
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

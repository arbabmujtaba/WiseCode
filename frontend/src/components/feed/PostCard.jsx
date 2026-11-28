import { useState } from 'react';
import { NavLink, useNavigate } from 'react-router';
import { CheckCircle2, Eye, Flame, Heart, MessageCircle, Send, Swords, Trash2, Users } from 'lucide-react';
import axiosClient, { getErrorMessage } from '../../api/client';
import { postTypeMeta } from '../../lib/feed';
import { submissionLanguageLabel } from '../../lib/constants';
import { timeAgo } from '../../lib/format';
import { DifficultyBadge } from '../ui';
import Markdown from '../ui/Markdown';
import ConfirmDialog from '../ui/ConfirmDialog';
import { useToast } from '../ui/Toast';
import { BadgeMedal } from '../achievements';

export function Avatar({ author, size = 'w-9' }) {
  return (
    <div className="avatar avatar-placeholder shrink-0 self-start" aria-hidden="true">
      <div className={`${size} aspect-square rounded-full bg-gradient-to-br from-primary to-secondary text-primary-content`}>
        <span className="text-xs font-semibold">{author?.initials || '?'}</span>
      </div>
    </div>
  );
}

const ProblemLink = ({ post }) =>
  post.problem ? (
    <NavLink to={`/problem/${post.problem._id}`} className="inline-flex items-center gap-2 font-semibold hover:text-primary">
      {post.problem.title}
      <DifficultyBadge difficulty={post.problem.difficulty} />
    </NavLink>
  ) : (
    <span className="text-sm text-base-content/50 italic">{post.problemDeleted ? 'This problem was removed' : ''}</span>
  );

function SolutionBody({ post }) {
  const [revealed, setRevealed] = useState(post.mine || post.viewerSolved);
  const lang = post.language === 'c++' ? 'cpp' : post.language;
  return (
    <div className="space-y-2">
      <ProblemLink post={post} />
      {post.code &&
        (revealed ? (
          <>
            <p className="text-xs text-base-content/50">{submissionLanguageLabel(post.language)} · accepted</p>
            <Markdown text={'```' + lang + '\n' + post.code + '\n```'} />
          </>
        ) : (
          <div className="rounded-box border border-dashed border-base-300 p-4 text-center">
            <p className="text-sm font-medium">Spoiler: this is a full accepted solution</p>
            <p className="mb-3 text-xs text-base-content/60">Try the problem yourself first. You have got this.</p>
            <div className="flex flex-wrap justify-center gap-2">
              {post.problem && (
                <NavLink to={`/problem/${post.problem._id}`} className="btn btn-primary btn-xs">
                  Solve it first
                </NavLink>
              )}
              <button className="btn btn-ghost btn-xs" onClick={() => setRevealed(true)}>
                <Eye size={12} /> Reveal anyway
              </button>
            </div>
          </div>
        ))}
    </div>
  );
}

function ChallengeBody({ post, onChange }) {
  const navigate = useNavigate();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  const accept = async () => {
    if (!post.problem) return;
    if (post.joined || post.mine) return navigate(`/problem/${post.problem._id}`);
    setBusy(true);
    try {
      const { data } = await axiosClient.post(`/feed/${post._id}/join`);
      onChange({ ...post, joined: true, participantCount: data.participantCount });
      toast.info('Challenge accepted. Good luck!');
      navigate(`/problem/${post.problem._id}`);
    } catch (e) {
      toast.error(getErrorMessage(e, 'Could not join the challenge'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-box border border-error/30 bg-error/5 p-4">
      <div className="min-w-0 space-y-1">
        <ProblemLink post={post} />
        <p className="flex flex-wrap items-center gap-3 text-xs text-base-content/60">
          <span className="flex items-center gap-1">
            <Users size={12} /> {post.participantCount} accepted
          </span>
          <span className="flex items-center gap-1">
            <CheckCircle2 size={12} /> {post.solvedCount} solved
          </span>
          {post.viewerSolved && <span className="badge badge-success badge-soft badge-xs">You solved it</span>}
        </p>
      </div>
      {post.problem && (
        <button className={`btn btn-sm ${post.joined || post.mine ? 'btn-ghost border-base-300' : 'btn-error'}`} onClick={accept} disabled={busy}>
          {busy ? <span className="loading loading-spinner loading-xs" /> : <Swords size={14} />}
          {post.mine ? 'Open problem' : post.joined ? 'Continue challenge' : 'Accept challenge'}
        </button>
      )}
    </div>
  );
}

function ContestBody({ contest }) {
  const stats = [
    contest.rank != null && { label: 'Rank', value: `#${contest.rank.toLocaleString()}` },
    contest.solved != null && { label: 'Solved', value: contest.total != null ? `${contest.solved}/${contest.total}` : contest.solved },
  ].filter(Boolean);
  return (
    <div className="rounded-box border border-info/30 bg-info/5 p-4">
      <p className="font-semibold">{contest.name}</p>
      {contest.platform && <p className="text-xs text-base-content/60">{contest.platform}</p>}
      {stats.length > 0 && (
        <dl className="mt-3 flex gap-6">
          {stats.map((s) => (
            <div key={s.label}>
              <dt className="text-xs text-base-content/50">{s.label}</dt>
              <dd className="text-xl font-bold tabular-nums">{s.value}</dd>
            </div>
          ))}
        </dl>
      )}
      <p className="mt-2 text-[0.7rem] text-base-content/40">Self-reported result</p>
    </div>
  );
}

function Comments({ post, onChange }) {
  const toast = useToast();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [loadingAll, setLoadingAll] = useState(false);

  const add = async (e) => {
    e.preventDefault();
    const t = text.trim();
    if (!t || busy) return;
    setBusy(true);
    try {
      const { data } = await axiosClient.post(`/feed/${post._id}/comments`, { text: t });
      onChange({ ...post, comments: [...post.comments, data.comment], commentCount: post.commentCount + 1 });
      setText('');
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not add your comment'));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id) => {
    try {
      await axiosClient.delete(`/feed/${post._id}/comments/${id}`);
      onChange({ ...post, comments: post.comments.filter((c) => c._id !== id), commentCount: post.commentCount - 1 });
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not delete the comment'));
    }
  };

  const loadAll = async () => {
    setLoadingAll(true);
    try {
      const { data } = await axiosClient.get(`/feed/${post._id}`);
      onChange(data);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not load comments'));
    } finally {
      setLoadingAll(false);
    }
  };

  return (
    <div className="space-y-3 border-t border-base-300 pt-3">
      {post.commentCount > post.comments.length && (
        <button className="btn btn-ghost btn-xs" onClick={loadAll} disabled={loadingAll}>
          {loadingAll && <span className="loading loading-spinner loading-xs" />}
          View all {post.commentCount} comments
        </button>
      )}
      {post.comments.length > 0 && (
        <ul className="space-y-2.5">
          {post.comments.map((c) => (
            <li key={c._id} className="group flex gap-2">
              <Avatar author={c.author} size="w-7" />
              <div className="min-w-0 flex-1 rounded-2xl bg-base-200 px-3 py-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold">
                    {c.author?.name || 'Deleted user'} <span className="font-normal text-base-content/50">· {timeAgo(c.createdAt)}</span>
                  </span>
                  {c.canDelete && (
                    <button
                      className="btn btn-ghost btn-xs btn-square opacity-60 hover:opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
                      onClick={() => remove(c._id)}
                      aria-label="Delete comment"
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
                <p className="text-sm break-words whitespace-pre-wrap">{c.text}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={add} className="flex gap-2">
        <input
          className="input input-sm flex-1"
          placeholder="Write a comment…"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={500}
          aria-label="Write a comment"
        />
        <button type="submit" className="btn btn-primary btn-sm btn-square" disabled={!text.trim() || busy} aria-label="Send comment">
          {busy ? <span className="loading loading-spinner loading-xs" /> : <Send size={14} />}
        </button>
      </form>
    </div>
  );
}

export default function PostCard({ post, onChange, onDelete }) {
  const toast = useToast();
  const meta = postTypeMeta(post.type);
  const [showComments, setShowComments] = useState(post.commentCount > 0);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const like = async () => {
    // Optimistic update, rolled back on failure.
    const prev = post;
    onChange({ ...post, liked: !post.liked, likeCount: post.likeCount + (post.liked ? -1 : 1) });
    try {
      const { data } = await axiosClient.post(`/feed/${post._id}/like`);
      onChange({ ...prev, liked: data.liked, likeCount: data.likeCount });
    } catch (e) {
      onChange(prev);
      toast.error(getErrorMessage(e, 'Could not update like'));
    }
  };

  const remove = async () => {
    setDeleting(true);
    try {
      await axiosClient.delete(`/feed/${post._id}`);
      toast.info('Post deleted');
      onDelete(post._id);
    } catch (e) {
      toast.error(getErrorMessage(e, 'Could not delete the post'));
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  return (
    <article className="card border border-base-300 bg-base-100" aria-label={`${meta.label} by ${post.author?.name || 'a user'}`}>
      <div className="card-body gap-3 p-4 sm:p-5">
        <header className="flex items-start gap-3">
          <Avatar author={post.author} />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">
              {post.author?.name || 'Deleted user'}
              {post.mine && <span className="ml-1 font-normal text-base-content/50">(you)</span>}
            </p>
            <p className="text-xs text-base-content/50">
              <time dateTime={post.createdAt} title={new Date(post.createdAt).toLocaleString()}>
                {timeAgo(post.createdAt)}
              </time>
            </p>
          </div>
          <span className={`badge badge-soft badge-sm gap-1 ${meta.badge}`}>
            <meta.icon size={11} /> {meta.label}
          </span>
          {post.canDelete && (
            <button className="btn btn-ghost btn-xs btn-square" onClick={() => setConfirmDelete(true)} aria-label="Delete post">
              <Trash2 size={14} />
            </button>
          )}
        </header>

        {post.text && <p className="text-sm break-words whitespace-pre-wrap">{post.text}</p>}

        {post.type === 'solution' && <SolutionBody post={post} />}
        {post.type === 'challenge' && <ChallengeBody post={post} onChange={onChange} />}
        {post.type === 'contest' && post.contest && <ContestBody contest={post.contest} />}
        {post.type === 'achievement' && post.badge && (
          <div className="flex items-center gap-4 rounded-box border border-warning/30 bg-warning/5 p-4">
            <BadgeMedal badge={{ ...post.badge, earned: true }} size="lg" />
            <div>
              <p className="text-xs text-base-content/60">Unlocked a badge</p>
              <p className="text-lg font-bold">{post.badge.name}</p>
              <p className="text-sm text-base-content/70">{post.badge.description}</p>
            </div>
          </div>
        )}
        {post.type === 'streak' && (
          <div className="flex items-center gap-4 rounded-box border border-orange-400/30 bg-orange-400/5 p-4">
            <Flame size={44} className="text-orange-400" fill="currentColor" aria-hidden="true" />
            <div>
              <p className="text-3xl font-extrabold tabular-nums">
                {post.streak} day{post.streak === 1 ? '' : 's'}
              </p>
              <p className="text-sm text-base-content/70">coding streak</p>
            </div>
          </div>
        )}

        <footer className="flex items-center gap-1">
          <button
            className={`btn btn-ghost btn-sm gap-1.5 ${post.liked ? 'text-error' : 'text-base-content/70'}`}
            onClick={like}
            aria-pressed={post.liked}
            aria-label={post.liked ? 'Unlike' : 'Like'}
          >
            <Heart size={16} fill={post.liked ? 'currentColor' : 'none'} />
            <span className="tabular-nums">{post.likeCount}</span>
          </button>
          <button
            className="btn btn-ghost btn-sm gap-1.5 text-base-content/70"
            onClick={() => setShowComments((s) => !s)}
            aria-expanded={showComments}
          >
            <MessageCircle size={16} />
            <span className="tabular-nums">{post.commentCount}</span>
            <span className="sr-only">comments</span>
          </button>
        </footer>

        {showComments && <Comments post={post} onChange={onChange} />}
      </div>

      <ConfirmDialog
        open={confirmDelete}
        title="Delete this post?"
        confirmLabel="Delete"
        busy={deleting}
        onConfirm={remove}
        onCancel={() => setConfirmDelete(false)}
      >
        The post and its comments and likes will be removed.
      </ConfirmDialog>
    </article>
  );
}

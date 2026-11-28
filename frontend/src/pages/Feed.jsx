import { useCallback, useEffect, useState } from 'react';
import { NavLink } from 'react-router';
import { PenSquare, Rss } from 'lucide-react';
import axiosClient, { getErrorMessage } from '../api/client';
import { POST_TYPES } from '../lib/feed';
import { useProgress } from '../hooks/useProgress';
import { EmptyState, ErrorState, PageSpinner } from '../components/ui';
import PostComposer from '../components/feed/PostComposer';
import PostCard from '../components/feed/PostCard';
import Leaderboard from '../components/feed/Leaderboard';
import { DailyGoalCard } from '../components/achievements';

const FILTERS = [{ id: 'all', label: 'All' }, ...POST_TYPES.map(({ id, label }) => ({ id, label: `${label}s` }))];

function Feed() {
  const { progress, setGoal } = useProgress();
  const [type, setType] = useState('all');
  const [scope, setScope] = useState('all');
  const [posts, setPosts] = useState(null);
  const [cursor, setCursor] = useState(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');

  const fetchPage = useCallback(
    (after) =>
      axiosClient
        .get('/feed', { params: { type, scope, ...(after ? { cursor: after } : {}) } })
        .then(({ data }) => data),
    [type, scope]
  );

  const load = useCallback(() => {
    let cancelled = false;
    setPosts(null);
    setError('');
    fetchPage()
      .then((data) => {
        if (cancelled) return;
        setPosts(data.posts);
        setCursor(data.nextCursor);
      })
      .catch((e) => !cancelled && setError(getErrorMessage(e, 'Could not load the feed')));
    return () => {
      cancelled = true;
    };
  }, [fetchPage]);

  useEffect(load, [load]);

  const loadMore = async () => {
    setLoadingMore(true);
    try {
      const data = await fetchPage(cursor);
      setPosts((p) => [...p, ...data.posts.filter((n) => !p.some((o) => o._id === n._id))]);
      setCursor(data.nextCursor);
    } catch (e) {
      setError(getErrorMessage(e, 'Could not load more posts'));
    } finally {
      setLoadingMore(false);
    }
  };

  const updatePost = (updated) => setPosts((list) => list.map((p) => (p._id === updated._id ? updated : p)));
  const removePost = (id) => setPosts((list) => list.filter((p) => p._id !== id));
  const addPost = (post) => {
    if ((type === 'all' || type === post.type) && posts) setPosts((list) => [post, ...list]);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-3xl font-bold">
            <Rss size={26} className="text-primary" /> Coding feed
          </h1>
          <p className="text-base-content/60">Share wins, solutions and challenges with other WiseCoders.</p>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="min-w-0 space-y-4 lg:col-span-2">
          <section className="card border border-base-300 bg-base-100" aria-labelledby="compose-title">
            <div className="card-body p-4 sm:p-5">
              <h2 id="compose-title" className="card-title text-base">
                <PenSquare size={18} /> Create a post
              </h2>
              <PostComposer onPosted={addPost} />
            </div>
          </section>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div role="tablist" aria-label="Filter by type" className="scroll-thin flex max-w-full gap-1 overflow-x-auto">
              {FILTERS.map((f) => (
                <button
                  key={f.id}
                  role="tab"
                  aria-selected={type === f.id}
                  className={`btn btn-sm whitespace-nowrap ${type === f.id ? 'btn-active' : 'btn-ghost text-base-content/70'}`}
                  onClick={() => setType(f.id)}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <select className="select select-sm w-36" value={scope} onChange={(e) => setScope(e.target.value)} aria-label="Whose posts">
              <option value="all">Everyone</option>
              <option value="mine">My posts</option>
            </select>
          </div>

          {error && <ErrorState message={error} onRetry={load} />}

          {!posts && !error ? (
            <PageSpinner label="Loading the feed…" />
          ) : posts?.length === 0 ? (
            <div className="card border border-base-300 bg-base-100">
              <EmptyState icon={Rss} title={scope === 'mine' ? 'You have not posted yet' : 'Nothing here yet'}>
                Be the first to share something. Solved a problem? Show it off.
              </EmptyState>
            </div>
          ) : (
            <div className="space-y-4">
              {posts?.map((p) => (
                <PostCard key={p._id} post={p} onChange={updatePost} onDelete={removePost} />
              ))}
              {cursor && (
                <div className="flex justify-center">
                  <button className="btn btn-ghost btn-sm border-base-300" onClick={loadMore} disabled={loadingMore}>
                    {loadingMore && <span className="loading loading-spinner loading-xs" />} Load more
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        <aside className="space-y-6">
          {progress && <DailyGoalCard progress={progress} onSetGoal={setGoal} compact />}
          <Leaderboard />
          <NavLink to="/achievements" className="btn btn-ghost btn-sm w-full border-base-300">
            View your achievements
          </NavLink>
        </aside>
      </div>
    </div>
  );
}

export default Feed;

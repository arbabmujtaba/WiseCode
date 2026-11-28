import { useEffect, useMemo, useState } from "react";
import { NavLink } from "react-router";
import { useSelector } from "react-redux";
import {
  ArrowRight,
  Briefcase,
  CalendarPlus,
  Clock,
  Code2,
  ExternalLink,
  Flame,
  GraduationCap,
  MapPin,
  MessageSquare,
  MonitorPlay,
  Newspaper,
  RefreshCw,
  Rss,
  ShieldCheck,
  Sparkles,
  ThumbsUp,
  Trophy,
} from "lucide-react";
import axiosClient from "../api/client";
import { useDiscover, useNow } from "../hooks/useDiscover";
import { useProblems } from "../hooks/useProblems";
import { useProgress } from "../hooks/useProgress";
import { CountUp } from "../components/ui";
import { timeAgo } from "../lib/format";
import { postTypeMeta } from "../lib/feed";

// ---------- helpers ----------

const PLATFORMS = {
  Codeforces: { color: "#3b82f6", short: "CF" },
  LeetCode: { color: "#f59e0b", short: "LC" },
  CodeChef: { color: "#b07a57", short: "CC" },
  AtCoder: { color: "#a3a3a3", short: "AC" },
};

const pad = (n) => String(n).padStart(2, "0");

const countdown = (ms) => {
  if (ms <= 0) return "00:00:00";
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const rest = `${pad(Math.floor((s % 86400) / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
  return d ? `${d}d ${rest}` : rest;
};

const durationLabel = (sec) => {
  const h = Math.floor(sec / 3600);
  const m = Math.round((sec % 3600) / 60);
  if (h >= 48) return `${Math.round(h / 24)} days`;
  return h ? `${h}h${m ? ` ${m}m` : ""}` : `${m}m`;
};

const whenLabel = (iso) =>
  new Date(iso).toLocaleString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

const gcalDate = (iso) =>
  new Date(iso)
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
const calendarUrl = (c) =>
  `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(`${c.platform}: ${c.name}`)}&dates=${gcalDate(
    c.startTime,
  )}/${gcalDate(c.endTime)}&details=${encodeURIComponent(c.url)}`;

const host = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

const SectionHeader = ({ icon: Icon, title, subtitle, action }) => (
  <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
    <div className="flex items-center gap-3">
      <span className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-primary/20 to-secondary/10 text-primary ring-1 ring-primary/20">
        <Icon size={20} aria-hidden="true" />
      </span>
      <div>
        <h2 className="text-xl font-bold">{title}</h2>
        {subtitle && <p className="text-sm text-base-content/60">{subtitle}</p>}
      </div>
    </div>
    {action}
  </div>
);

const Skeletons = ({ n = 4, h = "h-20" }) => (
  <div className="space-y-3">
    {Array.from({ length: n }, (_, i) => (
      <div key={i} className={`skeleton ${h} w-full rounded-box`} />
    ))}
  </div>
);

const SourceError = ({ message, onRetry }) => (
  <div className="rounded-box border border-dashed border-base-300 p-6 text-center text-sm text-base-content/60">
    <p>{message}</p>
    <button className="btn btn-ghost btn-sm mt-2" onClick={onRetry}>
      <RefreshCw size={14} /> Try again
    </button>
  </div>
);

const PlatformBadge = ({ platform }) => {
  const p = PLATFORMS[platform] || {
    color: "var(--color-primary)",
    short: platform.slice(0, 2),
  };
  return (
    <span
      className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-xs font-black text-white shadow-lg"
      style={{
        background: `linear-gradient(135deg, ${p.color}, color-mix(in oklab, ${p.color} 55%, black))`,
        boxShadow: `0 10px 24px -12px ${p.color}`,
      }}
      aria-hidden="true"
    >
      {p.short}
    </span>
  );
};

// ---------- hero ----------

function ModeCards({ isAdmin }) {
  const cards = [
    {
      to: "/problems",
      icon: Code2,
      title: "Practice",
      text: "Solve problems with real code execution and an AI tutor.",
      tone: "from-primary/25 to-primary/5 text-primary",
    },
    {
      to: "/exam",
      icon: GraduationCap,
      title: "Exam mode",
      text: "Verify with your roll number and the exam code from your invigilator.",
      tone: "from-secondary/25 to-secondary/5 text-secondary",
    },
    isAdmin
      ? {
          to: "/host",
          icon: MonitorPlay,
          title: "Run an exam",
          text: "Create exams, pick questions per group and monitor students live.",
          tone: "from-accent/25 to-accent/5 text-accent",
        }
      : {
          to: "/feed",
          icon: Rss,
          title: "Community",
          text: "Share solutions, challenge friends and climb the leaderboard.",
          tone: "from-accent/25 to-accent/5 text-accent",
        },
  ];
  if (isAdmin) {
    cards.push({
      to: "/admin",
      icon: ShieldCheck,
      title: "Admin",
      text: "Manage the problem set, test cases and video editorials.",
      tone: "from-warning/25 to-warning/5 text-warning",
    });
  }

  return (
    <div
      className={`grid gap-4 sm:grid-cols-2 ${isAdmin ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}
    >
      {cards.map(({ to, icon: Icon, title, text, tone }) => (
        <NavLink
          key={to}
          to={to}
          className="card group border border-base-300 bg-base-100/90"
        >
          <div className="card-body gap-3 p-5">
            <span
              className={`grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br ${tone} transition-transform duration-500 group-hover:-rotate-6 group-hover:scale-110`}
            >
              <Icon size={24} aria-hidden="true" />
            </span>
            <div>
              <h3 className="flex items-center gap-1.5 font-bold">
                {title}
                <ArrowRight
                  size={16}
                  className="opacity-0 transition-all duration-300 group-hover:translate-x-1 group-hover:opacity-100"
                />
              </h3>
              <p className="mt-1 text-sm text-base-content/60">{text}</p>
            </div>
          </div>
        </NavLink>
      ))}
    </div>
  );
}

function Hero() {
  const { user } = useSelector((s) => s.auth);
  const { problems, solved } = useProblems();
  const { progress } = useProgress();
  const hour = new Date().getHours();
  const greeting =
    hour < 5
      ? "Burning the midnight oil"
      : hour < 12
        ? "Good morning"
        : hour < 18
          ? "Good afternoon"
          : "Good evening";
  const streak = progress?.streak?.current ?? progress?.currentStreak ?? 0;

  return (
    <section className="relative overflow-hidden rounded-[1.75rem] border border-base-300 bg-base-100/70 p-6 sm:p-10">
      <div className="hero-orb hero-orb-a" aria-hidden="true" />
      <div className="hero-orb hero-orb-b" aria-hidden="true" />
      <div className="relative flex flex-col gap-8 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-2xl">
          <p className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
            <Sparkles size={14} /> {greeting}, {user?.firstName || "coder"}
          </p>
          <h1 className="mt-4 text-4xl leading-[1.05] font-extrabold sm:text-5xl">
            Everything for your{" "}
            <span className="text-gradient">coding journey</span>, in one place.
          </h1>
          <p className="mt-4 text-base-content/70">
            Practise, take exams, follow contests around the world, read
            what&apos;s new in tech and find your next job.
          </p>
        </div>
        <div className="grid grid-cols-3 gap-3 text-center">
          {[
            { label: "Solved", value: solved?.size ?? 0, icon: Trophy },
            { label: "Problems", value: problems?.length ?? 0, icon: Code2 },
            { label: "Day streak", value: streak, icon: Flame },
          ].map(({ label, value, icon: Icon }) => (
            <div
              key={label}
              className="rounded-2xl border border-base-300 bg-base-100/70 px-4 py-3"
            >
              <Icon
                size={16}
                className="mx-auto text-primary"
                aria-hidden="true"
              />
              <div className="mt-1 text-2xl font-bold tabular-nums">
                <CountUp value={value} />
              </div>
              <div className="text-xs text-base-content/60">{label}</div>
            </div>
          ))}
        </div>
      </div>
      <div className="relative mt-8">
        <ModeCards isAdmin={user?.role === "admin"} />
      </div>
    </section>
  );
}

// ---------- ticker + spotlight ----------

function NewsTicker() {
  const { data } = useDiscover("news");
  const items = (data?.news || [])
    .filter((n) => n.source === "Hacker News")
    .slice(0, 12);
  if (!items.length) return null;
  const loop = [...items, ...items];
  return (
    <div className="ticker" aria-label="Trending in tech">
      <span className="ticker-label">
        <span className="live-dot" /> Trending
      </span>
      <div className="ticker-viewport">
        <div className="ticker-track">
          {loop.map((n, i) => (
            <a
              key={`${n.id}-${i}`}
              href={n.url}
              target="_blank"
              rel="noreferrer noopener"
              className="ticker-item"
              tabIndex={i >= items.length ? -1 : 0}
            >
              {n.title}
              <span className="text-base-content/40"> · {n.points} pts</span>
            </a>
          ))}
        </div>
      </div>
    </div>
  );
}

function Spotlight({ contests }) {
  const now = useNow(1000);
  const next = contests.find((c) => Date.parse(c.endTime) > now);
  if (!next) return null;
  const live = Date.parse(next.startTime) <= now;
  const target = live ? Date.parse(next.endTime) : Date.parse(next.startTime);

  return (
    <section className="spotlight relative overflow-hidden rounded-[1.5rem] p-6 sm:p-8">
      <div className="relative flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
        <div className="flex items-start gap-4">
          <PlatformBadge platform={next.platform} />
          <div>
            <p className="flex items-center gap-2 text-xs font-semibold tracking-widest uppercase opacity-80">
              {live ? (
                <>
                  <span className="live-dot" /> Live now on {next.platform}
                </>
              ) : (
                <>Next contest · {next.platform}</>
              )}
            </p>
            <h2 className="mt-1 text-2xl font-extrabold sm:text-3xl">
              {next.name}
            </h2>
            <p className="mt-1 text-sm opacity-75">
              {whenLabel(next.startTime)} ·{" "}
              {durationLabel(next.durationSeconds)}
            </p>
          </div>
        </div>
        <div className="flex flex-col items-start gap-3 md:items-end">
          <div className="text-xs font-medium tracking-widest uppercase opacity-70">
            {live ? "Ends in" : "Starts in"}
          </div>
          <div className="countdown-big tabular-nums">
            {countdown(target - now)}
          </div>
          <div className="flex gap-2">
            <a
              href={next.url}
              target="_blank"
              rel="noreferrer noopener"
              className="btn btn-sm btn-primary"
            >
              {live ? "Join now" : "Register"} <ExternalLink size={14} />
            </a>
            {!live && (
              <a
                href={calendarUrl(next)}
                target="_blank"
                rel="noreferrer noopener"
                className="btn btn-sm btn-ghost"
              >
                <CalendarPlus size={14} /> Remind me
              </a>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

// ---------- contests ----------

function ContestRow({ c, now }) {
  const live = Date.parse(c.startTime) <= now;
  const target = live ? Date.parse(c.endTime) : Date.parse(c.startTime);
  return (
    <li className="contest-row">
      <PlatformBadge platform={c.platform} />
      <div className="min-w-0 flex-1">
        <a
          href={c.url}
          target="_blank"
          rel="noreferrer noopener"
          className="line-clamp-1 font-semibold hover:text-primary"
        >
          {c.name}
        </a>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-base-content/60">
          <span>{c.platform}</span>
          <span className="inline-flex items-center gap-1">
            <Clock size={12} /> {whenLabel(c.startTime)}
          </span>
          <span>{durationLabel(c.durationSeconds)}</span>
        </p>
      </div>
      <div className="flex items-center gap-2">
        <span
          className={`badge badge-sm tabular-nums ${live ? "badge-success" : "badge-ghost"}`}
        >
          {live && <span className="live-dot live-dot-sm" />}
          {live ? `ends ${countdown(target - now)}` : countdown(target - now)}
        </span>
        {!live && (
          <a
            href={calendarUrl(c)}
            target="_blank"
            rel="noreferrer noopener"
            className="btn btn-ghost btn-xs btn-circle"
            aria-label={`Add ${c.name} to calendar`}
            title="Add to Google Calendar"
          >
            <CalendarPlus size={14} />
          </a>
        )}
        <a
          href={c.url}
          target="_blank"
          rel="noreferrer noopener"
          className="btn btn-ghost btn-xs btn-circle"
          aria-label={`Open ${c.name}`}
          title="Open contest"
        >
          <ExternalLink size={14} />
        </a>
      </div>
    </li>
  );
}

function Contests({ data, loading, error, reload }) {
  const [platform, setPlatform] = useState("All");
  const now = useNow(1000);
  const contests = data?.contests || [];
  const platforms = [
    "All",
    ...Object.keys(PLATFORMS).filter((p) =>
      contests.some((c) => c.platform === p),
    ),
  ];
  const shown = contests
    .filter((c) => platform === "All" || c.platform === platform)
    .slice(0, 10);
  const liveCount = contests.filter(
    (c) => Date.parse(c.startTime) <= now,
  ).length;

  return (
    <section className="card border border-base-300 bg-base-100/90">
      <div className="card-body">
        <SectionHeader
          icon={Trophy}
          title="Contests around the world"
          subtitle={`${contests.length} upcoming in the next 30 days${liveCount ? ` · ${liveCount} live now` : ""}`}
          action={
            <div role="tablist" className="flex flex-wrap gap-1.5">
              {platforms.map((p) => (
                <button
                  key={p}
                  role="tab"
                  aria-selected={platform === p}
                  onClick={() => setPlatform(p)}
                  className={`btn btn-xs ${platform === p ? "btn-primary" : "btn-ghost"}`}
                >
                  {p}
                </button>
              ))}
            </div>
          }
        />
        {loading ? (
          <Skeletons n={5} h="h-16" />
        ) : error && !contests.length ? (
          <SourceError message={error} onRetry={reload} />
        ) : !shown.length ? (
          <p className="py-8 text-center text-sm text-base-content/60">
            No upcoming contests found.
          </p>
        ) : (
          <ul className="space-y-2">
            {shown.map((c) => (
              <ContestRow key={c.id} c={c} now={now} />
            ))}
          </ul>
        )}
        {data?.sources?.some((s) => !s.ok) && (
          <p className="mt-3 text-xs text-base-content/50">
            Couldn&apos;t reach:{" "}
            {data.sources
              .filter((s) => !s.ok)
              .map((s) => s.source)
              .join(", ")}
          </p>
        )}
      </div>
    </section>
  );
}

// ---------- news ----------

function News() {
  const { data, loading, error, reload } = useDiscover("news");
  const [source, setSource] = useState("All");
  const news = (data?.news || []).filter(
    (n) => source === "All" || n.source === source,
  );
  const featured = news.find((n) => n.cover);
  const rest = news.filter((n) => n !== featured).slice(0, 8);

  return (
    <section className="card border border-base-300 bg-base-100/90">
      <div className="card-body">
        <SectionHeader
          icon={Newspaper}
          title="Tech news"
          subtitle="Fresh from Hacker News and DEV"
          action={
            <div role="tablist" className="flex gap-1.5">
              {["All", "Hacker News", "DEV"].map((s) => (
                <button
                  key={s}
                  role="tab"
                  aria-selected={source === s}
                  onClick={() => setSource(s)}
                  className={`btn btn-xs ${source === s ? "btn-primary" : "btn-ghost"}`}
                >
                  {s}
                </button>
              ))}
            </div>
          }
        />
        {loading ? (
          <Skeletons n={5} />
        ) : error && !news.length ? (
          <SourceError message={error} onRetry={reload} />
        ) : (
          <div className="space-y-3">
            {featured && (
              <a
                href={featured.url}
                target="_blank"
                rel="noreferrer noopener"
                className="news-featured group"
              >
                <img
                  src={featured.cover}
                  alt=""
                  loading="lazy"
                  className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-105"
                />
                <div className="news-featured-text">
                  <span className="badge badge-primary badge-sm">
                    {featured.source}
                  </span>
                  <h3 className="mt-2 line-clamp-2 text-lg leading-snug font-bold text-white">
                    {featured.title}
                  </h3>
                  {featured.description && (
                    <p className="mt-1 line-clamp-2 text-sm text-white/75">
                      {featured.description}
                    </p>
                  )}
                </div>
              </a>
            )}
            <ul className="divide-y divide-base-300/70">
              {rest.map((n) => (
                <li key={n.id} className="news-row">
                  <a
                    href={n.url}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="line-clamp-2 font-medium hover:text-primary"
                  >
                    {n.title}
                  </a>
                  <p className="mt-1 flex flex-wrap items-center gap-x-3 text-xs text-base-content/55">
                    <span
                      className={`font-semibold ${n.source === "DEV" ? "text-secondary" : "text-warning"}`}
                    >
                      {n.source}
                    </span>
                    {host(n.url) && <span>{host(n.url)}</span>}
                    <span className="inline-flex items-center gap-1">
                      <ThumbsUp size={11} /> {n.points}
                    </span>
                    <a
                      href={n.discussionUrl}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="inline-flex items-center gap-1 hover:text-primary"
                    >
                      <MessageSquare size={11} /> {n.comments}
                    </a>
                    {n.publishedAt && <span>{timeAgo(n.publishedAt)}</span>}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}

// ---------- jobs ----------

function Jobs() {
  const { data, loading, error, reload } = useDiscover("jobs");
  const jobs = (data?.jobs || []).slice(0, 8);

  return (
    <section className="card border border-base-300 bg-base-100/90">
      <div className="card-body">
        <SectionHeader
          icon={Briefcase}
          title="Developer jobs"
          subtitle="Remote roles, updated a few times a day"
        />
        {loading ? (
          <Skeletons n={5} h="h-16" />
        ) : error && !jobs.length ? (
          <SourceError message={error} onRetry={reload} />
        ) : (
          <ul className="space-y-2">
            {jobs.map((j) => (
              <li key={j.id}>
                <a
                  href={j.url}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="job-row group"
                >
                  {j.companyLogo ? (
                    <img
                      src={j.companyLogo}
                      alt=""
                      loading="lazy"
                      className="h-10 w-10 shrink-0 rounded-xl bg-white object-contain p-1"
                    />
                  ) : (
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-base-200 text-sm font-bold">
                      {j.company?.[0]}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-1 font-semibold group-hover:text-primary">
                      {j.title}
                    </p>
                    <p className="line-clamp-1 text-xs text-base-content/60">
                      {j.company}
                      <span className="mx-1.5">·</span>
                      <MapPin size={11} className="inline" /> {j.location}
                      {j.type && (
                        <span className="ml-1.5 capitalize">· {j.type}</span>
                      )}
                    </p>
                    {j.tags?.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {j.tags.slice(0, 3).map((t) => (
                          <span key={t} className="badge badge-ghost badge-xs">
                            {t}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  {j.publishedAt && (
                    <span className="shrink-0 text-xs text-base-content/50">
                      {timeAgo(j.publishedAt)}
                    </span>
                  )}
                </a>
              </li>
            ))}
          </ul>
        )}
        {data?.attribution && (
          <a
            href={data.attribution.url}
            target="_blank"
            rel="noreferrer noopener"
            className="mt-3 text-xs text-base-content/50 hover:text-primary"
          >
            {data.attribution.label}
          </a>
        )}
      </div>
    </section>
  );
}

// ---------- community ----------

function Community() {
  const [posts, setPosts] = useState(null);

  useEffect(() => {
    let alive = true;
    axiosClient
      .get("/feed")
      .then(({ data }) => alive && setPosts((data.posts || []).slice(0, 4)))
      .catch(() => alive && setPosts([]));
    return () => {
      alive = false;
    };
  }, []);

  return (
    <section className="card border border-base-300 bg-base-100/90">
      <div className="card-body">
        <SectionHeader
          icon={Rss}
          title="From the community"
          subtitle="Latest posts on the WiseCode feed"
          action={
            <NavLink to="/feed" className="btn btn-ghost btn-sm">
              Open feed <ArrowRight size={14} />
            </NavLink>
          }
        />
        {posts === null ? (
          <Skeletons n={3} h="h-16" />
        ) : !posts.length ? (
          <div className="rounded-box border border-dashed border-base-300 p-6 text-center text-sm text-base-content/60">
            Nothing here yet.{" "}
            <NavLink to="/feed" className="link link-primary">
              Write the first post
            </NavLink>
          </div>
        ) : (
          <ul className="grid gap-3 md:grid-cols-2">
            {posts.map((p) => {
              const meta = postTypeMeta(p.type);
              const Icon = meta.icon;
              return (
                <li key={p._id}>
                  <NavLink to="/feed" className="job-row h-full items-start">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-primary to-secondary text-xs font-semibold text-primary-content">
                      {p.author?.initials || "?"}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm">
                        <span className="font-semibold">
                          {p.author?.name || "Someone"}
                        </span>{" "}
                        <span className={`badge badge-xs ${meta.badge}`}>
                          <Icon size={10} /> {meta.label}
                        </span>
                      </p>
                      {p.text && (
                        <p className="mt-1 line-clamp-2 text-sm text-base-content/70">
                          {p.text}
                        </p>
                      )}
                      <p className="mt-1 flex gap-3 text-xs text-base-content/50">
                        <span>{timeAgo(p.createdAt)}</span>
                        <span className="inline-flex items-center gap-1">
                          <ThumbsUp size={11} /> {p.likeCount ?? 0}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <MessageSquare size={11} /> {p.commentCount ?? 0}
                        </span>
                      </p>
                    </div>
                  </NavLink>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}

// ---------- page ----------

export default function Home() {
  const contestsState = useDiscover("contests");
  const contests = useMemo(
    () => contestsState.data?.contests || [],
    [contestsState.data],
  );

  useEffect(() => {
    document.title = "WiseCode";
  }, []);

  return (
    <div className="space-y-8">
      <NewsTicker />
      <Hero />
      <Spotlight contests={contests} />
      <Contests {...contestsState} />
      <div className="defer-render grid gap-8 lg:grid-cols-5">
        <div className="lg:col-span-3">
          <News />
        </div>
        <div className="lg:col-span-2">
          <Jobs />
        </div>
      </div>
      <div className="defer-render">
        <Community />
      </div>
      <section className="cta-band relative overflow-hidden rounded-[1.5rem] p-8 text-center sm:p-12">
        <h2 className="text-3xl font-extrabold">Ready for the next problem?</h2>
        <p className="mx-auto mt-2 max-w-xl opacity-80">
          Every contest winner started with one accepted submission.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <NavLink to="/problems" className="btn btn-primary">
            <Code2 size={16} /> Start practising
          </NavLink>
          <NavLink to="/exam" className="btn btn-ghost">
            <GraduationCap size={16} /> Enter exam mode
          </NavLink>
        </div>
      </section>
    </div>
  );
}

import { useEffect, useState } from 'react';
import { NavLink, useParams } from 'react-router';
import { ArrowLeft, Maximize } from 'lucide-react';
import { host } from '../api';
import { formatClock } from '../lib';
import { useExamConfig } from '../useExamConfig';
import QrCode from './QrCode';

// Projector-friendly page: big URL, big QR code, access code and a live countdown.
export default function ProjectorView() {
  const { examId } = useParams();
  const config = useExamConfig();
  const [exam, setExam] = useState(null);
  const [now, setNow] = useState(Date.now());
  const url = config.lanUrls?.[0] || window.location.origin;

  useEffect(() => {
    const load = () => host
        .exam(examId)
        .then((e) => setExam({ ...e, offset: new Date(e.clock.serverTime).getTime() - Date.now() }))
        .catch(() => {});
    load();
    const t = setInterval(load, 10000);
    const c = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(t);
      clearInterval(c);
    };
  }, [examId]);

  const clock = exam?.clock;
  const remaining =
    clock?.status === 'running' && clock.endsAt
      ? Math.max(0, new Date(clock.endsAt).getTime() - (now + exam.offset))
      : clock?.remainingMs;

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center gap-8 bg-base-100 p-8 text-center" data-testid="projector">
      <div className="absolute top-4 left-4 flex gap-2 print:hidden">
        <NavLink to={`/host/${examId}`} className="btn btn-ghost btn-sm">
          <ArrowLeft size={14} /> Back
        </NavLink>
        <button className="btn btn-ghost btn-sm" onClick={() => document.documentElement.requestFullscreen?.()}>
          <Maximize size={14} /> Fullscreen
        </button>
      </div>
      <h1 className="text-4xl font-bold md:text-5xl">{exam?.title || 'Exam'}</h1>
      <div className="flex flex-wrap items-center justify-center gap-12">
        <QrCode text={url} size={Math.min(420, window.innerHeight * 0.5)} className="p-2 shadow-xl" />
        <div className="space-y-6 text-left">
          <div>
            <div className="text-lg text-base-content/60">Open in the browser</div>
            <div className="font-mono text-4xl font-bold md:text-6xl" data-testid="lan-url">
              {url.replace(/^http:\/\//, '')}
            </div>
          </div>
          <div>
            <div className="text-lg text-base-content/60">Access code</div>
            <div className="font-mono text-5xl font-bold tracking-[0.3em] text-primary md:text-7xl">{exam?.accessCode || '······'}</div>
          </div>
          {clock && (
            <div>
              <div className="text-lg text-base-content/60">
                {clock.status === 'running' ? 'Time left' : clock.status === 'paused' ? 'Paused' : clock.status === 'ended' ? 'Exam ended' : 'Not started'}
              </div>
              {(clock.status === 'running' || clock.status === 'paused') && (
                <div className="font-mono text-5xl font-bold">{formatClock(remaining)}</div>
              )}
            </div>
          )}
        </div>
      </div>
      {config.lanUrls?.length > 1 && (
        <p className="text-base-content/60">Other addresses: {config.lanUrls.slice(1).join(' · ')}</p>
      )}
    </div>
  );
}

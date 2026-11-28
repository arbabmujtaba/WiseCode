import {
  Award,
  Brain,
  CalendarCheck,
  Compass,
  Crown,
  Flame,
  Gem,
  Hammer,
  Languages,
  Medal,
  Megaphone,
  Mic,
  Mountain,
  Puzzle,
  Repeat,
  Rocket,
  Sparkles,
  Target,
  TrendingUp,
  Trophy,
} from 'lucide-react';

// Badge definitions live on the server (backend/src/services/achievements.js);
// this maps their icon names and tiers to UI.
const ICONS = {
  Award,
  Brain,
  CalendarCheck,
  Compass,
  Crown,
  Flame,
  Gem,
  Hammer,
  Languages,
  Medal,
  Megaphone,
  Mic,
  Mountain,
  Puzzle,
  Repeat,
  Rocket,
  Sparkles,
  Target,
  TrendingUp,
};

export const badgeIcon = (name) => ICONS[name] || Trophy;

const TIERS = {
  bronze: { label: 'Bronze', ring: 'from-amber-700 to-orange-400', text: 'text-orange-400' },
  silver: { label: 'Silver', ring: 'from-slate-400 to-slate-200', text: 'text-slate-300' },
  gold: { label: 'Gold', ring: 'from-yellow-500 to-amber-300', text: 'text-yellow-400' },
};

export const tierMeta = (tier) => TIERS[tier] || TIERS.bronze;

export const BADGE_CATEGORIES = [
  { id: 'solving', label: 'Solving' },
  { id: 'mastery', label: 'Mastery' },
  { id: 'streaks', label: 'Streaks & goals' },
  { id: 'thinking', label: 'Thinking' },
  { id: 'community', label: 'Community' },
];

const MOTIVATION_TONES = {
  success: 'border-success/40 bg-success/10',
  warning: 'border-warning/40 bg-warning/10',
  info: 'border-info/40 bg-info/10',
  primary: 'border-primary/40 bg-primary/10',
};

export const motivationTone = (tone) => MOTIVATION_TONES[tone] || MOTIVATION_TONES.primary;

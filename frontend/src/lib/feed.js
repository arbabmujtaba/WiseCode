import { Code2, Flame, MessageSquareText, Swords, Trophy, Medal } from 'lucide-react';

// Keep ids in sync with backend/src/models/Post.js (POST_TYPES).
export const POST_TYPES = [
  { id: 'general', label: 'Update', icon: MessageSquareText, badge: 'badge-ghost', description: 'Share a thought or a tip' },
  { id: 'solution', label: 'Solution', icon: Code2, badge: 'badge-success', description: 'Show how you solved a problem' },
  { id: 'challenge', label: 'Challenge', icon: Swords, badge: 'badge-error', description: 'Dare others to solve a problem' },
  { id: 'achievement', label: 'Achievement', icon: Trophy, badge: 'badge-warning', description: 'Show off a badge you earned' },
  { id: 'streak', label: 'Streak', icon: Flame, badge: 'badge-warning', description: 'Share your current coding streak' },
  { id: 'contest', label: 'Contest', icon: Medal, badge: 'badge-info', description: 'Post a contest result from any platform' },
];

export const postTypeMeta = (id) => POST_TYPES.find((t) => t.id === id) || POST_TYPES[0];

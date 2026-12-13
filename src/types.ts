export type AppView = 'today' | 'practice' | 'progress' | 'journal';

export type MoodKey = 'energized' | 'peaceful' | 'strong' | 'open' | 'tired';

export interface GoalRating {
  ability: number | null;
  restriction: string;
}

export interface PracticeLog {
  date: string;
  duration: number | null;
  style: string | null;
  mood: MoodKey | null;
  intensity: number | null;
  peaks: string[];
  pain: boolean;
  painAreas: string[];
  severity: number | null;
  painNotes: string;
  notes: string;
  felt: string[];
  questions: string;
  goals: Record<string, GoalRating>;
  updatedAt?: string;
}

export type GoalStatus = 'Active' | 'Achieved' | 'Paused';

export interface PoseGoal {
  id: string;
  pose: string;
  steps: string[];
  step: number;
  status: GoalStatus;
  focus: string;
  started: string;
  lastStepUp: string | null;
  stepUpDates?: string[];
}

export type QuestStatus = 'Upcoming' | 'Active' | 'Complete' | 'Missed';

export interface QuestRecord {
  id: string;
  key: string;
  name: string;
  theme: string;
  start: string;
  cp1: string;
  cp2: string;
  end: string;
  status: QuestStatus;
  passed: number;
}

export interface BadgeItem {
  key: string;
  icon: string;
  name: string;
  cat: string;
  desc: string;
  date: string | null;
}

export interface UserProfileRecord {
  uid: string;
  displayName: string;
  xp: number;
  level: number;
  restTokens: number;
  restTokensUsed: string[];
}

export type TimerMode = 'strength' | 'rom';

export interface TimerProtocol {
  id: string;
  mode: TimerMode;
  name: string;
  subtitle: string;
  rounds: number;
  prep: number; // Get ready (sec)
  prePassive?: number; // Initial Passive / Release before engage (sec, used for ROM)
  active: number; // Active / Engage (sec)
  passive: number; // Passive / Release (sec)
  poses: string[];
  cue: string;
}

export interface QuestCondition {
  label: string;
  n: number;
  of: number;
  fail: boolean;
  done: boolean;
  inverse?: boolean;
}

export interface QuestBlock {
  i: number;
  bk: string;
  ek: string;
  conds: QuestCondition[];
  state: 'upcoming' | 'passed' | 'failed' | 'active';
}

export interface QuestEvaluation {
  blocks: QuestBlock[];
  stepped: boolean;
  passedCps: number;
  complete: boolean;
  status: QuestStatus;
  frac: number;
  week: number;
}

export interface PracticeStats {
  days: string[];
  perWeek: Map<string, number>;
  thisWeek: string;
  weekCount: number;
  cur: number;
  best: number;
  met: number;
  total: number;
  monthCount: number;
  target: number;
  maxDays: number;
  minutes: number;
}

export interface GameSummary {
  s: PracticeStats;
  xp: number;
  parts: {
    sessions: number;
    weeks: number;
    steps: number;
    quest: number;
  };
  level: number;
  into: number;
  span: number;
  tokens: number;
  offer: { w: string; n: number } | null;
  earned: Map<string, string>;
  quest: QuestEvaluation;
  ms: number;
  body: number;
  badges: BadgeItem[];
}

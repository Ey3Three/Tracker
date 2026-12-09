import { MoodKey, PoseGoal, QuestRecord, TimerMode, TimerProtocol } from './types';

export const GOAL_MIN = 3;
export const GOAL_MAX = 4;
export const CORE_DAYS = [1, 3, 5]; // Mon, Wed, Fri
export const BONUS_DAY = 0; // Sun
export const GOAL_DAYS = [1, 3, 5, 0];
export const MILESTONES = [4, 8, 12, 26, 52];

export const STYLES = [
  'Vinyasa',
  'Yin',
  'Functional Flow',
  'Ashtanga',
  'Mobility',
  'Restorative',
  'Meditation',
] as const;

export const STYLE_SHADES = [
  '#18181b',
  '#71717a',
  '#3f3f46',
  '#a1a1aa',
  '#52525b',
  '#d4d4d8',
  '#27272a',
];

export const MOODS: Record<MoodKey, [string, string]> = {
  energized: ['⚡', 'Energized'],
  peaceful: ['😌', 'Peaceful'],
  strong: ['💪', 'Strong'],
  open: ['🤸', 'Open'],
  tired: ['😴', 'Tired'],
};

export const PEAKS = [
  'Flying Pigeon',
  'Bird of Paradise',
  'Crow Pose',
  'Full Split',
  'Lotus',
  'Wheel Pose',
  'Camel',
  'Forearm Stand',
  'Binds',
  'Dancers Pose',
];

export const PAIN_AREAS = [
  'Neck',
  'Shoulders',
  'Shoulder irritation',
  'Elbows',
  'Wrists',
  'Upper back',
  'Ribs',
  'Low back',
  'SI joint',
  'Hips',
  'Piriformis',
  'Hamstrings',
  'Quads/Hip flexors',
  'Knees',
  'Ankles',
  'Feet',
];

export const FELT_AREAS = [
  'Feet',
  'Ankles',
  'Calves',
  'Hamstrings',
  'Quads/Hip flexors',
  'Inner thigh',
  'Outer hip',
  'Glutes',
  'Hips',
  'SI joint',
  'Low back',
  'Core',
  'Obliques',
  'Upper back',
  'Chest',
  'Shoulders',
  'Lats',
  'Wrists',
  'Neck',
];

export const DURS = [30, 45, 60, 75, 90];

export const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export const WK_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export const TOKEN_EVERY = 4;
export const TOKEN_MAX = 2;

export const XP_VALUES = {
  goalDay: 15,
  otherDay: 10,
  checkIn: 5,
  reflect: 5,
  reflectMax: 15,
  week: 25,
  step: 50,
  checkpoint: 100,
  quest: 250,
};

export const TITLES: [number, string][] = [
  [1, 'Seeker'],
  [5, 'Student'],
  [10, 'Practitioner'],
  [15, 'Adept'],
  [20, 'Yogi'],
  [30, 'Guide'],
  [40, 'Master'],
];

export const AURA_COLORS = ['#ffffff', '#dc2626', '#9ca3af', '#ffffff', '#dc2626'];

export const TIMER_PROTOCOLS: Record<TimerMode, TimerProtocol> = {
  strength: {
    id: 'strength',
    mode: 'strength',
    name: 'Building Strength',
    subtitle: '30s Active / Engage · 60s Passive / Release',
    rounds: 6,
    prep: 10,
    prePassive: 0,
    active: 30,
    passive: 60,
    poses: [],
    cue: 'Press down, engage steadily · Rest cleanly between rounds',
  },
  rom: {
    id: 'rom',
    mode: 'rom',
    name: 'Increasing Range of Motion',
    subtitle: '1m Stretch · 30s Engage · 1m Stretch',
    rounds: 4,
    prep: 10,
    prePassive: 60,
    active: 30,
    passive: 60,
    poses: [],
    cue: 'Soften 1 min · Engage 30s · Soften deeper 1 min',
  },
};

export const TIMER_DEFAULTS = TIMER_PROTOCOLS;


export const DEFAULT_STARTER_GOALS: Omit<PoseGoal, 'id' | 'started'>[] = [
  {
    pose: 'Forearm Stand',
    steps: ['Dolphin holds', 'L-shape at wall', 'Split kick-up at wall', 'Freestanding balance'],
    step: 1,
    status: 'Active',
    focus: 'Press elbows down and keep ribs knit toward pelvis.',
    lastStepUp: null,
  },
  {
    pose: 'Full Split',
    steps: ['Half split', 'Supported lunge', 'Blocks under hips', 'Full split'],
    step: 1,
    status: 'Active',
    focus: 'Square hips gently before sinking depth.',
    lastStepUp: null,
  },
  {
    pose: 'Crow Pose',
    steps: ['Toe taps on blocks', 'Single foot lift', '10s hold', '30s steady hold'],
    step: 1,
    status: 'Active',
    focus: 'Protract shoulder blades and look slightly forward.',
    lastStepUp: null,
  },
];

export const DEFAULT_QUEST_SEED: Omit<QuestRecord, 'id'> = {
  key: 'foundations',
  name: 'Foundations',
  theme: 'Build sustainable consistency: three mindful practices a week, check in on your pose goals, keep a gentle session in the mix, and protect recovery.',
  start: '2026-11-23',
  cp1: '2026-12-20',
  cp2: '2027-01-17',
  end: '2027-02-14',
  status: 'Active',
  passed: 0,
};

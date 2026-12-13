import { describe, expect, it } from 'vitest';
import {
  formatRatings,
  goalFromPage,
  logFromPage,
  parseRatings,
} from '../scripts/notion-sync';

const rich = (text: string) => ({
  type: 'rich_text',
  rich_text: text ? [{ plain_text: text }] : [],
});

const title = (text: string) => ({
  type: 'title',
  title: text ? [{ plain_text: text }] : [],
});

const select = (name: string | null) => ({
  type: 'select',
  select: name ? { name } : null,
});

const multiSelect = (names: string[]) => ({
  type: 'multi_select',
  multi_select: names.map((name) => ({ name })),
});

const dateProp = (start: string | null) => ({
  type: 'date',
  date: start ? { start } : null,
});

const numProp = (value: number | null) => ({
  type: 'number',
  number: value,
});

const checkProp = (checked: boolean) => ({
  type: 'checkbox',
  checkbox: checked,
});

describe('formatRatings / parseRatings', () => {
  it('round-trips ratings including pose names and restrictions with parentheses', () => {
    const input = {
      'Crow Pose (Bakasana)': { ability: 4, restriction: 'wrists (left)' },
      'Full Split (Hanumanasana)': { ability: 2, restriction: '' },
      'Half Pigeon (Eka Pada)': { ability: 5, restriction: 'outer hip' },
    };

    const formatted = formatRatings(input);
    expect(formatted).toBe(
      'Crow Pose (Bakasana) 4/5 (restriction: wrists (left)); Full Split (Hanumanasana) 2/5; Half Pigeon (Eka Pada) 5/5 (restriction: outer hip)',
    );
    expect(parseRatings(formatted)).toEqual(input);
  });

  it('omits unrated entries and sanitizes semicolons during formatting', () => {
    const formatted = formatRatings({
      'Wheel (Urdhva; Dhanurasana)': { ability: 3, restriction: 'shoulders; upper back' },
      'Skipped Pose': { ability: null, restriction: 'ignored' },
    });
    expect(formatted).toBe(
      'Wheel (Urdhva, Dhanurasana) 3/5 (restriction: shoulders, upper back)',
    );
    expect(parseRatings(formatted)).toEqual({
      'Wheel (Urdhva, Dhanurasana)': {
        ability: 3,
        restriction: 'shoulders, upper back',
      },
    });
  });

  it('ignores malformed fragments and out-of-range ratings', () => {
    expect(parseRatings('bad entry; Crow 6/5; Plank 0/5; Lotus (Padmasana) 4/5')).toEqual({
      'Lotus (Padmasana)': { ability: 4, restriction: '' },
    });
    expect(parseRatings('')).toEqual({});
  });
});

describe('logFromPage', () => {
  it('returns null when Date property is missing', () => {
    const page = {
      id: 'aaaa-bbbb',
      last_edited_time: '2026-12-01T12:00:00.000Z',
      properties: {
        Date: dateProp(null),
      },
    };
    expect(logFromPage(page)).toBeNull();
  });

  it('maps a full Notion log page into a StoredLog', () => {
    const page = {
      id: '1234-5678-90ab',
      last_edited_time: '2026-12-05T18:30:00.000Z',
      properties: {
        Date: dateProp('2026-12-05T09:00:00Z'),
        'Duration (min)': numProp(60),
        Style: select('Vinyasa'),
        Mood: select('💪 Strong'),
        Intensity: select('4'),
        'Skills / Peak Poses': multiSelect(['Crow Pose', 'Wheel Pose']),
        'Pain?': checkProp(true),
        'Pain Areas': multiSelect(['Wrists']),
        'Pain Severity (1-10)': numProp(3),
        'Pain Notes': rich('Mild wrist tightness'),
        Notes: rich('Steady flow'),
        'Felt It': multiSelect(['Core', 'Shoulders']),
        Questions: rich('How to stack hips?'),
        'Goal Ratings': rich('Crow Pose (Bakasana) 4/5 (restriction: wrists)'),
      },
    };

    expect(logFromPage(page)).toEqual({
      date: '2026-12-05',
      duration: 60,
      style: 'Vinyasa',
      mood: 'strong',
      intensity: 4,
      peaks: ['Crow Pose', 'Wheel Pose'],
      pain: true,
      painAreas: ['Wrists'],
      severity: 3,
      painNotes: 'Mild wrist tightness',
      notes: 'Steady flow',
      felt: ['Core', 'Shoulders'],
      questions: 'How to stack hips?',
      goals: {
        'Crow Pose (Bakasana)': { ability: 4, restriction: 'wrists' },
      },
      pageId: '1234567890ab',
      updatedAt: '2026-12-05T18:30:00.000Z',
    });
  });

  it('coerces non-numeric or empty Intensity values to null', () => {
    const baseProps = {
      Date: dateProp('2026-12-06'),
      'Duration (min)': numProp(45),
    };

    for (const rawIntensity of [select('High'), select(''), select(null), select('Infinity'), select('NaN')]) {
      const result = logFromPage({
        id: 'page-1',
        last_edited_time: '2026-12-06T10:00:00.000Z',
        properties: {
          ...baseProps,
          Intensity: rawIntensity,
        },
      });
      expect(result?.intensity).toBeNull();
    }
  });
});

describe('goalFromPage', () => {
  it('parses ladder steps, plain page id, and valid statuses', () => {
    const page = {
      id: 'abcd-ef01-2345',
      last_edited_time: '2026-12-07T08:00:00.000Z',
      properties: {
        Pose: title('Forearm Stand (Pincha)'),
        Ladder: rich('Dolphin -> Wall L-shape → Freestanding'),
        'Current Step': numProp(2),
        Status: select('Paused'),
        Focus: rich('Press elbows down'),
        Started: dateProp('2026-11-23'),
        'Last Step Up': dateProp('2026-12-01'),
      },
    };

    expect(goalFromPage(page)).toEqual({
      id: 'abcdef012345',
      pageId: 'abcdef012345',
      pose: 'Forearm Stand (Pincha)',
      steps: ['Dolphin', 'Wall L-shape', 'Freestanding'],
      step: 2,
      status: 'Paused',
      focus: 'Press elbows down',
      started: '2026-11-23',
      lastStepUp: '2026-12-01',
      updatedAt: '2026-12-07T08:00:00.000Z',
    });
  });

  it('coerces unknown statuses to Active and clamps invalid step numbers', () => {
    for (const rawStatus of [select('Archived'), select('In Progress'), select(null)]) {
      const goal = goalFromPage({
        id: 'goal-99',
        last_edited_time: '2026-12-08T08:00:00.000Z',
        properties: {
          Pose: title('Crow Pose'),
          Ladder: rich(''),
          'Current Step': numProp(0),
          Status: rawStatus,
          Started: dateProp('2026-12-01'),
        },
      });
      expect(goal.status).toBe('Active');
      expect(goal.step).toBe(1);
      expect(goal.steps).toEqual(['Crow Pose']);
    }

    const achieved = goalFromPage({
      id: 'goal-100',
      last_edited_time: '2026-12-08T08:00:00.000Z',
      properties: {
        Pose: title('Full Split'),
        Ladder: rich('Half split → Full split'),
        'Current Step': numProp(2),
        Status: select('Achieved'),
        Started: dateProp('2026-12-01'),
      },
    });
    expect(achieved.status).toBe('Achieved');
  });
});

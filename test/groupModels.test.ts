import { describe, expect, it } from 'vitest';
import { groupModels } from '../src/aiChatModels';

describe('groupModels', () => {
  it('keeps sections in first-appearance order', () => {
    const a = { id: 'a', label: 'A', group: 'Leaf' };
    const b = { id: 'b', label: 'B', group: 'Shoot' };
    const c = { id: 'c', label: 'C', group: 'Leaf' };
    expect(groupModels([a, b, c])).toEqual([
      { group: 'Leaf', models: [a, c] },
      { group: 'Shoot', models: [b] },
    ]);
  });

  it('lists ungrouped models together', () => {
    const a = { id: 'a', label: 'A' };
    expect(groupModels([a])).toEqual([
      { group: undefined, models: [a] },
    ]);
  });
});

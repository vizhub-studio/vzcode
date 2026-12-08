import { describe, expect, it } from 'vitest';
import { assignUserColor } from '../src';
import { assignUserColor as internalAssignUserColor } from '../src/client/presenceColor';
import ColorHash from 'color-hash';

describe('public presence color utility', () => {
  it('exports the same function used by editor cursors and file indicators', () => {
    expect(assignUserColor).toBe(internalAssignUserColor);
  });

  it('preserves deterministic RGB values and the existing lightness', () => {
    const hash = new ColorHash({ lightness: 0.75 });
    for (const name of [
      'Curran',
      'Adam',
      'Collaborator',
      '李',
      '',
    ]) {
      const expected = hash.rgb(name).join(',');
      expect(assignUserColor(name)).toBe(expected);
      expect(assignUserColor(name)).toBe(
        assignUserColor(name),
      );
      const channels = assignUserColor(name)
        .split(',')
        .map(Number);
      expect(channels).toHaveLength(3);
      for (const channel of channels) {
        expect(Number.isInteger(channel)).toBe(true);
        expect(channel).toBeGreaterThanOrEqual(0);
        expect(channel).toBeLessThanOrEqual(255);
      }
    }
  });
});

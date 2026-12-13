import { describe, expect, it } from 'vitest';
import {
  editorPresence,
  readPresence,
  toEditorPosition,
  toPresencePosition,
} from '../src/client/CodeEditor/presencePositions';
import {
  json1Presence,
  textUnicode,
  otType,
} from '../src/ot';
const path = ['files', 'a', 'text'];
const payload = (from: number, to = from) => ({
  start: [...path, from],
  end: [...path, to],
  username: 'Ada',
});
describe('JSON1 presence coordinates', () => {
  it('round-trips every Unicode code-point boundary', () => {
    for (const text of [
      '',
      'ASCII',
      'A😀B',
      '👩🏽‍💻\n🇺🇳é',
      '中文',
    ]) {
      let i = 0,
        cp = 0;
      expect(toEditorPosition(text, 0)).toBe(0);
      for (const ch of text) {
        i += ch.length;
        cp++;
        expect(toPresencePosition(text, i)).toBe(cp);
        expect(toEditorPosition(text, cp)).toBe(i);
        if (ch.length === 2)
          expect(
            toPresencePosition(text, i - 1),
          ).toBeUndefined();
      }
      expect(
        toEditorPosition(text, cp + 1),
      ).toBeUndefined();
    }
  });
  it('validates both paths and ranges before building decorations', () => {
    expect(
      editorPresence(payload(2, 3), path, 'A😀B'),
    ).toEqual({ from: 3, to: 4, username: 'Ada' });
    for (const value of [
      null,
      {},
      payload(-1),
      payload(1.5),
      payload(5),
      payload(3, 1),
      { ...payload(1), end: ['files', 'b', 'text', 1] },
      { ...payload(1), start: [...path, 'extra', 1] },
      { ...payload(1), username: 42 },
      { ...payload(1), start: [...path, '1'] },
    ]) {
      expect(
        editorPresence(value, path, 'A😀B'),
      ).toBeUndefined();
    }
    expect(
      readPresence(payload(0), ['files', 'b', 'text']),
    ).toBeUndefined();
  });
  it('characterizes the actual bundled JSON1 transform with astral insertion/deletion', () => {
    const insert = json1Presence.editOp(
      path,
      'text-unicode',
      textUnicode.insert(0, '😀'),
    );
    const remove = json1Presence.editOp(
      path,
      'text-unicode',
      textUnicode.remove(0, '😀'),
    );
    const moved = otType.transformPresence(
      payload(2),
      insert,
      false,
    );
    expect(readPresence(moved, path)?.from).toBe(3);
    expect(
      readPresence(
        otType.transformPresence(moved, remove, false),
        path,
      )?.from,
    ).toBe(2);
  });
  it('transforms noncollapsed selections through concurrent text edits without double mapping', () => {
    const text = 'A😀B😀C';
    const selected = payload(2, 4);
    expect(editorPresence(selected, path, text)).toEqual({
      from: 3,
      to: 6,
      username: 'Ada',
    });
    const op = json1Presence.editOp(
      path,
      'text-unicode',
      textUnicode.insert(0, '😀'),
    );
    const transformed = otType.transformPresence(
      selected,
      op,
      false,
    );
    expect(
      editorPresence(transformed, path, '😀' + text),
    ).toEqual({ from: 5, to: 8, username: 'Ada' });
    expect(
      editorPresence(
        transformed,
        ['files', 'other', 'text'],
        '😀' + text,
      ),
    ).toBeUndefined();
  });
  it('checks thousands of deterministic Unicode boundaries and rejects invalid wire positions', () => {
    let seed = 0xc0ffee;
    const next = (max: number) => {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return (seed >>> 0) % max;
    };
    const tokens = [
      'a',
      '😀',
      '👩🏽‍💻',
      'é',
      'é',
      '\n',
      '中',
      '🇺🇳',
    ];
    for (let i = 0; i < 1000; i++) {
      const text = Array.from(
        { length: next(25) },
        () => tokens[next(tokens.length)],
      ).join('');
      const points = Array.from(text);
      const start = next(points.length + 1),
        end = start + next(points.length - start + 1);
      const from = points.slice(0, start).join('').length,
        to = points.slice(0, end).join('').length;
      expect(
        editorPresence(payload(start, end), path, text),
      ).toEqual({ from, to, username: 'Ada' });
      expect(toPresencePosition(text, from)).toBe(start);
      expect(toPresencePosition(text, to)).toBe(end);
      expect(
        editorPresence(
          payload(points.length + 1),
          path,
          text,
        ),
      ).toBeUndefined();
    }
  });
  it('handles positions that temporarily precede the corresponding editor transaction', () => {
    expect(
      editorPresence(payload(4), path, 'A😀B'),
    ).toBeUndefined();
    expect(
      editorPresence(payload(4), path, 'A😀BC')?.from,
    ).toBe(5);
  });
});

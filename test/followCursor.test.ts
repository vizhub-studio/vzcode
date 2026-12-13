import { afterEach, expect, it, vi } from 'vitest';
import { followCursor } from '../src/client/CodeEditor/followCursor';

afterEach(() => {
  vi.unstubAllGlobals();
});

it('waits for the target file and cancels obsolete frames', () => {
  const frames = new Map<number, FrameRequestCallback>();
  let next = 0;
  vi.stubGlobal(
    'requestAnimationFrame',
    (cb: FrameRequestCallback) => {
      frames.set(++next, cb);
      return next;
    },
  );
  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    frames.delete(id);
  });
  const scroll = vi.fn();
  const target = {
    presenceId: 'one',
    username: 'Ada',
    fileId: 'b',
    cursor: 7,
  };
  followCursor(target, 'a', scroll);
  followCursor(undefined, 'b', scroll);
  followCursor({ ...target, cursor: -1 }, 'b', scroll);
  expect(frames.size).toBe(0);

  const stop = followCursor(target, 'b', scroll);
  expect(frames.size).toBe(1);
  stop();
  expect(frames.size).toBe(0);
  followCursor(
    { ...target, presenceId: 'two', cursor: 0 },
    'b',
    scroll,
  );
  frames.forEach((cb) => cb(0));
  expect(scroll).toHaveBeenCalledTimes(1);
  expect(scroll).toHaveBeenCalledWith(0);
});

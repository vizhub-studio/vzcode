import type { PresenceIndicator } from '../../types';

// Each effect owns one frame. Cleanup on switching targets,
// leaving the file or taking over cancels pending movement.
export const followCursor = (
  target: PresenceIndicator | undefined,
  fileId: string,
  scroll: (position: number) => void,
) => {
  const position = target?.cursor;
  if (
    !target ||
    target.fileId !== fileId ||
    !Number.isSafeInteger(position) ||
    position < 0
  )
    return;

  const frame = requestAnimationFrame(() =>
    scroll(position),
  );
  return () => cancelAnimationFrame(frame);
};

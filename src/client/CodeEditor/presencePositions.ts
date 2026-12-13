import type { Presence } from '../../types';

// ShareDB JSON1 presence positions count Unicode code points. CodeMirror
// counts UTF-16 code units. Reject invalid offsets instead of clamping.
const valid = (n: unknown): n is number =>
  typeof n === 'number' &&
  Number.isSafeInteger(n) &&
  n >= 0;

export const toPresencePosition = (
  text: string,
  offset: number,
): number | undefined => {
  if (!valid(offset) || offset > text.length) return;
  if (
    offset > 0 &&
    offset < text.length &&
    /[\uD800-\uDBFF]/.test(text[offset - 1]) &&
    /[\uDC00-\uDFFF]/.test(text[offset])
  )
    return;
  return Array.from(text.slice(0, offset)).length;
};

export const toEditorPosition = (
  text: string,
  offset: number,
): number | undefined => {
  if (!valid(offset)) return;
  let position = 0,
    count = 0;
  for (const cp of text) {
    if (count === offset) return position;
    count++;
    position += cp.length;
  }
  return count === offset ? position : undefined;
};

export const readPresence = (
  value: unknown,
  path: readonly (string | number)[],
) => {
  if (!value || typeof value !== 'object') return;
  const { start, end, username } = value as Presence;
  if (
    !Array.isArray(start) ||
    !Array.isArray(end) ||
    start.length !== path.length + 1 ||
    end.length !== path.length + 1 ||
    typeof username !== 'string' ||
    !path.every(
      (part, i) => start[i] === part && end[i] === part,
    )
  )
    return;
  const from = start[path.length],
    to = end[path.length];
  if (!valid(from) || !valid(to) || from > to) return;
  return { from, to, username };
};

export const editorPresence = (
  value: unknown,
  path: readonly (string | number)[],
  text: string,
) => {
  const presence = readPresence(value, path);
  if (!presence) return;
  const from = toEditorPosition(text, presence.from),
    to = toEditorPosition(text, presence.to);
  if (from === undefined || to === undefined) return;
  return { ...presence, from, to };
};

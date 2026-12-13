import { useLayoutEffect, useRef } from 'react';
import type { PresenceId } from '../types';
import { readPresence } from './CodeEditor/presencePositions';
import type { VZAction } from './vzReducer';

// One listener for the entire document, even when the
// sidebar is hidden or the destination editor isn't cached.
export const usePresenceAutoFollow = ({
  docPresence,
  dispatch,
  connected,
  localId,
  files,
}: {
  docPresence: any;
  dispatch: React.Dispatch<VZAction>;
  connected?: boolean;
  localId?: PresenceId;
  files: Record<string, unknown> | null;
}) => {
  const currentFiles = useRef(files);
  useLayoutEffect(() => {
    currentFiles.current = files;
  }, [files]);

  const ready = !!files && connected !== false;
  useLayoutEffect(() => {
    dispatch({ type: 'reset_presence' });
    if (!docPresence || !ready) return;

    const receive = (id: PresenceId, presence: unknown) => {
      if (id === localId) return;
      const path = (presence as { start?: unknown[] })
        ?.start;
      const fileId = path?.[1];
      const parsed =
        typeof fileId === 'string'
          ? readPresence(presence, [
              'files',
              fileId,
              'text',
            ])
          : undefined;
      if (
        !parsed ||
        path?.[0] !== 'files' ||
        typeof fileId !== 'string' ||
        !currentFiles.current ||
        !Object.hasOwn(currentFiles.current, fileId)
      ) {
        dispatch({ type: 'presence_left', id });
        return;
      }

      dispatch({
        type: 'update_presence_indicator',
        presenceIndicator: {
          presenceId: id,
          username: parsed.username,
          fileId,
          cursor: parsed.from,
        },
      });
    };

    docPresence.on('receive', receive);
    for (const [id, value] of Object.entries(
      docPresence.remotePresences ?? {},
    )) {
      receive(id, value);
    }
    return () => {
      docPresence.off('receive', receive);
    };
  }, [docPresence, dispatch, ready, localId]);
};

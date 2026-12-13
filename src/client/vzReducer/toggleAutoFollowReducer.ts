import type { VZAction, VZState } from '.';
import { findPane } from './findPane';
import { openTabReducer } from './openTabReducer';

export const toggleAutoFollowReducer = (
  state: VZState,
  action: VZAction,
): VZState => {
  const roster = state.sidebarPresenceIndicators;
  let id = state.followedPresenceId;

  switch (action.type) {
    case 'toggle_auto_follow':
      // A legacy toggle may only start an unambiguous follow.
      id =
        id === null && roster.length === 1
          ? roster[0].presenceId
          : null;
      break;
    case 'follow':
      id = action.id;
      break;
    case 'update_presence_indicator':
      if (action.presenceIndicator.presenceId !== id)
        return state;
      break;
    case 'presence_left':
      if (action.id !== id) return state;
      id = null;
      break;
    case 'reset_presence':
    case 'open_tab':
    case 'close_tabs':
    case 'set_active_file_id':
    case 'set_active_file_left':
    case 'set_active_file_right':
    case 'split_current_pane':
      id = null;
      break;
    default:
      return state;
  }

  const target = roster.find((p) => p.presenceId === id);
  const followedPresenceId = target?.presenceId ?? null;
  const next =
    followedPresenceId === state.followedPresenceId
      ? state
      : { ...state, followedPresenceId };
  if (!target) return next;

  const pane = findPane(next.pane, next.activePaneId);
  if (
    pane.type !== 'leafPane' ||
    pane.activeFileId === target.fileId
  )
    return next;

  // Only direct user navigation goes through the outer
  // reducer's takeover cases above.
  return openTabReducer(next, {
    type: 'open_tab',
    fileId: target.fileId,
    isTransient: true,
  });
};

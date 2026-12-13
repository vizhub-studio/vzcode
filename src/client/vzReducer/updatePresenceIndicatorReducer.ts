import type { VZAction, VZState } from '.';

export const updatePresenceIndicatorReducer = (
  state: VZState,
  action: VZAction,
): VZState => {
  const roster = state.sidebarPresenceIndicators;
  if (action.type === 'reset_presence') {
    return { ...state, sidebarPresenceIndicators: [] };
  }
  if (action.type === 'presence_left') {
    return {
      ...state,
      sidebarPresenceIndicators: roster.filter(
        (p) => p.presenceId !== action.id,
      ),
    };
  }
  if (action.type !== 'update_presence_indicator')
    return state;

  const next = action.presenceIndicator;
  const index = roster.findIndex(
    (p) => p.presenceId === next.presenceId,
  );
  const updated = roster.slice();
  updated[index < 0 ? updated.length : index] = next;
  return { ...state, sidebarPresenceIndicators: updated };
};

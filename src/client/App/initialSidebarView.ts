import type { VZInitialSidebarView } from '../../types';

/**
 * Chooses the sidebar shown when the standalone app first loads.
 * A URL that names a file (`?file=styles.css`) opens the Files
 * panel so the file's tree entry is visible, and so does a
 * server without AI chat; otherwise AI chat is the default.
 */
export const getInitialSidebarViewFromSearch = (
  search: string,
  aiChatEnabled: boolean,
): VZInitialSidebarView => {
  const file = new URLSearchParams(search).get('file');
  return file || !aiChatEnabled ? 'files' : 'ai-chat';
};

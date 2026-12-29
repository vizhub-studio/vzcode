import { describe, expect, it } from 'vitest';
import { getInitialSidebarViewFromSearch } from '../src/client/App/initialSidebarView';
import { createInitialState } from '../src/client/vzReducer/createInitialState';

describe('getInitialSidebarViewFromSearch', () => {
  it('opens Files when a file is named in the URL', () => {
    expect(
      getInitialSidebarViewFromSearch(
        '?file=styles.css',
        true,
      ),
    ).toBe('files');
  });
  it('keeps AI chat when no file is named', () => {
    expect(getInitialSidebarViewFromSearch('', true)).toBe(
      'ai-chat',
    );
    expect(
      getInitialSidebarViewFromSearch('?tabs=abc', true),
    ).toBe('ai-chat');
  });
  it('opens Files when AI chat is not configured', () => {
    expect(getInitialSidebarViewFromSearch('', false)).toBe(
      'files',
    );
  });
  it('ignores an empty file parameter', () => {
    expect(
      getInitialSidebarViewFromSearch('?file=', true),
    ).toBe('ai-chat');
  });
  it('opens Files in the reducer state, not AI chat', () => {
    const state = createInitialState({
      defaultTheme: 'dark' as never,
      initialSidebarView: getInitialSidebarViewFromSearch(
        '?file=styles.css',
        true,
      ),
    });
    expect(state.isAIChatOpen).toBe(false);
    expect(state.isVisualEditorOpen).toBe(false);
  });
});

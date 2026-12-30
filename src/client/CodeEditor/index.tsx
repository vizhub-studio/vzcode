import {
  useRef,
  useLayoutEffect,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import { Username } from '../../types';
import { followCursor } from './followCursor';
import {
  activatePresence,
  deactivatePresence,
} from './json1PresenceBroadcast';
import { toEditorPosition } from './presencePositions';
import {
  editorCacheKey,
  EditorCacheValue,
} from '../useEditorCache';
import { getOrCreateEditor } from './getOrCreateEditor';
import { VZCodeContext } from '../VZCodeContext';
import { InteractRule } from '@replit/codemirror-interact';
import { EditorView } from 'codemirror'; // Import EditorView
import { Diagnostic } from '@codemirror/lint'; // Import Diagnostic
import './style.scss';

// The path in the ShareDB document where the files live.
const filesPath = ['files'];

export const CodeEditor = ({
  customInteractRules,
  aiCopilotEndpoint,
  esLintSource,
  enableBuiltInAIChat = true,
}: {
  customInteractRules?: Array<InteractRule>;
  aiCopilotEndpoint?: string;
  esLintSource: (
    view: EditorView,
  ) => Promise<readonly Diagnostic[]>;
  enableBuiltInAIChat?: boolean;
}) => {
  const {
    activePane,
    activePaneId,
    connected,
    shareDBDoc,
    submitOperation,
    localPresence,
    docPresence,
    username,
    editorCache,
    editorWantsFocus,
    editorNoLongerWantsFocus,
    theme,
    codeEditorRef,
    followedPresenceId,
    sidebarPresenceIndicators,
    followPresence,
    setIsAIChatOpen,
    setAIChatMessage,
  } = useContext(VZCodeContext);

  // Set `doc.data.isInteracting` to `true` when the user is interacting
  // via interactive code widgets (e.g. Alt+drag), and `false` when they are not.
  const interactTimeoutRef = useRef(null);

  const onInteract = useCallback(() => {
    // Set `isInteracting: true` if not already set.
    if (!interactTimeoutRef.current) {
      submitOperation((document) => ({
        ...document,
        isInteracting: true,
      }));
    } else {
      clearTimeout(interactTimeoutRef.current);
    }

    // Set `isInteracting: undefined` after a delay,
    // so that when the runId changes in the future,
    // it will trigger a hard re-run, not a hot reload.
    interactTimeoutRef.current = setTimeout(() => {
      interactTimeoutRef.current = null;

      // This logic deletes the `isInteracting` property from the document
      submitOperation(
        ({
          isInteracting: _isInteracting,
          ...newDocument
        }) => ({
          ...newDocument,
        }),
      );
    }, 800);
  }, [submitOperation]);

  // Track username on a ref, so that we can use it in the
  // presence object's `username` property.
  const usernameRef = useRef<Username>(username);
  usernameRef.current = username;

  const stopFollowing = useCallback(
    () => followPresence(null),
    [followPresence],
  );
  const target = sidebarPresenceIndicators.find(
    (p) => p.presenceId === followedPresenceId,
  );

  // State to hold the editor cache value
  const [editorCacheValue, setEditorCacheValue] =
    useState<EditorCacheValue | null>(null);

  // Get the editor corresponding to the active file.
  // Looks in `editorCache` first, and if not found, creates a new editor.
  useEffect(() => {
    if (!shareDBDoc || !activePane.activeFileId) {
      setEditorCacheValue(null);
      return;
    }
    let isMounted = true;

    const initEditor = async () => {
      const editor = await getOrCreateEditor({
        paneId: activePaneId,
        fileId: activePane.activeFileId,
        shareDBDoc,
        filesPath,
        localPresence,
        docPresence,
        theme,
        onInteract,
        editorCache,
        usernameRef,
        customInteractRules,
        stopFollowing,
        aiCopilotEndpoint,
        esLintSource,
        setIsAIChatOpen,
        setAIChatMessage,
        enableBuiltInAIChat,
        isCurrent: () => isMounted,
      });

      if (isMounted) {
        setEditorCacheValue(editor);
      }
    };

    initEditor().catch((error) => {
      if (isMounted)
        console.error(
          'Editor initialization failed',
          error,
        );
    });

    return () => {
      isMounted = false;
    };
  }, [
    activePane,
    activePaneId,
    stopFollowing,
    shareDBDoc,
    localPresence,
    docPresence,
    theme,
    onInteract,
    editorCache,
    customInteractRules,
    aiCopilotEndpoint,
    esLintSource,
    setIsAIChatOpen,
    setAIChatMessage,
    enableBuiltInAIChat,
  ]);

  const fileId = activePane.activeFileId;
  const currentEditor =
    fileId &&
    editorCacheValue &&
    editorCache.get(
      editorCacheKey(fileId, activePaneId),
    ) === editorCacheValue &&
    editorCacheValue.shareDBDoc === shareDBDoc &&
    editorCacheValue.localPresence === localPresence &&
    editorCacheValue.docPresence === docPresence
      ? editorCacheValue.editor
      : null;

  // Every time the active file switches from one file to another,
  // the editor corresponding to the old file is removed from the DOM,
  // and the editor corresponding to the new file is added to the DOM.
  useLayoutEffect(() => {
    // Guard against cases where page is still loading.
    if (!codeEditorRef.current) return;
    if (!currentEditor || !editorCacheValue) return;

    const codeEditorEl = codeEditorRef.current;

    // Add the editor and apply the prior scroll position to the DOM.
    codeEditorEl.appendChild(editorCacheValue.editor.dom);
    if (connected !== false)
      activatePresence(editorCacheValue.editor);
    editorCacheValue.editor.scrollDOM.scrollTo({
      top: editorCacheValue.scrollPosition ?? 0,
    });

    return () => {
      // Remove the old editor from the DOM and store the current scroll position.
      // This happens every time `activeFileId` changes.
      deactivatePresence(editorCacheValue.editor);
      if (
        editorCacheValue &&
        codeEditorEl?.contains(editorCacheValue.editor.dom)
      ) {
        editorCacheValue.scrollPosition =
          editorCacheValue.editor.scrollDOM.scrollTop;
        codeEditorEl.removeChild(
          editorCacheValue.editor.dom,
        );
      }
    };
  }, [
    codeEditorRef,
    editorCacheValue,
    currentEditor,
    connected,
  ]);

  useEffect(() => {
    if (
      connected !== false &&
      currentEditor?.dom.isConnected
    )
      activatePresence(currentEditor, true);
  }, [currentEditor, username, connected]);

  // Wait for the actual destination editor. An async
  // cache miss can leave the previous view mounted briefly.
  useLayoutEffect(() => {
    if (!editorCacheValue || !target || !fileId) return;
    const key = editorCacheKey(fileId, activePaneId);
    if (editorCache.get(key) !== editorCacheValue) return;
    const view = editorCacheValue.editor;
    return followCursor(target, fileId, (wirePosition) => {
      const position = toEditorPosition(
        view.state.doc.toString(),
        wirePosition,
      );
      if (position === undefined) return;
      if (
        view.dom.isConnected &&
        position <= view.state.doc.length
      ) {
        view.dispatch({
          effects: EditorView.scrollIntoView(position),
        });
      }
    });
  }, [
    target,
    fileId,
    activePaneId,
    editorCache,
    editorCacheValue,
  ]);

  // Focus the editor
  useEffect(() => {
    if (editorWantsFocus && currentEditor) {
      currentEditor.focus();
      editorNoLongerWantsFocus();
    }
  }, [
    editorWantsFocus,
    currentEditor,
    editorNoLongerWantsFocus,
  ]);

  return (
    <div
      className="vz-code-editor"
      ref={codeEditorRef}
      onBeforeInputCapture={
        target ? stopFollowing : undefined
      }
      onPointerDownCapture={
        target ? stopFollowing : undefined
      }
      tabIndex={-1}
    />
  );
};

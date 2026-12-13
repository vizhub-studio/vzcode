import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useRef,
} from 'react';
import {
  FileTree,
  FileTreeFile,
  PresenceIndicator,
} from '../../types';
import { VizFileId } from '@vizhub/viz-types';
import {
  Download,
  Copy,
  ClipboardPlus,
  Trash2,
} from 'lucide-react';
import { OverlayTrigger, Tooltip } from '../ui';
import { getFileTree } from '../getFileTree';
import {
  BugSVG,
  FileSVG,
  FolderSVG,
  GearSVG,
  NewSVG,
  PinSVG,
  QuestionMarkSVG,
  SearchSVG,
  SparklesSVG,
  AdjustmentSVG,
} from '../Icons';
import { MicSVG } from '../Icons/MicSVG';
import { sortFileTree } from '../sortFileTree';
import { SplitPaneResizeContext } from '../SplitPaneResizeContext';
import { VZCodeContext } from '../VZCodeContext';
import { AIChatWrapper } from './AIChatWrapper';
import { assignUserColor } from '../presenceColor';
import { Listing } from './Listing';
import { Search } from './Search';
import { DeleteConfirmationModal } from './DeleteConfirmationModal';
import { useDragAndDrop } from './useDragAndDrop';
import { createAICopyPasteHandlers } from './aiCopyPaste';
import {
  enableLiveKit,
  enableAIChat as enableAIChatFeatureFlag,
} from '../featureFlags';
import { handleAIChatButtonClick } from '../aiChatButtonEvent';
import './styles.scss';
import { VisualEditor } from './VisualEditor';

const enableConnectionStatus = true;

export const VZSidebar = ({
  // Host-provided override so consumers (e.g. VizHub Studio, which has
  // its own top-bar "AI Edit" entry point) can hide the "Edit with AI"
  // sidebar button. Defaults to the compile-time feature flag.
  enableAIChat = enableAIChatFeatureFlag,
  // When set, clicking the button dispatches this custom event instead
  // of opening VZCode's built-in AI chat, letting the host handle it.
  aiChatButtonEvent,
  createFileTooltipText = (
    <>
      <strong>New file</strong>
      {/* TODO verify that Ctrl + Shift + N works - does not work in Linux */}
      <div>(Alt + N or Ctrl + Shift + N)</div>
    </>
  ),
  createDirTooltipText = (
    <div>
      <strong>New Directory</strong>
      {/* TODO consider Alt+D, as Ctrl + Shift + D does not work in Linux */}
      <div>(Ctrl + Shift + D)</div>
    </div>
  ),
  openSettingsTooltipText = (
    <div>
      <strong>Open Settings</strong>
      <div>(Ctrl + Shift + S or Ctrl + ,)</div>
    </div>
  ),
  openKeyboardShortcuts = (
    <div>
      <strong>Keyboard Shortcuts</strong>
      <div>(Ctrl + Shift + K)</div>
    </div>
  ),
  reportBugTooltipText = (
    <div>
      <strong>Report Bug</strong>
      {/* TODO get this keyboard shortcut working? */}
      {/* <div>(Ctrl + Shift + B)</div> */}
    </div>
  ),
  searchToolTipText = (
    <div>
      <strong>Search</strong>
      <div>(Ctrl + Shift + F)</div>
    </div>
  ),
  filesToolTipText = (
    <div>
      <strong>Files</strong>
      <div>(Ctrl + Shift + E)</div>
    </div>
  ),
  enableAutoFollowTooltipText = 'Follow collaborator',
  disableAutoFollowTooltipText = 'Stop following',
  voiceChatToolTipText = (
    <div>
      <strong>Open Voice Chat Menu</strong>
    </div>
  ),
  aiChatToolTipText = (
    <div>
      <strong>Edit with AI</strong>
    </div>
  ),

  visualEditorToolTipText = (
    <div>
      <strong>Visual Editor</strong>
    </div>
  ),
}: {
  createFileTooltipText?: React.ReactNode;
  createDirTooltipText?: React.ReactNode;
  openSettingsTooltipText?: React.ReactNode;
  reportBugTooltipText?: React.ReactNode;
  openKeyboardShortcuts?: React.ReactNode;
  searchToolTipText?: React.ReactNode;
  filesToolTipText?: React.ReactNode;
  enableAutoFollowTooltipText?: React.ReactNode;
  disableAutoFollowTooltipText?: React.ReactNode;
  voiceChatToolTipText?: React.ReactNode;
  aiChatToolTipText?: React.ReactNode;
  visualEditorToolTipText?: React.ReactNode;
  enableAIChat?: boolean;
  aiChatButtonEvent?: string;
}) => {
  const {
    files,
    openTab,
    setIsSettingsOpen,
    setIsDocOpen,
    isSearchOpen,
    setIsSearchOpen,
    isVisualEditorOpen,
    setIsVisualEditorOpen,
    isAIChatOpen,
    setIsAIChatOpen,
    handleOpenCreateFileModal,
    handleOpenCreateDirModal,
    connected,
    pending,
    sidebarRef,
    enableAutoFollow,
    toggleAutoFollow,
    sidebarPresenceIndicators: roster,
    followedPresenceId,
    followPresence,
    setVoiceChatModalOpen,
    submitOperation,
    deleteAllFiles,
  } = useContext(VZCodeContext);

  const fileTree = useMemo(
    () => (files ? sortFileTree(getFileTree(files)) : null),
    [files],
  );
  const handleQuestionMarkClick = useCallback(() => {
    setIsDocOpen(true);
  }, [setIsDocOpen]);
  const handleSettingsClick = useCallback(() => {
    setIsSettingsOpen(true);
  }, [setIsSettingsOpen]);

  // State for AI operation feedback
  const [copyButtonText, setCopyButtonText] =
    useState('Copy for AI');
  const [pasteButtonText, setPasteButtonText] =
    useState('Paste for AI');
  const [exportButtonText, setExportButtonText] =
    useState('Export to ZIP');

  // State for delete all confirmation modal
  const [showDeleteAllModal, setShowDeleteAllModal] =
    useState(false);

  // Create AI copy/paste handlers
  const {
    handleCopyForAI,
    handlePasteForAI,
    handleExportToZip,
  } = useMemo(
    () =>
      createAICopyPasteHandlers(
        files,
        submitOperation,
        setCopyButtonText,
        setPasteButtonText,
        setExportButtonText,
      ),
    [files, submitOperation],
  );

  // Delete all handlers
  const handleDeleteAllClick = useCallback(() => {
    setShowDeleteAllModal(true);
  }, []);

  const handleDeleteAllModalClose = useCallback(() => {
    setShowDeleteAllModal(false);
  }, []);

  const handleDeleteAllConfirm = useCallback(() => {
    setShowDeleteAllModal(false);
    deleteAllFiles();
  }, [deleteAllFiles]);

  const { sidebarWidth, setSidebarView } = useContext(
    SplitPaneResizeContext,
  );

  // On single-click, open the file in a transient tab.
  const handleFileClick = useCallback(
    (fileId: VizFileId) => {
      openTab({ fileId, isTransient: true });
    },
    [openTab],
  );

  // On double-click, open the file in a persistent tab.
  const handleFileDoubleClick = useCallback(
    (fileId: VizFileId) => {
      openTab({ fileId, isTransient: false });
    },
    [openTab],
  );

  // True if files exist.
  const filesExist =
    fileTree &&
    fileTree.children &&
    fileTree.children.length > 0;

  const {
    isDragOver,
    handleDragEnter,
    handleDragOver,
    handleDragLeave,
    handleDrop,
  } = useDragAndDrop();

  const picker = useRef<HTMLDialogElement>(null);
  const selected = roster.find(
    (p) => p.presenceId === followedPresenceId,
  );
  const label = (p: PresenceIndicator) => {
    const matches = roster.filter(
      (other) => other.username === p.username,
    );
    return matches.length > 1
      ? `${p.username} · session ${matches.indexOf(p) + 1}`
      : p.username;
  };

  const [saved, setSaved] = useState(false);
  const [isConnecting, setIsConnecting] = useState(true);
  const previousPendingRef = useRef<boolean>(pending);

  // Handle connection status transitions
  useEffect(() => {
    if (isConnecting && connected) {
      setIsConnecting(false);
    }
  }, [connected, isConnecting]);

  // Handle 'saved' state based on 'pending' transition
  useEffect(() => {
    // Check if 'pending' transitioned from true to false
    if (
      previousPendingRef.current &&
      !pending &&
      connected &&
      !isConnecting
    ) {
      setSaved(true);
      const timer = setTimeout(() => {
        setSaved(false);
      }, 1500); // Reset after 2 seconds
      return () => clearTimeout(timer);
    }
    // Update the ref with the current 'pending' state
    previousPendingRef.current = pending;
  }, [pending, connected, isConnecting]);

  // Automatically adjust sidebar width when view changes
  useEffect(() => {
    setSidebarView(isAIChatOpen);
  }, [isAIChatOpen, setSidebarView]);

  return (
    <div
      className="vz-sidebar"
      style={{ width: sidebarWidth + 'px' }}
    >
      {selected && (
        <div className="vz-follow-status">
          <span role="status">
            Following {label(selected)}
          </span>
          <button
            type="button"
            onClick={() => followPresence(null)}
          >
            Stop
          </button>
        </div>
      )}
      <dialog
        ref={picker}
        className="vz-follow-picker"
        aria-label="Follow collaborator"
      >
        <form method="dialog">
          <strong>Follow collaborator</strong>
          {roster.map((person) => (
            <button
              key={person.presenceId}
              type="submit"
              aria-pressed={person === selected}
              onClick={() =>
                followPresence(person.presenceId)
              }
            >
              <span
                aria-hidden="true"
                style={{
                  color: `rgb(${assignUserColor(person.username)})`,
                }}
              >
                ●
              </span>{' '}
              {label(person)} ·{' '}
              {files?.[person.fileId]?.name}
            </button>
          ))}
          {selected && (
            <button
              type="submit"
              onClick={() => followPresence(null)}
            >
              Stop following
            </button>
          )}
          <button type="submit">Cancel</button>
        </form>
      </dialog>
      <div
        className="full-box"
        ref={sidebarRef}
        tabIndex={-1}
      >
        <div className="sidebar-section-buttons">
          {enableAIChat && (
            <OverlayTrigger
              placement="right"
              overlay={
                <Tooltip id="ai-chat-tooltip">
                  {aiChatToolTipText}
                </Tooltip>
              }
            >
              <button
                type="button"
                id="ai-chat-icon"
                aria-label="AI chat"
                aria-pressed={isAIChatOpen}
                className="vz-icon-button"
                onClick={() =>
                  handleAIChatButtonClick({
                    aiChatButtonEvent,
                    target: window,
                    openAIChat: () => {
                      setIsAIChatOpen(true);
                      setIsSearchOpen(false);
                      setSidebarView(true); // Switch to AI chat view
                    },
                  })
                }
              >
                <SparklesSVG />
              </button>
            </OverlayTrigger>
          )}

          <OverlayTrigger
            placement="right"
            overlay={
              <Tooltip id="files-tooltip">
                {filesToolTipText}
              </Tooltip>
            }
          >
            <button
              type="button"
              id="files-icon"
              aria-label="Files"
              aria-pressed={
                !isAIChatOpen &&
                !isSearchOpen &&
                !isVisualEditorOpen
              }
              className="vz-icon-button"
              onClick={() => {
                setIsSearchOpen(false);
                setIsAIChatOpen(false);
                setIsVisualEditorOpen(false);
                setSidebarView(false); // Switch to files view
              }}
            >
              <FolderSVG />
            </button>
          </OverlayTrigger>

          <OverlayTrigger
            placement="right"
            overlay={
              <Tooltip id="search-tooltip">
                {searchToolTipText}
              </Tooltip>
            }
          >
            <button
              type="button"
              id="search-icon"
              aria-label="Search"
              aria-pressed={isSearchOpen}
              className="vz-icon-button"
              onClick={() => {
                setIsSearchOpen(true);
                setIsAIChatOpen(false);
                setIsVisualEditorOpen(false);
                setSidebarView(false); // Switch to files view (search uses same width as files)
              }}
            >
              <SearchSVG />
            </button>
          </OverlayTrigger>

          <OverlayTrigger
            placement="right"
            overlay={
              <Tooltip id="visual-editor-tooltip">
                {visualEditorToolTipText}
              </Tooltip>
            }
          >
            <button
              type="button"
              id="visual-editor-icon"
              aria-label="Visual editor"
              aria-pressed={isVisualEditorOpen}
              className="vz-icon-button"
              onClick={() => {
                setIsVisualEditorOpen(true);
                setIsAIChatOpen(false);
                setIsSearchOpen(false);
                setSidebarView(false); // Switch to files view width for visual editor
              }}
            >
              <AdjustmentSVG />
            </button>
          </OverlayTrigger>

          <OverlayTrigger
            placement="right"
            overlay={
              <Tooltip id="open-keyboard-shortcuts">
                {openKeyboardShortcuts}
              </Tooltip>
            }
          >
            <button
              type="button"
              id="shortcut-icon"
              aria-label="Keyboard shortcuts"
              className="vz-icon-button"
              onClick={handleQuestionMarkClick}
            >
              <QuestionMarkSVG />
            </button>
          </OverlayTrigger>

          <OverlayTrigger
            placement="right"
            overlay={
              <Tooltip id="report-bug-tooltip">
                {reportBugTooltipText}
              </Tooltip>
            }
          >
            <a
              href="https://github.com/vizhub-core/vzcode/issues/new"
              aria-label="Report a bug"
              target="_blank"
              rel="noopener noreferrer"
            >
              <span
                id="bug-icon"
                className="vz-icon-button"
              >
                <BugSVG />
              </span>
            </a>
          </OverlayTrigger>

          <OverlayTrigger
            placement="right"
            overlay={
              <Tooltip id="open-settings-tooltip">
                {openSettingsTooltipText}
              </Tooltip>
            }
          >
            <button
              type="button"
              id="settings-icon"
              aria-label="Editor settings"
              className="vz-icon-button"
              onClick={handleSettingsClick}
            >
              <GearSVG />
            </button>
          </OverlayTrigger>

          <OverlayTrigger
            placement="right"
            overlay={
              <Tooltip id="create-file-tooltip">
                {createFileTooltipText}
              </Tooltip>
            }
          >
            <button
              type="button"
              id="new-file-icon"
              aria-label="Create file"
              className="vz-icon-button"
              onClick={handleOpenCreateFileModal}
            >
              <NewSVG />
            </button>
          </OverlayTrigger>

          {/*Directory Rename*/}
          <OverlayTrigger
            placement="right"
            overlay={
              <Tooltip id="create-dir-tooltip">
                {createDirTooltipText}
              </Tooltip>
            }
          >
            <button
              type="button"
              id="new-directory-icon"
              aria-label="Create directory"
              className="vz-icon-button"
              onClick={handleOpenCreateDirModal}
            >
              <FileSVG />
            </button>
          </OverlayTrigger>

          {/*Toggle Follow*/}
          <OverlayTrigger
            placement="right"
            overlay={
              <Tooltip id="toggle-auto-follow">
                {enableAutoFollow && roster.length === 1
                  ? disableAutoFollowTooltipText
                  : enableAutoFollowTooltipText}
              </Tooltip>
            }
          >
            <button
              type="button"
              id="auto-focus-icon"
              disabled={!roster.length}
              aria-label={
                roster.length > 1
                  ? 'Choose collaborator to follow'
                  : selected
                    ? 'Stop following'
                    : 'Follow collaborator cursor'
              }
              aria-pressed={enableAutoFollow}
              className={`vz-icon-button${
                enableAutoFollow
                  ? ' vz-color-success-01'
                  : ''
              }`}
              onClick={() => {
                if (roster.length > 1)
                  picker.current?.showModal();
                else toggleAutoFollow();
              }}
            >
              <PinSVG />
            </button>
          </OverlayTrigger>
          {/* Start Voice Chat */}
          {enableLiveKit && (
            <OverlayTrigger
              placement="right"
              overlay={
                <Tooltip id="voice-chat">
                  {voiceChatToolTipText}
                </Tooltip>
              }
            >
              <button
                type="button"
                id="mic-icon"
                aria-label="Voice chat"
                className="vz-icon-button"
                onClick={() => {
                  setVoiceChatModalOpen(true);
                }}
              >
                <MicSVG />
              </button>
            </OverlayTrigger>
          )}
        </div>
        <div
          className="files"
          id="sidebar-view-container"
          onDragEnter={handleDragEnter}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          {isAIChatOpen ? (
            <div className="sidebar-ai-chat">
              <AIChatWrapper />
            </div>
          ) : isSearchOpen ? (
            <div className="sidebar-search">
              <Search />
            </div>
          ) : isVisualEditorOpen ? (
            <div className="sidebar-visual-editor">
              <VisualEditor />
            </div>
          ) : (
            <div className="sidebar-files">
              {isDragOver ? (
                <div className="empty drag-over">
                  <div className="empty-text">
                    It looks like you don&apos;t have any
                    files yet! Click the &quot;Create
                    file&quot; button above to create your
                    first file.
                  </div>
                  <div className="empty-text">
                    Drop files here!
                  </div>
                </div>
              ) : filesExist ? (
                fileTree.children.map((entity) => {
                  const { fileId } = entity as FileTreeFile;
                  const { path } = entity as FileTree;
                  const key = fileId ? fileId : path;
                  return (
                    <Listing
                      key={key}
                      entity={entity}
                      handleFileClick={handleFileClick}
                      handleFileDoubleClick={
                        handleFileDoubleClick
                      }
                    />
                  );
                })
              ) : (
                <div className="empty">
                  <div className="empty-text">
                    It looks like you don&apos;t have any
                    files yet! Click the &quot;Create
                    file&quot; button above to create your
                    first file.
                  </div>
                  <div className="empty-text">
                    Drop files here!
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      {!isAIChatOpen && !isSearchOpen && (
        <div className="ai-buttons">
          {filesExist && (
            <button
              className="ai-button export-button"
              onClick={handleExportToZip}
              title="Export files to ZIP"
            >
              <Download size={14} aria-hidden="true" />
              {exportButtonText}
            </button>
          )}
          {filesExist && (
            <button
              className="ai-button copy-button"
              onClick={handleCopyForAI}
              title="Copy files formatted for AI"
            >
              <Copy size={14} aria-hidden="true" />
              {copyButtonText}
            </button>
          )}

          <button
            className="ai-button paste-button"
            onClick={handlePasteForAI}
            title="Paste files from AI"
          >
            <ClipboardPlus size={14} aria-hidden="true" />
            {pasteButtonText}
          </button>

          {filesExist && (
            <button
              className="ai-button delete-all-button"
              onClick={handleDeleteAllClick}
              title="Delete all files"
            >
              <Trash2 size={14} aria-hidden="true" />
              Delete all files
            </button>
          )}
        </div>
      )}
      {enableConnectionStatus && (
        <div className="connection-status">
          {isConnecting
            ? 'Connecting...'
            : !connected
              ? 'Connection Lost'
              : pending
                ? 'Saving...'
                : saved
                  ? 'Saved.'
                  : 'Connected'}
          <div className="connection">
            <div
              className={`connection-status-indicator ${
                isConnecting
                  ? 'pending'
                  : !connected
                    ? 'disconnected'
                    : pending
                      ? 'pending'
                      : 'connected'
              }`}
            />
          </div>
        </div>
      )}

      {/* Delete All Files Confirmation Modal */}
      {showDeleteAllModal && (
        <DeleteConfirmationModal
          show={showDeleteAllModal}
          onClose={handleDeleteAllModalClose}
          onConfirm={handleDeleteAllConfirm}
          isDirectory={false}
          name="all files"
        />
      )}
    </div>
  );
};

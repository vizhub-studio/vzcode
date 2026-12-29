import { useCallback, useContext } from 'react';
import { getFileId } from '@vizhub/viz-utils';
import { AIChat } from '../../llm-streaming-ui';
import { VZCodeContext } from '../VZCodeContext';
import {
  enableAskMode,
  enableDiffView,
  enableVoiceInput,
} from '../featureFlags';
import { groupModels } from '../../aiChatModels';

/**
 * Bridges VZCode's context into the standalone `AIChat` component.
 *
 * `AIChat` (from `llm-streaming-ui`) is fully controlled and reads no
 * application state. This wrapper supplies the chat state, callbacks,
 * feature flags, and file-link handling from `VZCodeContext`.
 */
export const AIChatWrapper = () => {
  const {
    content,
    aiChatModelConfig,
    selectedAIChatModel,
    setSelectedAIChatModel,
    aiChatFocused,
    aiChatMode,
    aiChatMessage,
    currentChatId,
    selectedChatId,
    setSelectedChatId,
    aiErrorMessage,
    setAIChatMode,
    getStoredAIPrompt,
    setAIChatMessage,
    handleSendMessage,
    setAIErrorMessage,
    navigateMessageHistoryUp,
    navigateMessageHistoryDown,
    resetMessageHistoryNavigation,
    enableMinimalEditFlow,
    additionalWidgets,
    renderChatVoiceInput,
    openTab,
    setIsAIChatOpen,
  } = useContext(VZCodeContext);

  // Open a file referenced by a link inside a diff.
  const handleOpenFile = useCallback(
    (fileName: string) => {
      if (!content) return;
      const fileId = getFileId(content, fileName);
      if (fileId) {
        openTab({ fileId, isTransient: false });
        setIsAIChatOpen(false);
      }
    },
    [content, openTab, setIsAIChatOpen],
  );

  return (
    <AIChat
      modelSelector={
        aiChatModelConfig?.models &&
        aiChatModelConfig.models.length > 1 &&
        setSelectedAIChatModel ? (
          <select
            aria-label="AI chat model"
            className="vz-chat-button ai-chat-model-select"
            value={selectedAIChatModel}
            onChange={(event) =>
              setSelectedAIChatModel(event.target.value)
            }
          >
            {groupModels(aiChatModelConfig.models).map(
              ({ group, models }) => {
                const options = models.map(
                  ({ id, label }) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ),
                );
                return group ? (
                  <optgroup key={group} label={group}>
                    {options}
                  </optgroup>
                ) : (
                  options
                );
              },
            )}
          </select>
        ) : undefined
      }
      content={content}
      aiChatFocused={aiChatFocused}
      aiChatMode={aiChatMode}
      setAIChatMode={setAIChatMode}
      aiChatMessage={aiChatMessage}
      setAIChatMessage={setAIChatMessage}
      aiErrorMessage={aiErrorMessage}
      setAIErrorMessage={setAIErrorMessage}
      currentChatId={currentChatId}
      selectedChatId={selectedChatId}
      setSelectedChatId={setSelectedChatId}
      handleSendMessage={handleSendMessage}
      navigateMessageHistoryUp={navigateMessageHistoryUp}
      navigateMessageHistoryDown={
        navigateMessageHistoryDown
      }
      resetMessageHistoryNavigation={
        resetMessageHistoryNavigation
      }
      getStoredAIPrompt={getStoredAIPrompt}
      onOpenFile={handleOpenFile}
      additionalWidgets={additionalWidgets}
      enableDiffView={enableDiffView}
      enableAskMode={enableAskMode}
      enableVoiceInput={enableVoiceInput}
      renderChatVoiceInput={renderChatVoiceInput}
      enableMinimalEditFlow={enableMinimalEditFlow}
    />
  );
};

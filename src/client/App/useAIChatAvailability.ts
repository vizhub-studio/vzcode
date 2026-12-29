import { useEffect, useState } from 'react';
import type { AIChatModelConfig } from '../../aiChatModels';

export interface AIChatAvailability {
  enabled: boolean;
  modelConfig?: AIChatModelConfig;
}

const TIMEOUT_MS = 5000;

/**
 * Asks the local server whether AI chat is configured.
 * Returns `null` until it answers. If it can't answer, AI chat
 * stays off so that editing files still works.
 */
export const useAIChatAvailability =
  (): AIChatAvailability | null => {
    const [availability, setAvailability] =
      useState<AIChatAvailability | null>(null);

    useEffect(() => {
      let current = true;
      fetch('/ai-chat-models', {
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
        .then((response) =>
          response.ok ? response.json() : null,
        )
        .catch(() => null)
        .then((result) => {
          if (!current) return;
          setAvailability({
            enabled: result?.enabled === true,
            modelConfig: result?.modelConfig ?? undefined,
          });
        });
      return () => {
        current = false;
      };
    }, []);

    return availability;
  };

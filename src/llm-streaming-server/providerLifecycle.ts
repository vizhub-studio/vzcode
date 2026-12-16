import { randomUUID } from 'node:crypto';

export type ProviderAttempt = Readonly<{
  attemptId: string;
  model: string;
}>;

export type ProviderOutcome = ProviderAttempt & {
  outcome: 'unsent' | 'completed' | 'indeterminate';
  generationId?: string;
};

export type ProviderLifecycle = {
  beforeProviderSend: (
    attempt: ProviderAttempt,
  ) => Promise<boolean>;
  onProviderOutcome: (
    result: ProviderOutcome,
  ) => Promise<void> | void;
};

/**
 * One physical client transport invocation per lifecycle. With the SDK's
 * maxRetries set to zero, a second transport invocation is rejected.
 * A rejected pre-send hook is known unsent. After transport invocation,
 * network/stream failures are indeterminate (not proof of zero spend).
 */
export function createProviderAttempt(
  hooks: ProviderLifecycle,
  model: string,
  transport: typeof fetch = globalThis.fetch,
) {
  const attempt = Object.freeze({
    attemptId: randomUUID(),
    model,
  });
  let invoked = false;
  let sent = false;
  let finished = false;
  return {
    fetch: (async (input, init) => {
      if (invoked || finished)
        throw new Error('Provider attempt already used');
      invoked = true;
      if (init?.signal?.aborted)
        throw new Error(
          'Provider request aborted before send',
        );
      if (!(await hooks.beforeProviderSend(attempt)))
        throw new Error('Provider request not authorized');
      sent = true;
      // Do not allow redirects to create unobserved requests.
      return transport(input, {
        ...init,
        redirect: 'error',
      });
    }) as typeof fetch,
    async finish(
      completed: boolean,
      generationId?: string,
    ) {
      if (finished) return;
      finished = true;
      const outcome = !sent
        ? 'unsent'
        : completed
          ? 'completed'
          : 'indeterminate';
      try {
        await hooks.onProviderOutcome({
          ...attempt,
          outcome,
          ...(generationId ? { generationId } : {}),
        });
      } catch {
        // Missing receipt must be reconciled by the host. Never
        // invalidate a completed edit or attempt another provider send.
        console.error(
          '[ProviderLifecycle] Outcome callback failed',
        );
      }
    },
  };
}

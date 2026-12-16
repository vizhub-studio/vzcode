import { describe, expect, it, vi } from 'vitest';
import { createProviderAttempt } from '../src/llm-streaming-server/providerLifecycle.js';

describe('provider lifecycle', () => {
  it('awaits authorization, passes only opaque identity, and emits one receipt', async () => {
    let allow!: (value: boolean) => void;
    const beforeProviderSend = vi.fn(
      (_attempt: { attemptId: string; model: string }) =>
        new Promise<boolean>((resolve) => {
          allow = resolve;
        }),
    );
    const onProviderOutcome = vi.fn();
    const transport = vi.fn(async () => new Response('ok'));
    const attempt = createProviderAttempt(
      { beforeProviderSend, onProviderOutcome },
      'model',
      transport,
    );
    const pending = attempt.fetch('https://example.test', {
      method: 'POST',
      body: 'private',
    });
    expect(transport).not.toHaveBeenCalled();
    allow(true);
    await pending;
    expect(transport).toHaveBeenCalledTimes(1);
    expect(beforeProviderSend).toHaveBeenCalledWith({
      attemptId: expect.any(String),
      model: 'model',
    });
    await expect(
      attempt.fetch('https://example.test'),
    ).rejects.toThrow('already used');
    await attempt.finish(true, 'gen-1');
    await attempt.finish(false);
    expect(onProviderOutcome).toHaveBeenCalledTimes(1);
    expect(onProviderOutcome).toHaveBeenCalledWith({
      ...beforeProviderSend.mock.calls[0][0],
      outcome: 'completed',
      generationId: 'gen-1',
    });
  });
  it('does not send on denied or rejected authorization', async () => {
    for (const beforeProviderSend of [
      vi.fn(async () => false),
      vi.fn(async () => {
        throw new Error('blocked');
      }),
    ]) {
      const onProviderOutcome = vi.fn();
      const transport = vi.fn(async () => new Response());
      const attempt = createProviderAttempt(
        { beforeProviderSend, onProviderOutcome },
        'model',
        transport,
      );
      await expect(
        attempt.fetch('https://example.test'),
      ).rejects.toThrow();
      await attempt.finish(false);
      expect(transport).not.toHaveBeenCalled();
      expect(onProviderOutcome).toHaveBeenCalledWith(
        expect.objectContaining({ outcome: 'unsent' }),
      );
    }
  });
  it('treats network failure and incomplete streams as indeterminate', async () => {
    const onProviderOutcome = vi.fn();
    const attempt = createProviderAttempt(
      {
        beforeProviderSend: async () => true,
        onProviderOutcome,
      },
      'model',
      async () => {
        throw new Error('network');
      },
    );
    await expect(
      attempt.fetch('https://example.test'),
    ).rejects.toThrow('network');
    await attempt.finish(false, 'gen-partial');
    expect(onProviderOutcome).toHaveBeenCalledWith(
      expect.objectContaining({
        outcome: 'indeterminate',
        generationId: 'gen-partial',
      }),
    );
  });
  it('does not fail the edit when terminal delivery fails', async () => {
    const attempt = createProviderAttempt(
      {
        beforeProviderSend: async () => true,
        onProviderOutcome: async () => {
          throw new Error('storage');
        },
      },
      'model',
      async () => new Response(),
    );
    await attempt.fetch('https://example.test');
    await expect(
      attempt.finish(true),
    ).resolves.toBeUndefined();
  });
});

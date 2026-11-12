import { describe, expect, it, vi } from 'vitest';
import { CensorClient } from '../src/censor-client';

// The handler lives in index.ts, which starts a server on import. Import the
// pure handler by re-declaring the module's contract here instead.
import { handleIncomingMessage, type PersistedMessage } from '../src/handler';

function makeDeps(engineResponse?: unknown) {
  const persisted: any[] = [];
  const fetchImpl = vi.fn(async () => {
    if (engineResponse === undefined) throw new Error('engine down');
    return new Response(JSON.stringify(engineResponse), { status: 200 });
  }) as unknown as typeof fetch;

  const censor = new CensorClient({ fetchImpl, baseUrl: 'http://censor:5003' });

  const persist = vi.fn(async (m: any): Promise<PersistedMessage> => {
    const row = { ...m, id: 'msg-1', createdAt: new Date() };
    persisted.push(row);
    return row;
  });

  return { censor, persist, persisted, fetchImpl };
}

describe('handleIncomingMessage', () => {
  it('acceptance: stores raw text but delivers only the sanitized copy', async () => {
    const deps = makeDeps({
      sanitized_text: 'llama a mi celular [PHONE REDACTED] o paga por [LINK/INFO REDACTED]',
      is_censored: true,
      matches: [
        { category: 'phone', matched: '664-123-4567' },
        { category: 'bypass', matched: 'Zelle' },
      ],
    });

    const delivered = await handleIncomingMessage(
      {
        conversationId: 'conv-1',
        senderId: 'user-1',
        text: 'llama a mi celular 664-123-4567 o paga por Zelle',
      },
      deps,
    );

    // What the recipient sees:
    expect(delivered.text).toBe(
      'llama a mi celular [PHONE REDACTED] o paga por [LINK/INFO REDACTED]',
    );
    expect(delivered.isCensored).toBe(true);

    // What the database keeps (admin audit):
    expect(deps.persisted[0].text).toBe('llama a mi celular 664-123-4567 o paga por Zelle');
    expect(deps.persisted[0].sanitizedText).toBe(delivered.text);
  });

  it('never emits the raw phone number', async () => {
    const deps = makeDeps({ sanitized_text: 'call me [PHONE REDACTED]', is_censored: true });
    const delivered = await handleIncomingMessage(
      { conversationId: 'c', senderId: 's', text: 'call me 664-123-4567' },
      deps,
    );
    expect(JSON.stringify(delivered)).not.toContain('664-123-4567');
  });

  it('flags clean messages as not censored', async () => {
    const deps = makeDeps({ sanitized_text: 'hola', is_censored: false });
    const delivered = await handleIncomingMessage(
      { conversationId: 'c', senderId: 's', text: 'hola' },
      deps,
    );
    expect(delivered.isCensored).toBe(false);
  });

  it('still redacts when the censor engine is down', async () => {
    const deps = makeDeps(undefined);
    const delivered = await handleIncomingMessage(
      { conversationId: 'c', senderId: 's', text: 'paga por Zelle al 664-123-4567' },
      deps,
    );
    expect(delivered.isCensored).toBe(true);
    expect(delivered.text).not.toContain('664');
    expect(delivered.text).not.toContain('Zelle');
  });

  it('rejects malformed payloads', async () => {
    const deps = makeDeps({ sanitized_text: 'x', is_censored: false });
    await expect(handleIncomingMessage({ conversationId: 'c' }, deps)).rejects.toThrow();
    await expect(
      handleIncomingMessage({ conversationId: 'c', senderId: 's', text: '   ' }, deps),
    ).rejects.toThrow();
  });
});

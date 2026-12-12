import { describe, expect, it, vi } from 'vitest';
import { decryptPageToken, encryptPageToken } from '../src/modules/messenger/messenger.crypto.js';
import { MetaApiError, createMetaClient } from '../src/modules/messenger/meta.client.js';

const KEY = Buffer.alloc(32, 7).toString('base64');
const response = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

describe('Messenger token encryption', () => {
  it('encrypts tokens with AES-GCM and rejects tampering', () => {
    const encrypted = encryptPageToken('page-secret-token', KEY);
    expect(encrypted.ciphertext.toString()).not.toContain('page-secret-token');
    expect(decryptPageToken(encrypted, KEY)).toBe('page-secret-token');
    const damaged = { ...encrypted, authTag: Buffer.alloc(16) };
    expect(() => decryptPageToken(damaged, KEY)).toThrow(
      expect.objectContaining({ code: 'CHANNEL_CREDENTIAL_INVALID' }),
    );
  });
});

describe('Meta Graph API client', () => {
  it('verifies the configured Page identity and sends the token only as a bearer header', async () => {
    const fetchImpl = vi.fn(async () => response({ id: '123', name: 'Test Page' }));
    const meta = createMetaClient({ version: 'v27.0', fetchImpl });
    await expect(meta.verifyPage('123', 'secret')).resolves.toEqual({
      id: '123',
      name: 'Test Page',
    });
    const [url, options] = fetchImpl.mock.calls[0];
    expect(String(url)).toBe('https://graph.facebook.com/v27.0/me?fields=id%2Cname');
    expect(options.headers.Authorization).toBe('Bearer secret');
    expect(String(url)).not.toContain('secret');
  });

  it('maps Page conversations and reads bounded cursor pages', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(
        response({
          data: [
            { id: 'cv-1', updated_time: '2026-12-12T10:00:00+0000', participants: { data: [] } },
          ],
          paging: { next: 'https://graph.facebook.com/next', cursors: { after: 'cursor-1' } },
        }),
      )
      .mockResolvedValueOnce(response({ data: [], paging: {} }));
    const meta = createMetaClient({ version: 'v27.0', fetchImpl });
    const conversations = await meta.listConversations('123', 'secret');
    expect(conversations[0]).toMatchObject({
      id: 'cv-1',
      participants: [],
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(String(fetchImpl.mock.calls[1][0])).toContain('after=cursor-1');
  });

  it('retries transient reads a bounded number of times', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(response({ error: { code: 1 } }, 503))
      .mockResolvedValueOnce(response({ id: '123', name: 'Test Page' }));
    const meta = createMetaClient({ version: 'v27.0', fetchImpl });
    await expect(meta.verifyPage('123', 'secret')).resolves.toMatchObject({ id: '123' });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('never retries ambiguous send failures', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error('socket timeout');
    });
    const meta = createMetaClient({ version: 'v27.0', fetchImpl });
    await expect(meta.sendText('123', 'psid', 'Hello', 'secret')).rejects.toMatchObject({
      code: 'META_UNAVAILABLE',
      transient: true,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('requests only the contact name and returns null when Meta withholds the profile', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(response({ first_name: ' Ada\u0007', last_name: 'Lovelace', id: '9' }))
      .mockResolvedValueOnce(response({}));
    const meta = createMetaClient({ version: 'v27.0', fetchImpl });
    await expect(meta.getUserName('7001', 'page-secret')).resolves.toBe('Ada Lovelace');
    await expect(meta.getUserName('7001', 'page-secret')).resolves.toBeNull();
    const [url, options] = fetchImpl.mock.calls[0];
    expect(String(url)).toBe('https://graph.facebook.com/v27.0/7001?fields=first_name%2Clast_name');
    expect(String(url)).not.toContain('page-secret');
    expect(options.headers.Authorization).toBe('Bearer page-secret');
  });

  it('rejects unversioned Graph API configuration', () => {
    expect(() => createMetaClient({ version: 'https://graph.facebook.com' })).toThrow(
      /Invalid Meta Graph API version/,
    );
    expect(MetaApiError).toBeTypeOf('function');
  });
});

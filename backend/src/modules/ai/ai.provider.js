/**
 * Server-side adapter for an OpenAI-compatible chat completions API. Only allowlisted providers
 * with fixed HTTPS base URLs are reachable: no request URL is ever built from user input.
 */
export const PROVIDER_BASE_URLS = Object.freeze({
  groq: 'https://api.groq.com/openai/v1/',
});

const MAX_RESPONSE_CHARS = 64_000;

export class AiProviderError extends Error {
  /**
   * @param {'AI_RATE_LIMITED'|'AI_TIMEOUT'|'AI_MODEL_UNAVAILABLE'|'AI_PROVIDER_ERROR'|'AI_INVALID_RESPONSE'} code
   * @param {{ status?: number, retryAfterSeconds?: number }} [details]
   */
  constructor(code, details = {}) {
    super('AI provider request failed.');
    this.name = 'AiProviderError';
    this.code = code;
    this.status = details.status ?? 0;
    this.retryAfterSeconds = details.retryAfterSeconds;
  }
}

function retryAfter(response) {
  const seconds = Number(response.headers.get('retry-after'));
  return Number.isFinite(seconds) && seconds > 0 ? Math.min(Math.ceil(seconds), 3600) : undefined;
}

async function readJson(response) {
  const text = await response.text();
  if (text.length > MAX_RESPONSE_CHARS) throw new AiProviderError('AI_INVALID_RESPONSE');
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function mapHttpError(response, body) {
  const status = response.status;
  const providerCode = String(body?.error?.code ?? '');
  if (status === 429) {
    return new AiProviderError('AI_RATE_LIMITED', {
      status,
      retryAfterSeconds: retryAfter(response),
    });
  }
  if (
    status === 404 ||
    providerCode === 'model_not_found' ||
    providerCode === 'model_decommissioned'
  ) {
    return new AiProviderError('AI_MODEL_UNAVAILABLE', { status });
  }
  return new AiProviderError('AI_PROVIDER_ERROR', { status });
}

/**
 * @param {import('../../config/env.js').AiConfig} ai
 * @param {{ fetchImpl?: typeof fetch }} [options]
 */
export function createAiProvider(ai, { fetchImpl = (...args) => fetch(...args) } = {}) {
  const base = PROVIDER_BASE_URLS[ai.provider];
  if (!ai.configured || !base) throw new TypeError('AI provider is not configured.');

  async function call(path, init) {
    let response;
    try {
      response = await fetchImpl(new URL(path, base), {
        ...init,
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${ai.apiKey}`,
          ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        },
        redirect: 'error',
        signal: AbortSignal.timeout(ai.timeoutMs),
      });
    } catch (error) {
      if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
        throw new AiProviderError('AI_TIMEOUT');
      }
      throw new AiProviderError('AI_PROVIDER_ERROR');
    }
    let body;
    try {
      body = await readJson(response);
    } catch (error) {
      if (error instanceof AiProviderError) throw error;
      if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
        throw new AiProviderError('AI_TIMEOUT');
      }
      throw new AiProviderError('AI_PROVIDER_ERROR');
    }
    if (!response.ok) throw mapHttpError(response, body);
    if (!body || typeof body !== 'object') throw new AiProviderError('AI_INVALID_RESPONSE');
    return body;
  }

  return {
    model: ai.model,

    /** Model IDs this key can use, for verifying AI_MODEL. */
    async listModels() {
      const body = await call('models', { method: 'GET' });
      if (!Array.isArray(body.data)) throw new AiProviderError('AI_INVALID_RESPONSE');
      return body.data
        .map((model) => model?.id)
        .filter((id) => typeof id === 'string')
        .sort();
    },

    /**
     * One JSON-mode completion. No tools are ever offered to the model.
     * @param {{ system: string, user: string }} prompt
     * @returns {Promise<{ content: string, promptTokens?: number, completionTokens?: number }>}
     */
    async complete({ system, user }) {
      const body = await call('chat/completions', {
        method: 'POST',
        body: JSON.stringify({
          model: ai.model,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
          temperature: 0.2,
          max_completion_tokens: ai.maxOutputTokens,
          response_format: { type: 'json_object' },
          ...(ai.reasoningEffort
            ? { reasoning_effort: ai.reasoningEffort, reasoning_format: 'hidden' }
            : {}),
        }),
      });
      const choice = body.choices?.[0];
      const content = choice?.message?.content;
      if (typeof content !== 'string' || content.length === 0) {
        throw new AiProviderError('AI_INVALID_RESPONSE');
      }
      if (choice.finish_reason === 'length') throw new AiProviderError('AI_INVALID_RESPONSE');
      const usage = body.usage ?? {};
      const count = (value) => (Number.isSafeInteger(value) && value >= 0 ? value : undefined);
      return {
        content,
        promptTokens: count(usage.prompt_tokens),
        completionTokens: count(usage.completion_tokens),
      };
    },
  };
}

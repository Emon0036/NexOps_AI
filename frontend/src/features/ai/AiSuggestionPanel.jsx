import { Copy, RefreshCw, Sparkles, TextCursorInput } from 'lucide-react';
import { useState } from 'react';
import { useResource } from '../../shared/lib/useResource.js';
import { Button } from '../../shared/ui/Button.jsx';
import { aiErrorMessage, getAiSettings, requestSuggestion } from './aiApi.js';
import { SuggestionView } from './SuggestionView.jsx';

/**
 * AI reply suggestions for one conversation. A person must put the draft in the reply box,
 * edit it if needed and press Send: nothing here sends a message. Drafting is therefore never
 * locked by send-safety states (e.g. an unknown-delivery reply awaiting review): `disabled`
 * blocks drafting itself, while `useDisabled` only blocks putting the draft in the reply box.
 */
export function AiSuggestionPanel({
  businessId,
  conversationId,
  disabled,
  useDisabled = false,
  onUse,
  drafts,
  latestMessageId,
}) {
  const settings = useResource(`ai:settings:${businessId}`, (signal) =>
    getAiSettings(businessId, signal),
  );
  const owner = `${businessId}:${conversationId}`;
  const state = drafts.entry.owner === owner ? drafts.entry.state : { status: 'idle' };
  const setState = (next) =>
    drafts.setEntry((current) =>
      next.status === 'loading' || current.owner === owner ? { owner, state: next } : current,
    );
  const [copied, setCopied] = useState(false);

  if (settings.status === 'loading') {
    return (
      <p className="mb-2 text-[11px] text-muted" role="status">
        Loading AI reply suggestions…
      </p>
    );
  }
  if (settings.status === 'error') {
    return (
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2" role="alert">
        <p className="text-[11px] text-danger">
          AI reply suggestions couldn’t be loaded. Reply yourself or try again.
        </p>
        <Button size="sm" icon={<RefreshCw />} onClick={settings.reload}>
          Retry
        </Button>
      </div>
    );
  }
  const { provider, settings: ai } = settings.data;
  if (!provider.available) {
    return <p className="mb-2 text-[11px] text-muted">AI reply suggestions are not configured.</p>;
  }
  if (!ai.enabled) {
    return (
      <p className="mb-2 text-[11px] text-muted">
        AI reply suggestions are off. The owner can turn them on in AI Assistant.
      </p>
    );
  }

  async function generate() {
    // Remember which message this draft answers: if a newer customer message arrives while
    // drafting (or afterwards), the draft is stale and must not be used as if it were current.
    const basedOnMessageId = latestMessageId ?? null;
    setState({ status: 'loading', basedOnMessageId });
    setCopied(false);
    try {
      const { suggestion } = await requestSuggestion(businessId, conversationId);
      setState({ status: 'ready', suggestion, basedOnMessageId });
    } catch (error) {
      setState({ status: 'error', message: aiErrorMessage(error), basedOnMessageId });
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(state.suggestion.reply);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  const loading = state.status === 'loading';
  const stale =
    (state.status === 'ready' || state.status === 'loading') &&
    latestMessageId !== null &&
    latestMessageId !== undefined &&
    state.basedOnMessageId !== null &&
    state.basedOnMessageId !== undefined &&
    String(state.basedOnMessageId) !== String(latestMessageId);
  return (
    <section
      className="mb-3 rounded-ui border border-line bg-surface-2 p-3"
      aria-label="AI reply suggestion"
      aria-busy={loading}
    >
      {state.status === 'idle' && (
        <Button size="sm" icon={<Sparkles />} onClick={generate} disabled={disabled}>
          Suggest a reply
        </Button>
      )}
      {loading && !stale && (
        <p className="text-xs text-muted" role="status">
          Drafting a suggestion…
        </p>
      )}
      {stale && (
        <div className="flex flex-wrap items-center justify-between gap-2" role="alert">
          <p className="text-xs text-warning">
            A newer message arrived, so this draft may be out of date.
          </p>
          <Button size="sm" icon={<RefreshCw />} onClick={generate} disabled={disabled}>
            Regenerate
          </Button>
        </div>
      )}
      {state.status === 'error' && (
        <div className="flex flex-wrap items-center justify-between gap-2" role="alert">
          <p className="text-xs text-danger">{state.message}</p>
          <Button size="sm" icon={<RefreshCw />} onClick={generate} disabled={disabled}>
            Try again
          </Button>
        </div>
      )}
      {state.status === 'ready' && !stale && (
        <>
          <SuggestionView suggestion={state.suggestion} />
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="primary"
              icon={<TextCursorInput />}
              onClick={() => onUse(state.suggestion.reply)}
              disabled={disabled || useDisabled}
            >
              Use in reply
            </Button>
            <Button size="sm" icon={<RefreshCw />} onClick={generate} disabled={disabled}>
              Regenerate
            </Button>
            <Button size="sm" variant="ghost" icon={<Copy />} onClick={copy}>
              {copied ? 'Copied' : 'Copy'}
            </Button>
          </div>
        </>
      )}
    </section>
  );
}

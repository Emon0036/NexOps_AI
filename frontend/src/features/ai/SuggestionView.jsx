import { AlertTriangle } from 'lucide-react';
import { AIBadge } from '../../shared/ui/Badge.jsx';

/**
 * Shows one AI draft as plain text (React escapes it; the server strips HTML as well). The
 * draft is never sent from here.
 */
export function SuggestionView({ suggestion, label = 'AI draft: check before sending' }) {
  return (
    <div className="space-y-2">
      <AIBadge label={label} />
      <p className="text-[13.5px] whitespace-pre-wrap" data-testid="ai-suggestion-text">
        {suggestion.reply}
      </p>
      {suggestion.needsHuman && (
        <p className="flex items-start gap-1.5 text-xs text-warning" role="note">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span>Needs a person to check{suggestion.reason ? `: ${suggestion.reason}` : '.'}</span>
        </p>
      )}
      {!suggestion.needsHuman && suggestion.reason && (
        <p className="text-xs text-muted">{suggestion.reason}</p>
      )}
      {suggestion.sources?.length > 0 && (
        <p className="text-xs text-muted">
          Based on: {suggestion.sources.map((source) => source.label).join(', ')}
        </p>
      )}
    </div>
  );
}

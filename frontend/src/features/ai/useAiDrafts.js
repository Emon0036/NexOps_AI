import { useState } from 'react';

/**
 * Holds AI draft state in the parent (the inbox), tied to one business and conversation, so a
 * re-render or remount cannot drop a draft and a late answer never lands on another
 * conversation.
 */
export function useAiDrafts() {
  const [entry, setEntry] = useState({ owner: null, state: { status: 'idle' } });
  return { entry, setEntry };
}

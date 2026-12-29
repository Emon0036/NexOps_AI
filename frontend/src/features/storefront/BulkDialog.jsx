import { useState } from 'react';
import { describeAuthError } from '../auth/authErrors.js';
import { FormAlert } from '../auth/FormAlert.jsx';
import { Button } from '../../shared/ui/Button.jsx';
import { Modal } from '../../shared/ui/Dialog.jsx';
import { AssignmentFields } from './AssignmentFields.jsx';
import { BLOCK_REASONS } from './storeCatalog.js';
import { bulkUpdate } from './storefrontApi.js';

const TITLES = {
  assign: 'Add to collections or Pages',
  publish: 'Show in the store',
  unpublish: 'Hide from the store',
};
const VERBS = { assign: 'Add', publish: 'Show', unpublish: 'Hide' };

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * Applies one action to the selected items in two steps: a preview that changes nothing and
 * lists what would be skipped, then the change itself.
 */
export function BulkDialog({ businessId, items, action, catalog, onClose, onDone }) {
  const [assigned, setAssigned] = useState({ collectionIds: [], pageLinkIds: [] });
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const needsTargets = action === 'assign';
  const hasTargets = assigned.collectionIds.length + assigned.pageLinkIds.length > 0;

  async function send(previewOnly) {
    setPending(true);
    setError('');
    try {
      const body = { action, items, preview: previewOnly, ...(needsTargets ? assigned : {}) };
      const result = await bulkUpdate(businessId, body);
      if (previewOnly) setPreview(result.results);
      else onDone(result.results);
    } catch (e) {
      setError(describeAuthError(e).message);
    }
    setPending(false);
  }

  const ready = preview?.filter((r) => r.ok) ?? [];
  const skipped = preview?.filter((r) => !r.ok) ?? [];

  return (
    <Modal
      open
      onClose={onClose}
      title={TITLES[action]}
      desc={`${plural(items.length, 'item')} selected`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          {preview ? (
            <Button
              variant="primary"
              loading={pending}
              disabled={ready.length === 0}
              onClick={() => send(false)}
            >
              {`${VERBS[action]} ${plural(ready.length, 'item')}`}
            </Button>
          ) : (
            <Button
              variant="primary"
              loading={pending}
              disabled={needsTargets && !hasTargets}
              onClick={() => send(true)}
            >
              Check items
            </Button>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {error && <FormAlert message={error} />}
        {needsTargets && (
          <AssignmentFields
            catalog={catalog}
            collectionIds={assigned.collectionIds}
            pageLinkIds={assigned.pageLinkIds}
            onChange={(next) => {
              setAssigned(next);
              setPreview(null);
            }}
          />
        )}
        {!needsTargets && !preview && (
          <p className="text-[13px] text-muted">
            Check the selection first. Nothing changes until you confirm.
          </p>
        )}
        {preview && (
          <div role="status" className="flex flex-col gap-2 text-[13px]">
            <p>
              {ready.length > 0
                ? `${plural(ready.length, 'item')} will change.`
                : 'None of the selected items can change.'}
            </p>
            {skipped.length > 0 && (
              <div>
                <p className="font-medium">{`${plural(skipped.length, 'item')} will be skipped:`}</p>
                <ul className="mt-1 list-disc pl-5 text-muted">
                  {skipped.map((r) => (
                    <li key={r.productId ?? r.listingId}>
                      {`${r.name ?? 'Unknown item'}: ${BLOCK_REASONS[r.reason] ?? r.reason}`}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}

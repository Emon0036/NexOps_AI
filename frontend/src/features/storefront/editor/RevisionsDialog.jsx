import { useState } from 'react';
import { useResource } from '../../../shared/lib/useResource.js';
import { Badge } from '../../../shared/ui/Badge.jsx';
import { Button } from '../../../shared/ui/Button.jsx';
import { Modal } from '../../../shared/ui/Dialog.jsx';
import { ErrorState } from '../../../shared/ui/states.jsx';
import { listThemeRevisions } from '../storefrontApi.js';

const KIND_LABELS = {
  save: 'Saved',
  restore: 'Restored',
  reset: 'Reset to NOVARA',
};

const when = (iso) =>
  new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(iso),
  );

/** Every saved version of the theme. Restoring copies one into a new draft; nothing is lost. */
export function RevisionsDialog({ open, onClose, businessId, version, onRestore, dirty }) {
  const resource = useResource(open ? `theme-revisions:${businessId}:${version}` : null, (signal) =>
    listThemeRevisions(businessId, signal),
  );
  const [pending, setPending] = useState(null);

  async function restore(revision) {
    setPending(revision.id);
    await onRestore(revision);
    setPending(null);
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title="Version history"
      desc="Restoring a version makes a new draft from it. Publish the draft to put it live."
      footer={<Button onClick={onClose}>Close</Button>}
    >
      {dirty && (
        <p className="mb-3 rounded-ui bg-warning-subtle px-3 py-2 text-[13px]">
          You have unsaved changes. Restoring replaces them; save first to keep them as a version.
        </p>
      )}
      {resource.status === 'loading' && (
        <p className="py-6 text-[13px] text-muted">Loading versions…</p>
      )}
      {resource.status === 'error' && (
        <ErrorState
          body="Versions couldn't be loaded."
          action={<Button onClick={resource.reload}>Try again</Button>}
        />
      )}
      {resource.status === 'ready' && (
        <ol className="grid divide-y divide-line">
          {resource.data.revisions.map((revision) => (
            <li key={revision.id} className="flex items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 text-[13px] font-medium">
                  Version {revision.number}
                  {revision.isPublished && (
                    <Badge tone="success" dot>
                      Live
                    </Badge>
                  )}
                  {revision.isDraft && <Badge tone="neutral">Current draft</Badge>}
                </p>
                <p className="text-xs text-muted">
                  {KIND_LABELS[revision.kind]}
                  {revision.sourceNumber ? ` from version ${revision.sourceNumber}` : ''}
                  {revision.createdBy ? ` by ${revision.createdBy}` : ''},{' '}
                  {when(revision.createdAt)}
                </p>
              </div>
              {!revision.isDraft && (
                <Button
                  size="sm"
                  loading={pending === revision.id}
                  onClick={() => restore(revision)}
                  aria-label={`Restore version ${revision.number}`}
                >
                  Restore
                </Button>
              )}
            </li>
          ))}
        </ol>
      )}
    </Modal>
  );
}

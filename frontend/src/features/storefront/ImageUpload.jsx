import { ImagePlus, Trash2 } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { describeAuthError } from '../auth/authErrors.js';
import { Button } from '../../shared/ui/Button.jsx';
import { IMAGE_ACCEPT, imageProblem, uploadImage } from './storefrontApi.js';

/**
 * A button that uploads one image and reports the stored media ({ id, url, width, height }).
 * Validation happens again on the server, which also strips metadata.
 */
export function UploadButton({ businessId, onUploaded, onError, label, disabled, size = 'sm' }) {
  const inputRef = useRef(null);
  const [pending, setPending] = useState(false);

  async function onPick(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const problem = imageProblem(file);
    if (problem) {
      onError(problem);
      return;
    }
    setPending(true);
    try {
      const { media } = await uploadImage(businessId, file);
      onError('');
      onUploaded(media);
    } catch (error) {
      onError(describeAuthError(error).message);
    }
    setPending(false);
  }

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept={IMAGE_ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={onPick}
      />
      <Button
        size={size}
        icon={<ImagePlus aria-hidden="true" />}
        loading={pending}
        disabled={disabled}
        onClick={() => inputRef.current?.click()}
      >
        {pending ? 'Uploading' : label}
      </Button>
    </>
  );
}

/** Logo or hero picker: current image, replace and remove. */
export function ImageField({ label, hint, value, onChange, businessId, disabled, shape = 'wide' }) {
  const [error, setError] = useState('');
  const messageId = useId();
  return (
    <div className="flex flex-col gap-1.5" role="group" aria-labelledby={`${messageId}-label`}>
      <span id={`${messageId}-label`} className="text-[13px] font-bold">
        {label} <span className="font-normal text-muted">(optional)</span>
      </span>
      <div className="flex flex-wrap items-center gap-3">
        <div
          className={
            shape === 'square'
              ? 'grid size-16 shrink-0 place-items-center overflow-hidden rounded-ui border border-line bg-surface-2'
              : 'grid h-16 w-28 shrink-0 place-items-center overflow-hidden rounded-ui border border-line bg-surface-2'
          }
        >
          {value ? (
            <img
              src={value.url}
              alt={`Current ${label.toLowerCase()}`}
              className={
                shape === 'square' ? 'size-full object-contain p-1' : 'size-full object-cover'
              }
            />
          ) : (
            <span className="text-[11px] text-subtle">None</span>
          )}
        </div>
        <UploadButton
          businessId={businessId}
          label={value ? 'Replace' : 'Upload'}
          disabled={disabled}
          onError={setError}
          onUploaded={(media) => onChange({ id: media.id, url: media.url })}
        />
        {value && (
          <Button
            size="sm"
            variant="ghost"
            icon={<Trash2 aria-hidden="true" />}
            disabled={disabled}
            onClick={() => onChange(null)}
          >
            Remove
          </Button>
        )}
      </div>
      <span
        id={messageId}
        role={error ? 'alert' : undefined}
        className={error ? 'text-xs text-danger' : 'text-xs text-muted'}
      >
        {error || hint}
      </span>
    </div>
  );
}

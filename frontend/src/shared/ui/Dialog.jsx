import { X } from 'lucide-react';
import { useId } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../lib/cn.js';
import { useFocusTrap } from '../lib/useFocusTrap.js';
import { Button } from './Button.jsx';

const modalSizes = { sm: 'sm:max-w-md', md: 'sm:max-w-xl', lg: 'sm:max-w-3xl' };

/**
 * Accessible modal dialog: labelled, focus-trapped, closes on Escape or backdrop click.
 * @param {{ open: boolean, onClose: () => void, title: string, desc?: import('react').ReactNode, footer?: import('react').ReactNode, size?: 'sm'|'md'|'lg', children: import('react').ReactNode }} props
 */
export function Modal({ open, onClose, title, desc, footer, size = 'md', children }) {
  const titleId = useId();
  const descId = useId();
  const ref = useFocusTrap(open, onClose);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6">
      <div
        className="absolute inset-0 animate-fade-in bg-overlay"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={desc ? descId : undefined}
        tabIndex={-1}
        className={cn(
          'relative flex max-h-[92vh] w-full animate-pop-in flex-col overflow-hidden rounded-t-3xl border-[1.5px] border-edge bg-surface shadow-pop outline-none sm:rounded-card',
          modalSizes[size],
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b border-dashed border-line-strong px-5 py-4">
          <div>
            <h2 id={titleId} className="font-head text-xl leading-snug font-semibold">
              {title}
            </h2>
            {desc && (
              <div id={descId} className="mt-0.5 text-xs text-muted">
                {desc}
              </div>
            )}
          </div>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onClose}
            aria-label="Close dialog"
            className="-mt-1 -mr-2"
          >
            <X aria-hidden="true" />
          </Button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && (
          <div className="flex items-center justify-end gap-2 border-t border-line bg-surface-2/60 px-5 py-3">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

/**
 * Side panel used for mobile navigation and secondary details.
 * @param {{ open: boolean, onClose: () => void, title: string, side?: 'left'|'right', className?: string, children: import('react').ReactNode }} props
 */
export function Drawer({ open, onClose, title, side = 'right', className, children }) {
  const ref = useFocusTrap(open, onClose);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50">
      <div
        className="absolute inset-0 animate-fade-in bg-overlay"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className={cn(
          'absolute inset-y-0 flex w-full flex-col bg-surface shadow-pop outline-none',
          side === 'left'
            ? 'left-0 animate-pop-in border-r-[1.5px] border-edge'
            : 'right-0 animate-slide-in border-l-[1.5px] border-edge',
          className,
        )}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}

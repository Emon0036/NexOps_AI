import { CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const ToastContext = createContext(null);
const TOAST_DURATION_MS = 4500;

const icons = {
  success: <CheckCircle2 className="mt-0.5 size-4 text-success" aria-hidden="true" />,
  error: <XCircle className="mt-0.5 size-4 text-danger" aria-hidden="true" />,
  info: <Info className="mt-0.5 size-4 text-info" aria-hidden="true" />,
};

/** Provides `useToast()` and renders the toast stack in a polite live region. */
export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const nextId = useRef(0);

  const dismiss = useCallback((id) => {
    setToasts((list) => list.filter((toast) => toast.id !== id));
  }, []);

  const toast = useCallback(
    ({ title, body, tone = 'success' }) => {
      nextId.current += 1;
      const id = nextId.current;
      setToasts((list) => [...list, { id, title, body, tone }]);
      setTimeout(() => dismiss(id), TOAST_DURATION_MS);
    },
    [dismiss],
  );

  const value = useMemo(() => ({ toast }), [toast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      {createPortal(
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed right-4 bottom-4 z-[60] flex w-[min(380px,calc(100vw-2rem))] flex-col gap-2"
        >
          {toasts.map((item) => (
            <div
              key={item.id}
              className="pointer-events-auto flex animate-pop-in items-start gap-3 rounded-card border-[1.5px] border-edge bg-surface p-3.5 shadow-pop"
            >
              {icons[item.tone]}
              <div className="min-w-0 flex-1">
                <div className="text-[13.5px] font-bold">{item.title}</div>
                {item.body && <div className="mt-0.5 text-xs text-muted">{item.body}</div>}
              </div>
              <button
                type="button"
                className="cursor-pointer text-muted hover:text-fg"
                aria-label="Dismiss notification"
                onClick={() => dismiss(item.id)}
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>,
        document.body,
      )}
    </ToastContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components -- hook belongs with its provider.
export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast must be used inside ToastProvider');
  return context;
}

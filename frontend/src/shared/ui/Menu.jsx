import { useEffect, useId, useRef, useState } from 'react';
import { cn } from '../lib/cn.js';

/**
 * Dropdown menu (menu button pattern): Enter/Space/ArrowDown opens it, arrow keys move
 * between items, Escape closes it and returns focus to the trigger.
 * @param {object} props
 * @param {(trigger: { open: boolean, buttonProps: object }) => import('react').ReactNode} props.trigger
 * @param {(close: () => void) => import('react').ReactNode} props.children
 * @param {'left'|'right'} [props.align]
 * @param {string} [props.width]
 * @param {string} props.label Accessible name of the menu.
 */
export function Menu({ trigger, children, align = 'right', width = 'w-56', label }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const menuId = useId();
  // Incremented to ask for focus to return to the trigger after the menu closes.
  const [focusRequest, setFocusRequest] = useState(0);

  const items = () => [...(menuRef.current?.querySelectorAll('[role="menuitem"]') ?? [])];

  function close({ restoreFocus = true } = {}) {
    setOpen(false);
    if (restoreFocus) setFocusRequest((count) => count + 1);
  }

  useEffect(() => {
    if (focusRequest > 0) triggerRef.current?.focus();
  }, [focusRequest]);

  useEffect(() => {
    if (!open) return undefined;
    items()[0]?.focus();
    function onPointerDown(event) {
      if (!rootRef.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  function onMenuKeyDown(event) {
    const list = items();
    const index = list.indexOf(document.activeElement);
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      list[(index + 1) % list.length]?.focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      list[(index - 1 + list.length) % list.length]?.focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      list[0]?.focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      list[list.length - 1]?.focus();
    } else if (event.key === 'Tab') {
      close({ restoreFocus: false });
    }
  }

  const buttonProps = {
    ref: triggerRef,
    'aria-haspopup': 'menu',
    'aria-expanded': open,
    'aria-controls': open ? menuId : undefined,
    onClick: () => setOpen((value) => !value),
    onKeyDown: (event) => {
      if (event.key === 'ArrowDown' && !open) {
        event.preventDefault();
        setOpen(true);
      }
    },
  };

  return (
    <div ref={rootRef} className="relative">
      {trigger({ open, buttonProps })}
      {open && (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label={label}
          onKeyDown={onMenuKeyDown}
          className={cn(
            'absolute top-full z-40 mt-1.5 animate-pop-in rounded-card border-[1.5px] border-edge bg-surface p-1.5 shadow-pop',
            width,
            align === 'right' ? 'right-0' : 'left-0',
          )}
        >
          {children(close)}
        </div>
      )}
    </div>
  );
}

export function MenuItem({ icon, children, onClick, danger = false, active = false, hint }) {
  return (
    <button
      type="button"
      role="menuitem"
      tabIndex={-1}
      aria-current={active || undefined}
      onClick={onClick}
      className={cn(
        'flex w-full cursor-pointer items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-left text-[13.5px] font-semibold transition-colors outline-none focus-visible:bg-surface-2 focus-visible:outline-none [&_svg]:size-4 [&_svg]:shrink-0',
        danger ? 'text-danger hover:bg-danger-subtle' : 'hover:bg-surface-2',
        active && 'bg-primary-subtle',
      )}
    >
      {icon && (
        <span className={danger ? '' : 'text-muted'} aria-hidden="true">
          {icon}
        </span>
      )}
      <span className="flex-1 truncate">{children}</span>
      {hint}
    </button>
  );
}

export function MenuLabel({ children }) {
  return (
    <div className="px-2.5 pt-1.5 pb-1 text-[11px] font-extrabold tracking-[0.08em] text-muted uppercase">
      {children}
    </div>
  );
}

export function MenuDivider() {
  return <div className="my-1 h-px bg-line" role="separator" />;
}

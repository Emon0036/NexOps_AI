import {
  ArrowDown,
  ArrowUp,
  Copy,
  Eye,
  EyeOff,
  GripVertical,
  MoreHorizontal,
  Plus,
  Settings2,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import { cn } from '../../../shared/lib/cn.js';
import { Button } from '../../../shared/ui/Button.jsx';
import { Menu, MenuDivider, MenuItem, MenuLabel } from '../../../shared/ui/Menu.jsx';
import { useEditor } from './editorContext.js';
import { GLOBAL_PANELS, SECTION_HINTS, SECTION_LABELS, sectionTitle } from './editorModel.js';

/**
 * The section outline: store-wide panels, then the home sections in order. Sections move by
 * drag and drop or with the Move up / Move down buttons (keyboard and screen readers).
 */
export function Outline({ doc, selected, onSelect, actions, issues }) {
  const { options } = useEditor();
  const [dragId, setDragId] = useState(null);
  const [overIndex, setOverIndex] = useState(null);
  const sections = doc.sections;

  const rowClass = (active) =>
    cn(
      'flex min-h-11 w-full min-w-0 items-center gap-2 rounded-ui px-2 text-left text-[13px] transition-colors',
      active ? 'bg-primary-subtle text-primary' : 'hover:bg-surface-2',
    );

  return (
    <nav aria-label="Store outline" className="grid gap-5">
      <div>
        <h3 className="mb-1 px-2 text-xs font-semibold text-muted">Whole store</h3>
        <ul className="grid gap-0.5">
          {GLOBAL_PANELS.map((panel) => {
            const active = selected.kind === 'global' && selected.key === panel.key;
            return (
              <li key={panel.key}>
                <button
                  type="button"
                  className={rowClass(active)}
                  aria-current={active ? 'true' : undefined}
                  onClick={() => onSelect({ kind: 'global', key: panel.key })}
                >
                  <Settings2 className="size-4 shrink-0 text-muted" aria-hidden="true" />
                  <span className="truncate">{panel.label}</span>
                  {panel.key === 'brand' && issues.has('global') && (
                    <span
                      className="ml-auto size-2 rounded-full bg-danger"
                      aria-label="Has problems"
                    />
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      <div>
        <div className="mb-1 flex items-center justify-between px-2">
          <h3 className="text-xs font-semibold text-muted">Home page sections</h3>
          <Menu
            label="Add a section"
            width="w-72"
            trigger={({ buttonProps }) => (
              <Button {...buttonProps} variant="ghost" size="xs" aria-label="Add a section">
                <Plus aria-hidden="true" />
                Add
              </Button>
            )}
          >
            {(close) => (
              <>
                {options.sectionTypes.map((type) => (
                  <MenuItem
                    key={type}
                    hint={SECTION_HINTS[type]}
                    onClick={() => {
                      close();
                      actions.add(type);
                    }}
                  >
                    {SECTION_LABELS[type]}
                  </MenuItem>
                ))}
                {options.plannedSections.length > 0 && (
                  <>
                    <MenuDivider />
                    <MenuLabel>Coming later</MenuLabel>
                  </>
                )}
                {options.plannedSections.map((planned) => (
                  <p key={planned.type} className="px-3 py-1.5 text-xs text-muted">
                    {SECTION_LABELS[planned.type] ?? planned.type}: {planned.reason}
                  </p>
                ))}
              </>
            )}
          </Menu>
        </div>
        {sections.length === 0 && (
          <p className="px-2 py-3 text-[13px] text-muted">
            No sections. Add one to build the home page.
          </p>
        )}
        <ol className="grid gap-0.5">
          {sections.map((section, index) => {
            const active = selected.kind === 'section' && selected.id === section.id;
            const title = sectionTitle(section);
            const problems = issues.get(section.id);
            return (
              <li
                key={section.id}
                draggable
                data-testid={`outline-${section.id}`}
                onDragStart={(event) => {
                  setDragId(section.id);
                  event.dataTransfer.effectAllowed = 'move';
                  event.dataTransfer.setData('text/plain', section.id);
                }}
                onDragOver={(event) => {
                  event.preventDefault();
                  setOverIndex(index);
                }}
                onDragLeave={() => setOverIndex((current) => (current === index ? null : current))}
                onDrop={(event) => {
                  event.preventDefault();
                  const id = dragId ?? event.dataTransfer.getData('text/plain');
                  if (id) actions.move(id, index);
                  setDragId(null);
                  setOverIndex(null);
                }}
                onDragEnd={() => {
                  setDragId(null);
                  setOverIndex(null);
                }}
                className={cn(
                  'group flex items-center rounded-ui',
                  overIndex === index && dragId !== section.id && 'ring-2 ring-primary/40',
                  dragId === section.id && 'opacity-50',
                )}
              >
                <span className="cursor-grab px-1 text-subtle" aria-hidden="true">
                  <GripVertical className="size-4" />
                </span>
                <button
                  type="button"
                  data-section-row={section.id}
                  className={cn(rowClass(active), section.hidden && 'text-muted')}
                  aria-current={active ? 'true' : undefined}
                  aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
                  onClick={() => onSelect({ kind: 'section', id: section.id })}
                  onKeyDown={(event) => {
                    // Alt+Arrow moves the focused section; focus stays on it.
                    if (!event.altKey) return;
                    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
                      event.preventDefault();
                      actions.move(section.id, index + (event.key === 'ArrowUp' ? -1 : 1), {
                        refocus: true,
                      });
                    }
                  }}
                >
                  <span className="min-w-0 flex-1">
                    <span className={cn('block truncate', section.hidden && 'line-through')}>
                      {title}
                    </span>
                    <span className="block truncate text-[11px] text-muted">
                      {SECTION_LABELS[section.type]}
                      {section.hidden ? ', hidden' : ''}
                    </span>
                  </span>
                  {problems && (
                    <span
                      className="size-2 shrink-0 rounded-full bg-danger"
                      role="img"
                      aria-label={`${problems.length} problem${problems.length === 1 ? '' : 's'}`}
                    />
                  )}
                </button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={section.hidden ? `Show ${title}` : `Hide ${title}`}
                  aria-pressed={section.hidden}
                  onClick={() => actions.toggleHidden(section.id)}
                >
                  {section.hidden ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
                </Button>
                <Menu
                  label={`${title} actions`}
                  trigger={({ buttonProps }) => (
                    <Button
                      {...buttonProps}
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`${title} actions`}
                    >
                      <MoreHorizontal aria-hidden="true" />
                    </Button>
                  )}
                >
                  {(close) => (
                    <>
                      <MenuItem
                        icon={<ArrowUp />}
                        onClick={() => {
                          close();
                          actions.move(section.id, index - 1);
                        }}
                      >
                        Move up
                      </MenuItem>
                      <MenuItem
                        icon={<ArrowDown />}
                        onClick={() => {
                          close();
                          actions.move(section.id, index + 1);
                        }}
                      >
                        Move down
                      </MenuItem>
                      <MenuItem
                        icon={<Copy />}
                        onClick={() => {
                          close();
                          actions.duplicate(section.id);
                        }}
                      >
                        Duplicate
                      </MenuItem>
                      <MenuDivider />
                      <MenuItem
                        danger
                        icon={<Trash2 />}
                        onClick={() => {
                          close();
                          actions.remove(section.id);
                        }}
                      >
                        Delete
                      </MenuItem>
                    </>
                  )}
                </Menu>
              </li>
            );
          })}
        </ol>
      </div>
    </nav>
  );
}

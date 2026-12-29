import {
  ExternalLink,
  History,
  LayoutList,
  Monitor,
  Redo2,
  RotateCcw,
  Smartphone,
  Undo2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useReducer, useState } from 'react';
import { describeAuthError } from '../../auth/authErrors.js';
import { cn } from '../../../shared/lib/cn.js';
import { useResource } from '../../../shared/lib/useResource.js';
import { Button } from '../../../shared/ui/Button.jsx';
import { Card } from '../../../shared/ui/Card.jsx';
import { Modal } from '../../../shared/ui/Dialog.jsx';
import { Select } from '../../../shared/ui/form.jsx';
import { ErrorState, PageSkeleton } from '../../../shared/ui/states.jsx';
import { Segmented } from '../../../shared/ui/Tabs.jsx';
import { useToast } from '../../../shared/ui/Toast.jsx';
import {
  getEditor,
  previewTheme,
  publishTheme,
  resetTheme,
  restoreThemeRevision,
  saveThemeDraft,
  storePath,
} from '../storefrontApi.js';
import { EditorContext, LANGUAGE_LABELS } from './editorContext.js';
import {
  GLOBAL_PANELS,
  SECTION_LABELS,
  errorLookup,
  historyReducer,
  initHistory,
  issuesBySection,
  ops,
  sectionTitle,
} from './editorModel.js';
import { GlobalForm } from './GlobalForms.jsx';
import { Outline } from './Outline.jsx';
import { PreviewPane } from './PreviewPane.jsx';
import { RevisionsDialog } from './RevisionsDialog.jsx';
import { SectionForm } from './SectionForms.jsx';

const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
const isTyping = (target) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

/**
 * Commerce 2.2 E01B visual store editor. Owners and managers edit and save drafts; only owners
 * publish. Desktop shows the outline, a live preview and the selected settings side by side;
 * smaller screens switch between them. The server validates every preview and save.
 */
export function StoreEditor({ businessId, role, storefront, onOpenSettings }) {
  const resource = useResource(`theme-editor:${businessId}`, (signal) =>
    getEditor(businessId, signal),
  );
  if (resource.status === 'loading') return <PageSkeleton />;
  if (resource.status === 'error') {
    const notConfigured = resource.error?.code === 'STOREFRONT_NOT_CONFIGURED';
    return (
      <Card>
        <ErrorState
          title={notConfigured ? 'Save your store settings first' : 'Something went wrong'}
          body={
            notConfigured
              ? 'The editor needs a store address. Fill in Store settings and save them.'
              : "The store editor couldn't be loaded."
          }
          action={
            notConfigured ? (
              <Button onClick={onOpenSettings}>Open Store settings</Button>
            ) : (
              <Button onClick={resource.reload}>Try again</Button>
            )
          }
        />
      </Card>
    );
  }
  return (
    <Workspace
      key={resource.data.draft?.id ?? 'new'}
      initial={resource.data}
      businessId={businessId}
      canPublish={role === 'owner'}
      storefront={storefront}
      onOpenSettings={onOpenSettings}
      reload={resource.reload}
    />
  );
}

function Workspace({ initial, businessId, canPublish, storefront, onOpenSettings, reload }) {
  const { toast } = useToast();
  const [meta, setMeta] = useState({ draft: initial.draft, published: initial.published });
  const [saved, setSaved] = useState(initial.document);
  const [history, dispatch] = useReducer(historyReducer, initial.document, initHistory);
  const doc = history.present;
  const dirty = !same(doc, saved) || !meta.draft;
  const [labels, setLabels] = useState(initial.labels ?? {});
  const [selected, setSelected] = useState(() =>
    initial.document.sections[0]
      ? { kind: 'section', id: initial.document.sections[0].id }
      : { kind: 'global', key: 'brand' },
  );
  const [issues, setIssues] = useState([]);
  const [rendered, setRendered] = useState(null);
  const [previewState, setPreviewState] = useState('loading');
  const [ref, setRef] = useState('');
  const [locale, setLocale] = useState(initial.document.locales.default);
  const [viewport, setViewport] = useState('desktop');
  const [pane, setPane] = useState('outline');
  const [busy, setBusy] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [stale, setStale] = useState(null);
  const [showRevisions, setShowRevisions] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const [focusRequest, setFocusRequest] = useState(null);

  const locales = doc.locales.enabled;
  const shownLocale = locales.includes(locale) ? locale : doc.locales.default;

  // Live preview: the server validates the draft and resolves it; the frame renders the result.
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const result = await previewTheme(
          businessId,
          { document: doc, ref: ref || null },
          controller.signal,
        );
        setRendered(result.store);
        setIssues([]);
        setPreviewState('ready');
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error?.status === 400 || error?.status === 422) {
          setIssues(
            error.details?.issues?.length
              ? error.details.issues
              : [{ path: 'document', message: error.message }],
          );
          setPreviewState('invalid');
        } else {
          setPreviewState('error');
        }
      }
    }, 450);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [businessId, doc, ref]);

  // Keep the moved section's row focused after Alt+Arrow.
  useEffect(() => {
    if (!focusRequest) return;
    document.querySelector(`[data-section-row="${focusRequest}"]`)?.focus();
  }, [focusRequest, doc]);

  // Undo and redo shortcuts outside text fields (fields keep their own undo).
  useEffect(() => {
    function onKey(event) {
      if (!(event.ctrlKey || event.metaKey) || isTyping(event.target)) return;
      const key = event.key.toLowerCase();
      if (key === 'z' && !event.shiftKey) {
        event.preventDefault();
        dispatch({ type: 'undo' });
      } else if ((key === 'z' && event.shiftKey) || key === 'y') {
        event.preventDefault();
        dispatch({ type: 'redo' });
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (event) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const edit = useCallback((document, key) => dispatch({ type: 'edit', document, key }), []);
  const say = (text) => {
    setAnnouncement('');
    window.setTimeout(() => setAnnouncement(text), 30);
  };

  const actions = {
    add(type) {
      const at =
        selected.kind === 'section'
          ? doc.sections.findIndex((s) => s.id === selected.id) + 1
          : doc.sections.length;
      const { doc: next, id } = ops.addSection(
        doc,
        initial.defaults.sections[type],
        at || doc.sections.length,
      );
      edit(next);
      setSelected({ kind: 'section', id });
      setPane('settings');
      say(`${SECTION_LABELS[type]} added.`);
    },
    move(id, to, { refocus = false } = {}) {
      if (to < 0 || to >= doc.sections.length) return;
      const next = ops.moveSection(doc, id, to);
      edit(next);
      const section = next.sections[to];
      say(`${sectionTitle(section)} moved to position ${to + 1} of ${next.sections.length}.`);
      if (refocus) setFocusRequest(id);
    },
    duplicate(id) {
      const { doc: next, id: copyId } = ops.duplicateSection(doc, id);
      edit(next);
      setSelected({ kind: 'section', id: copyId });
      say('Section duplicated.');
    },
    remove(id) {
      const index = doc.sections.findIndex((s) => s.id === id);
      const title = sectionTitle(doc.sections[index]);
      const next = ops.removeSection(doc, id);
      edit(next);
      const neighbour = next.sections[Math.min(index, next.sections.length - 1)];
      setSelected(
        neighbour ? { kind: 'section', id: neighbour.id } : { kind: 'global', key: 'brand' },
      );
      say(`${title} deleted. Undo brings it back.`);
      toast({ title: `${title} deleted`, body: 'Use Undo to bring it back.' });
    },
    toggleHidden(id) {
      const section = doc.sections.find((s) => s.id === id);
      edit(ops.toggleHidden(doc, id));
      say(`${sectionTitle(section)} ${section.hidden ? 'shown' : 'hidden'}.`);
    },
  };

  function adopt(result) {
    setMeta({ draft: result.draft, published: result.published });
    setSaved(result.document);
    if (!same(result.document, doc)) edit(result.document);
    setIssues([]);
  }

  function handleWriteError(error) {
    if (error?.code === 'STALE_DRAFT') {
      setStale({ current: error.details?.current ?? null });
      return;
    }
    if (error?.details?.issues?.length) {
      setIssues(error.details.issues);
      toast({ title: 'Fix the problems marked in red, then try again.', tone: 'error' });
      return;
    }
    toast({ title: describeAuthError(error).message, tone: 'error' });
  }

  async function save() {
    setBusy('save');
    try {
      const result = await saveThemeDraft(businessId, {
        baseRevisionId: meta.draft?.id ?? null,
        document: doc,
      });
      adopt(result);
      toast({ title: `Draft saved as version ${result.draft.number}` });
      setBusy(null);
      return result;
    } catch (error) {
      handleWriteError(error);
      setBusy(null);
      return null;
    }
  }

  async function publish() {
    setConfirm(null);
    let draftId = meta.draft?.id;
    if (dirty) {
      const result = await save();
      if (!result) return;
      draftId = result.draft.id;
    }
    setBusy('publish');
    try {
      const result = await publishTheme(businessId, draftId);
      setMeta({ draft: result.draft, published: result.published });
      toast({ title: `Published version ${result.published.number}` });
    } catch (error) {
      handleWriteError(error);
    }
    setBusy(null);
  }

  async function restore(revision) {
    try {
      const result = await restoreThemeRevision(businessId, revision.id, meta.draft?.id ?? null);
      dispatch({ type: 'load', document: result.document });
      setSaved(result.document);
      setMeta({ draft: result.draft, published: result.published });
      setShowRevisions(false);
      toast({
        title: `Version ${revision.number} restored as draft version ${result.draft.number}`,
      });
    } catch (error) {
      handleWriteError(error);
    }
  }

  async function reset() {
    setConfirm(null);
    setBusy('reset');
    try {
      const result = await resetTheme(businessId, meta.draft?.id ?? null);
      dispatch({ type: 'load', document: result.document });
      setSaved(result.document);
      setMeta({ draft: result.draft, published: result.published });
      setSelected({ kind: 'section', id: result.document.sections[0]?.id });
      toast({ title: 'Reset to the NOVARA preset as a new draft' });
    } catch (error) {
      handleWriteError(error);
    }
    setBusy(null);
  }

  const context = useMemo(
    () => ({
      businessId,
      catalog: initial.catalog,
      options: initial.options,
      preset: initial.preset,
      locales,
      labels,
      addLabels: (more) => setLabels((current) => ({ ...current, ...more })),
    }),
    [businessId, initial, locales, labels],
  );

  const grouped = useMemo(() => issuesBySection(issues, doc.sections), [issues, doc.sections]);
  const sectionIndex =
    selected.kind === 'section' ? doc.sections.findIndex((s) => s.id === selected.id) : -1;
  const section = sectionIndex >= 0 ? doc.sections[sectionIndex] : null;
  const panel = GLOBAL_PANELS.find((p) => selected.kind === 'global' && p.key === selected.key);

  const status = dirty
    ? meta.draft
      ? 'Unsaved changes'
      : 'Not saved yet: starting from the NOVARA preset'
    : `Draft version ${meta.draft.number} saved${meta.draft.createdBy ? ` by ${meta.draft.createdBy}` : ''}`;
  const live = meta.published
    ? `Live: version ${meta.published.number}`
    : 'Live: original look (no theme published yet)';
  const upToDate = !dirty && meta.published && meta.published.id === meta.draft?.id;

  return (
    <EditorContext.Provider value={context}>
      <Card className="mb-4 flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <h2 className="font-head text-[17px] leading-snug font-semibold">Store editor</h2>
          <p className="text-[13px] text-muted" data-testid="editor-status">
            {status}. {live}.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Undo"
            title="Undo (Ctrl+Z)"
            disabled={!history.past.length}
            onClick={() => dispatch({ type: 'undo' })}
          >
            <Undo2 aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Redo"
            title="Redo (Ctrl+Shift+Z)"
            disabled={!history.future.length}
            onClick={() => dispatch({ type: 'redo' })}
          >
            <Redo2 aria-hidden="true" />
          </Button>
          <Button size="sm" onClick={() => setShowRevisions(true)} disabled={!meta.draft}>
            <History aria-hidden="true" />
            Versions
          </Button>
          <Button size="sm" onClick={() => setConfirm('reset')} loading={busy === 'reset'}>
            <RotateCcw aria-hidden="true" />
            Reset
          </Button>
          <Button
            size="sm"
            onClick={save}
            loading={busy === 'save'}
            disabled={!dirty || Boolean(busy)}
          >
            Save draft
          </Button>
          {canPublish ? (
            <Button
              size="sm"
              variant="primary"
              loading={busy === 'publish'}
              disabled={Boolean(busy) || upToDate}
              onClick={() => setConfirm('publish')}
            >
              {upToDate ? 'Published' : dirty ? 'Save and publish' : 'Publish'}
            </Button>
          ) : (
            <span className="px-1 text-xs text-muted">Only owners can publish.</span>
          )}
        </div>
      </Card>

      <Segmented
        className="mb-3 lg:hidden"
        label="Editor panes"
        value={pane}
        onChange={setPane}
        options={[
          { value: 'outline', label: 'Outline' },
          { value: 'settings', label: 'Settings' },
          { value: 'preview', label: 'Preview' },
        ]}
      />

      <div className="grid gap-4 lg:h-[calc(100dvh-15rem)] lg:min-h-[560px] lg:grid-cols-[240px_minmax(0,1fr)_340px]">
        <Card className={cn('overflow-y-auto p-2', pane !== 'outline' && 'hidden lg:block')}>
          <Outline
            doc={doc}
            selected={selected}
            issues={grouped}
            actions={actions}
            onSelect={(next) => {
              setSelected(next);
              setPane('settings');
            }}
          />
        </Card>

        <div className={cn('flex min-w-0 flex-col gap-2', pane !== 'preview' && 'hidden lg:flex')}>
          <div className="flex flex-wrap items-center gap-2">
            <Segmented
              size="sm"
              label="Preview size"
              value={viewport}
              onChange={setViewport}
              options={[
                {
                  value: 'desktop',
                  label: (
                    <>
                      <Monitor aria-hidden="true" />
                      Desktop
                    </>
                  ),
                },
                {
                  value: 'mobile',
                  label: (
                    <>
                      <Smartphone aria-hidden="true" />
                      Mobile
                    </>
                  ),
                },
              ]}
            />
            <Select
              aria-label="Products shown in the preview"
              value={ref}
              onChange={(event) => setRef(event.target.value)}
              className="w-56"
            >
              <option value="">All products</option>
              {initial.catalog.pages
                .filter((p) => p.effective)
                .map((p) => (
                  <option key={p.id} value={p.ref}>
                    As seen from {p.name}
                  </option>
                ))}
            </Select>
            {locales.length > 1 && (
              <Select
                aria-label="Preview language"
                value={shownLocale}
                onChange={(event) => setLocale(event.target.value)}
                className="w-32"
              >
                {locales.map((code) => (
                  <option key={code} value={code}>
                    {LANGUAGE_LABELS[code]}
                  </option>
                ))}
              </Select>
            )}
            <span className="text-xs text-muted" role="status">
              {previewState === 'loading' && 'Loading preview…'}
              {previewState === 'invalid' && 'Preview paused: fix the problems in Settings.'}
              {previewState === 'error' && 'Preview unavailable. Check your connection.'}
            </span>
            {initial.store.status === 'published' && (
              <a
                href={storePath(initial.store.slug)}
                target="_blank"
                rel="noopener"
                className="ml-auto inline-flex items-center gap-1 text-[13px] font-medium text-primary hover:underline"
              >
                Open live store
                <ExternalLink className="size-3.5" aria-hidden="true" />
                <span className="sr-only">(opens in a new tab)</span>
              </a>
            )}
          </div>
          <div className="min-h-[560px] flex-1">
            <PreviewPane
              businessId={businessId}
              rendered={rendered}
              slug={initial.store.slug}
              locale={shownLocale}
              viewport={viewport}
            />
          </div>
        </div>

        <Card className={cn('overflow-y-auto p-4', pane !== 'settings' && 'hidden lg:block')}>
          {issues.length > 0 && (
            <div
              role="alert"
              className="mb-4 rounded-ui border border-danger/40 bg-danger-subtle p-3"
            >
              <p className="text-[13px] font-semibold text-danger">
                {issues.length} problem{issues.length === 1 ? '' : 's'} to fix before saving
              </p>
              <ul className="mt-1 grid gap-1 text-xs">
                {issues.slice(0, 6).map((issue, i) => {
                  const match = /^document\.sections\.(\d+)/.exec(issue.path ?? '');
                  const target = match ? doc.sections[Number(match[1])] : null;
                  return (
                    <li key={`${issue.path}-${i}`}>
                      {target ? (
                        <button
                          type="button"
                          className="text-left underline"
                          onClick={() => setSelected({ kind: 'section', id: target.id })}
                        >
                          {sectionTitle(target)}: {issue.message}
                        </button>
                      ) : (
                        issue.message
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {section && (
            <div className="grid gap-4">
              <div>
                <p className="text-xs text-muted">{SECTION_LABELS[section.type]}</p>
                <h3 className="font-head text-[17px] leading-snug font-semibold">
                  {sectionTitle(section)}
                </h3>
              </div>
              <SectionForm
                key={section.id}
                value={section}
                err={errorLookup(issues, ['sections', sectionIndex])}
                onChange={(next) =>
                  edit(ops.replaceSection(doc, section.id, next), `section:${section.id}`)
                }
              />
            </div>
          )}
          {panel && (
            <div className="grid gap-4">
              <h3 className="font-head text-[17px] leading-snug font-semibold">{panel.label}</h3>
              <GlobalForm
                panel={panel.key}
                doc={doc}
                err={errorLookup(issues, [])}
                storefront={storefront}
                canManage={canPublish}
                onOpenSettings={onOpenSettings}
                set={(key, value) => edit({ ...doc, [key]: value }, `global:${key}`)}
              />
            </div>
          )}
          {!section && !panel && (
            <p className="text-[13px] text-muted">
              <LayoutList className="mr-1 inline size-4" aria-hidden="true" />
              Choose something in the outline to edit it.
            </p>
          )}
        </Card>
      </div>

      <div className="sr-only" role="status" aria-live="polite">
        {announcement}
      </div>

      <RevisionsDialog
        open={showRevisions}
        onClose={() => setShowRevisions(false)}
        businessId={businessId}
        version={meta.draft?.id ?? 'none'}
        dirty={dirty && Boolean(meta.draft)}
        onRestore={restore}
      />

      <Modal
        open={confirm === 'reset'}
        onClose={() => setConfirm(null)}
        title="Reset to the NOVARA preset?"
        desc="The draft goes back to the default sections, colours and type. Your live store does not change until you publish, and the current draft stays in Versions."
        footer={
          <>
            <Button onClick={() => setConfirm(null)}>Cancel</Button>
            <Button variant="danger" onClick={reset}>
              Reset draft
            </Button>
          </>
        }
      >
        {dirty && meta.draft && (
          <p className="text-[13px] text-muted">Unsaved changes will be discarded.</p>
        )}
      </Modal>

      <Modal
        open={confirm === 'publish'}
        onClose={() => setConfirm(null)}
        title="Publish this version?"
        desc="Customers see it right away. Products, prices, stock and shared-item grants stay as they are in the catalog."
        footer={
          <>
            <Button onClick={() => setConfirm(null)}>Cancel</Button>
            <Button variant="primary" onClick={publish}>
              {dirty ? 'Save and publish' : 'Publish'}
            </Button>
          </>
        }
      >
        {issues.length > 0 && (
          <p className="text-[13px] text-danger">
            Fix the problems first; publishing will be refused.
          </p>
        )}
      </Modal>

      <Modal
        open={stale !== null}
        onClose={() => setStale(null)}
        title="Someone saved a newer draft"
        desc={
          stale?.current
            ? `Version ${stale.current.number}${stale.current.createdBy ? ` by ${stale.current.createdBy}` : ''} was saved after you opened the editor. Load it to continue; your unsaved changes here are not kept.`
            : 'The draft changed after you opened the editor. Load it to continue.'
        }
        footer={
          <>
            <Button onClick={() => setStale(null)}>Keep editing</Button>
            <Button variant="primary" onClick={reload}>
              Load the latest draft
            </Button>
          </>
        }
      >
        <p className="text-[13px] text-muted">
          Keep editing to copy anything you need first. Saving is refused until you load the latest
          draft, so nobody’s work is overwritten.
        </p>
      </Modal>
    </EditorContext.Provider>
  );
}

import { Button } from '../../shared/ui/Button.jsx';
import { Card } from '../../shared/ui/Card.jsx';
import { ErrorState, Skeleton } from '../../shared/ui/states.jsx';

/** Loading and failure for a panel's list; renders `children(data)` once it arrives. */
export function Loaded({ resource, what, children }) {
  if (resource.status === 'loading')
    return (
      <Card>
        <Skeleton className="m-5 h-32" />
      </Card>
    );
  if (resource.status === 'error')
    return (
      <Card>
        <ErrorState
          body={`${what} couldn't be loaded.`}
          action={<Button onClick={resource.reload}>Try again</Button>}
        />
      </Card>
    );
  return children(resource.data);
}

export function PanelHeading({ title, children, action }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4">
      <div className="min-w-0">
        <h2 className="font-head text-[17px] leading-snug font-semibold">{title}</h2>
        {children && <p className="mt-1 max-w-[70ch] text-[13px] text-muted">{children}</p>}
      </div>
      {action}
    </div>
  );
}

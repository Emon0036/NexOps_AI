import { Link } from 'react-router';
import { useStore } from './StoreContext.js';
import { linkProps } from './theme.js';

/** A theme link: a store page through the router, or an outside https address in a new tab. */
export function ThemeLink({ link, className, children }) {
  const { slug } = useStore();
  const props = linkProps(link, slug);
  if (!props) return <span className={className}>{children}</span>;
  if (props.external) {
    return (
      <a href={props.href} className={className} target="_blank" rel="noopener noreferrer">
        {children}
        <span className="sr-only"> (opens in a new tab)</span>
      </a>
    );
  }
  return (
    <Link to={props.to} className={className}>
      {children}
    </Link>
  );
}

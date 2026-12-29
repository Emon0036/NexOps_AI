import { Link } from 'react-router';

/** @param {{ items: { label: string, to?: string }[] }} props  the last one is the current page */
export function Crumbs({ items }) {
  return (
    <nav aria-label="Breadcrumb" className="n-crumbs">
      <ol>
        {items.map((item, i) => (
          <li key={i}>
            {item.to ? (
              <Link to={item.to}>{item.label}</Link>
            ) : (
              <span aria-current="page">{item.label}</span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

import { useStore } from './StoreContext.js';

/** The store's own logo, or its initial on the NOVARA tile, next to its name. */
export function StoreLogo() {
  const { store } = useStore();
  return (
    <>
      {store.logo ? (
        <img src={store.logo.url} alt="" width={store.logo.width} height={store.logo.height} />
      ) : (
        <span className="n-mark" aria-hidden="true">
          {[...store.name][0]?.toUpperCase()}
        </span>
      )}
      <span className="n-word">{store.name}</span>
      <span className="n-dot" aria-hidden="true">
        .
      </span>
    </>
  );
}

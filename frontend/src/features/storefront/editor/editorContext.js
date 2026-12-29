import { createContext, useContext } from 'react';

/**
 * What every editor form needs: the business, the catalog choices (collections, Pages, brands,
 * categories), enum options from the server, the enabled languages and product labels.
 */
export const EditorContext = createContext(null);

export function useEditor() {
  const value = useContext(EditorContext);
  if (!value) throw new Error('useEditor must be used inside the store editor.');
  return value;
}

export const LANGUAGE_LABELS = { en: 'English', bn: 'Bangla' };

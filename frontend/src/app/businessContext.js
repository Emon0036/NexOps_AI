import { createContext, useContext } from 'react';

/**
 * Current business for screens under /app/:businessId.
 * Value: { business, role, data } where `data` is preview data until real APIs exist.
 */
export const BusinessContext = createContext(null);

export function useBusiness() {
  const value = useContext(BusinessContext);
  if (!value) throw new Error('useBusiness must be used inside a business route');
  return value;
}

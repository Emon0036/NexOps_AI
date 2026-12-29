import { useEffect } from 'react';
import { io } from 'socket.io-client';

/**
 * Calls `onUpdate` when the server says an order of this business changed. The event carries only
 * ids; the page reloads through the API. Without a live connection the page still reloads when it
 * regains focus.
 */
export function useOrderUpdates(businessId, onUpdate) {
  useEffect(() => {
    const socket = io({ withCredentials: true, transports: ['websocket'] });
    socket.on('connect', () => socket.emit('business:join', { businessId }));
    socket.on('orders:updated', (event) => {
      if (event?.businessId === businessId) onUpdate();
    });
    return () => socket.disconnect();
  }, [businessId, onUpdate]);
}

import { useState } from 'react';
import { leaveApp } from '../../shared/lib/leaveApp.js';
import { startMetaOAuth } from '../inbox/messengerApi.js';

/** Starts the owner-only Facebook login and leaves the app for Facebook's dialog. */
export function useConnectFacebook(businessId) {
  const [state, setState] = useState({ status: 'idle', error: null });

  async function connect() {
    setState({ status: 'starting', error: null });
    try {
      const { authorizationUrl } = await startMetaOAuth(businessId);
      const url = new URL(authorizationUrl);
      // Only ever navigate to Facebook's own dialog, whatever the response says.
      if (url.origin !== 'https://www.facebook.com') throw new Error('Unexpected login URL.');
      leaveApp(url.toString());
    } catch (error) {
      setState({ status: 'error', error });
    }
  }

  return { connect, starting: state.status === 'starting', error: state.error };
}

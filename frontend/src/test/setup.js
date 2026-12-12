import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { resetApiClient } from '../lib/apiClient.js';

// Lazy route chunks (Recharts in particular) can take over 1s to load in jsdom.
configure({ asyncUtilTimeout: 5000 });

// jsdom lacks ResizeObserver, which Recharts' ResponsiveContainer needs.
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver ??= ResizeObserverStub;

// React reports invalid props, key problems and similar bugs through console.error.
// Treat them as test failures so they can't pass unnoticed.
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation((...args) => {
    throw new Error(`console.error during test: ${args.map(String).join(' ')}`);
  });
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  resetApiClient();
});

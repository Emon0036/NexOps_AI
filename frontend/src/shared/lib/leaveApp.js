/** Full-page navigation away from the app (kept separate so tests can observe it). */
export function leaveApp(url) {
  window.location.assign(url);
}

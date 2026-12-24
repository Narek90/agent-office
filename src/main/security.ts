import { app, session } from 'electron';

/** The window never needs a camera, location, notifications from pages and so on. */
export function hardenSessions(): void {
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, allow) => { allow(false); });
  session.defaultSession.setPermissionCheckHandler(() => false);
}

/** No page can lead the window elsewhere, open another one or embed a foreign site. */
export function hardenWebContents(): void {
  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-navigate', (event) => { event.preventDefault(); });
    contents.on('will-redirect', (event) => { event.preventDefault(); });
    contents.on('will-attach-webview', (event) => { event.preventDefault(); });
    // External links will get an explicit list of allowed addresses when the first one appears.
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  });
}

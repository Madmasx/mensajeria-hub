import { contextBridge, ipcRenderer, webFrame } from 'electron';

/**
 * Account pages run with contextIsolation + sandbox and never get Node APIs.
 * This preload does exactly two things:
 *   1. forwards Web Notifications to the main process (with the account
 *      context), so the native notification title can include the account name;
 *   2. nothing else. The unread counter is read from the page title by the
 *      main process (`page-title-updated`), without injecting anything.
 *
 * The notification shim must live in the page's main world, otherwise WhatsApp
 * and Telegram keep using their own `window.Notification`. contextBridge gives
 * us a narrow, serializable bridge; `webFrame.executeJavaScript` installs the
 * wrapper in the main world before the web client boots.
 */
contextBridge.exposeInMainWorld('__mhNotify', (payload: { id?: number; title?: string; body?: string }) => {
  ipcRenderer.send('account:notification', {
    id: typeof payload?.id === 'number' ? payload.id : undefined,
    title: typeof payload?.title === 'string' ? payload.title.slice(0, 300) : '',
    body: typeof payload?.body === 'string' ? payload.body.slice(0, 500) : ''
  });
});

ipcRenderer.on('account:notification-click', (_event, notifId: number) => {
  if (typeof notifId !== 'number' || !Number.isFinite(notifId)) return;
  void Promise.resolve(
    webFrame.executeJavaScript(`window.__mhClickNotification && window.__mhClickNotification(${Math.trunc(notifId)})`)
  ).catch(() => {});
});

const NOTIFICATION_SHIM = `(() => {
  if (window.__mhNotificationShim) return;
  window.__mhNotificationShim = true;

  let seq = 0;
  const pending = new Map();

  window.__mhClickNotification = (id) => {
    const target = pending.get(id);
    if (!target) return false;
    try {
      const ev = new Event('click');
      target.dispatchEvent(ev);
      if (typeof target.onclick === 'function') {
        target.onclick(ev);
      }
      setTimeout(() => {
        const composer =
          document.querySelector('footer [contenteditable="true"]') ||
          document.querySelector('.input-message-input[contenteditable="true"]') ||
          document.querySelector('[role="textbox"][contenteditable="true"]');
        if (composer && typeof composer.focus === 'function') {
          composer.focus();
        }
      }, 150);
      return true;
    } catch {
      return false;
    }
  };

  const send = (id, title, options) => {
    try {
      window.__mhNotify({
        id,
        title: String(title || 'Nuevo mensaje'),
        body: String((options && options.body) || '')
      });
    } catch (error) {
      // Never break the web client because of a notification.
    }
  };

  function HubNotification(title, options) {
    const id = ++seq;
    const target = new EventTarget();
    target.onclick = null;
    target.onclose = null;
    target.onerror = null;
    target.onshow = null;
    target.close = () => {
      pending.delete(id);
    };
    pending.set(id, target);
    if (pending.size > 40) {
      const oldest = pending.keys().next().value;
      if (oldest !== undefined) pending.delete(oldest);
    }
    send(id, title, options);
    return target;
  }

  HubNotification.permission = 'granted';
  HubNotification.maxActions = 2;
  HubNotification.requestPermission = () => Promise.resolve('granted');

  try {
    Object.defineProperty(window, 'Notification', {
      configurable: true,
      writable: true,
      value: HubNotification
    });
  } catch (error) {
    window.Notification = HubNotification;
  }

  // Service-worker notifications are also routed to the main process when the
  // page itself calls showNotification().
  try {
    const registration = window.ServiceWorkerRegistration;
    if (registration && registration.prototype && registration.prototype.showNotification) {
      registration.prototype.showNotification = function (title, options) {
        send(++seq, title, options);
        return Promise.resolve();
      };
    }
  } catch (error) {
    // Ignore: the page simply keeps its native behavior.
  }
})();`;

try {
  // webFrame.executeJavaScript may return the value synchronously or a promise
  // depending on the Electron version; normalize both cases.
  void Promise.resolve(webFrame.executeJavaScript(NOTIFICATION_SHIM)).catch((err: unknown) => {
    console.warn('[mh] could not install notification shim:', err);
  });
} catch (err) {
  console.warn('[mh] notification shim unavailable:', err);
}

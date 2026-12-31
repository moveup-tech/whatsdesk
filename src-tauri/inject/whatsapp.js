// Injetado em cada webview do WhatsApp Web antes da página carregar.
// Faz a ponte de notificações, contagem de não lidas, links externos e tema.
(() => {
  if (window.__whatsdeskInjected) return;
  window.__whatsdeskInjected = true;

  const invoke = (cmd, args) => {
    try {
      return window.__TAURI_INTERNALS__.invoke(cmd, args).catch(() => {});
    } catch (_) {
      return Promise.resolve();
    }
  };

  // --- Notificações: substitui a API Notification por uma notificação nativa ---
  class WhatsDeskNotification extends EventTarget {
    constructor(title, options = {}) {
      super();
      this.title = String(title ?? '');
      this.body = String(options.body ?? '');
      this.tag = options.tag ?? '';
      this.data = options.data ?? null;
      this.icon = options.icon ?? '';
      this.onclick = null;
      this.onclose = null;
      this.onerror = null;
      this.onshow = null;
      invoke('wa_notify', { title: this.title, body: this.body });
      setTimeout(() => {
        const event = new Event('show');
        this.dispatchEvent(event);
        if (typeof this.onshow === 'function') this.onshow(event);
      }, 0);
    }
    static get permission() {
      return 'granted';
    }
    static requestPermission(callback) {
      if (typeof callback === 'function') callback('granted');
      return Promise.resolve('granted');
    }
    close() {}
  }
  Object.defineProperty(window, 'Notification', {
    value: WhatsDeskNotification,
    writable: true,
    configurable: true,
  });

  // --- Não lidas: o WhatsApp Web coloca "(N)" no início do título ---
  let lastUnread = -1;
  const checkUnread = () => {
    const match = /^\((\d+)\)/.exec(document.title || '');
    const count = match ? parseInt(match[1], 10) : 0;
    if (count !== lastUnread) {
      lastUnread = count;
      invoke('wa_unread', { count });
    }
  };
  setInterval(checkUnread, 1500);

  // --- Links externos abrem no navegador padrão ---
  const isWhatsApp = (host) => /(^|\.)whatsapp\.(com|net)$/.test(host);
  const externalUrl = (raw) => {
    try {
      const url = new URL(raw, location.href);
      if (/^https?:$/.test(url.protocol) && !isWhatsApp(url.hostname)) return url.href;
    } catch (_) {}
    return null;
  };
  document.addEventListener(
    'click',
    (event) => {
      const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null;
      if (!anchor) return;
      const url = externalUrl(anchor.getAttribute('href'));
      if (!url) return;
      event.preventDefault();
      event.stopPropagation();
      invoke('wa_open_external', { url });
    },
    true,
  );
  const originalOpen = window.open;
  window.open = function (raw, ...rest) {
    const url = raw ? externalUrl(String(raw)) : null;
    if (url) {
      invoke('wa_open_external', { url });
      return null;
    }
    return originalOpen.call(window, raw, ...rest);
  };

  // --- Tema: tenta seguir o tema escolhido no WhatsDesk (melhor esforço) ---
  const systemDark = () => window.matchMedia('(prefers-color-scheme: dark)').matches;
  window.__whatsdeskApplyTheme = (mode) => {
    const dark = mode === 'dark' || (mode === 'system' && systemDark());
    try {
      localStorage.setItem('theme', JSON.stringify(dark ? 'dark' : 'light'));
    } catch (_) {}
    const apply = () => document.body && document.body.classList.toggle('dark', dark);
    if (document.body) apply();
    else document.addEventListener('DOMContentLoaded', apply, { once: true });
  };
  const initial = (window.__WHATSDESK__ && window.__WHATSDESK__.theme) || 'system';
  window.__whatsdeskApplyTheme(initial);
})();

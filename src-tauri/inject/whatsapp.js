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

  // --- Vídeos em blob: no Linux ---
  // O WebKitGTK corrompe vídeos H.264 maiores servidos por URL blob: (o
  // GStreamer recebe os dados fora de ordem: "NALU overflow"), e é assim que o
  // WhatsApp entrega os vídeos dos status. O mesmo vídeo como data: toca
  // normalmente. Aqui o blob de vídeo vira data: antes de chegar ao player; a
  // página continua lendo o endereço blob: que definiu.
  if (/linux/i.test(navigator.platform || '')) {
    const MAX_TRACKED = 40;
    const videoBlobs = new Map(); // url blob: -> Blob
    const createObjectURL = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (obj) => {
      const url = createObjectURL(obj);
      if (obj instanceof Blob && (obj.type === '' || /^video\//i.test(obj.type))) {
        videoBlobs.set(url, obj);
        if (videoBlobs.size > MAX_TRACKED) videoBlobs.delete(videoBlobs.keys().next().value);
      }
      return url;
    };

    const dataUrls = new WeakMap(); // Blob -> Promise<string>
    const toDataUrl = (blob) => {
      let pending = dataUrls.get(blob);
      if (!pending) {
        pending = new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(blob.type ? blob : new Blob([blob], { type: 'video/mp4' }));
        });
        dataUrls.set(blob, pending);
      }
      return pending;
    };

    const requested = new WeakMap(); // <video> -> url blob: pedida pela página
    const converting = new WeakMap(); // <video> -> Promise da conversão

    // Devolve true quando assumiu a troca do src.
    const redirect = (el, value, apply) => {
      const url = String(value);
      const blob = el instanceof HTMLVideoElement ? videoBlobs.get(url) : undefined;
      if (!blob) {
        requested.delete(el);
        converting.delete(el);
        return false;
      }
      requested.set(el, url);
      const job = toDataUrl(blob)
        .then((data) => {
          if (requested.get(el) === url) apply(data);
        })
        .catch(() => {
          if (requested.get(el) === url) apply(url);
        });
      converting.set(el, job);
      return true;
    };

    const srcDesc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'src');
    Object.defineProperty(HTMLMediaElement.prototype, 'src', {
      configurable: true,
      enumerable: srcDesc.enumerable,
      get() {
        return requested.get(this) ?? srcDesc.get.call(this);
      },
      set(value) {
        if (!redirect(this, value, (v) => srcDesc.set.call(this, v))) srcDesc.set.call(this, value);
      },
    });

    const setAttribute = Element.prototype.setAttribute;
    Element.prototype.setAttribute = function (name, value) {
      if (
        this instanceof HTMLVideoElement &&
        String(name).toLowerCase() === 'src' &&
        redirect(this, value, (v) => setAttribute.call(this, 'src', v))
      ) {
        return;
      }
      return setAttribute.call(this, name, value);
    };

    // Um play() chamado enquanto a conversão roda espera por ela; sem isso a
    // troca do src cancelaria o play() da página.
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      const job = converting.get(this);
      if (!job) return play.call(this);
      return job.then(() => play.call(this));
    };
  }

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

// Interface do WhatsDesk. Desenha as abas e os painéis e informa ao Rust
// (set_layout) o retângulo de cada painel, onde a webview da conta é posicionada.
'use strict';

const TAURI = window.__TAURI__;
// Fora do Tauri (abrindo o HTML no navegador) a interface roda sem as webviews.
const invoke = TAURI ? TAURI.core.invoke : async () => {};
const listen = TAURI ? TAURI.event.listen : async () => () => {};

const STORAGE_KEY = 'whatsdesk:state:v1';
const MIN_PANE = 300;

const DEFAULT_STATE = {
  accounts: [], // { id, name }
  active: null,
  mode: 'tabs', // 'tabs' | 'split'
  split: { ids: [], weights: {}, orientation: 'row' }, // 'row' = colunas lado a lado
  theme: 'system', // 'system' | 'light' | 'dark'
  notifications: true,
};

const ICONS = {
  gear: '<svg viewBox="0 0 24 24" width="15" height="15"><path fill="currentColor" d="M12 8.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7Zm8.4 2.1-1.9-.4a6.9 6.9 0 0 0-.7-1.6l1.1-1.6-1.9-1.9-1.6 1.1a6.9 6.9 0 0 0-1.6-.7L13.4 3h-2.8l-.4 1.9a6.9 6.9 0 0 0-1.6.7L7 4.5 5.1 6.4l1.1 1.6a6.9 6.9 0 0 0-.7 1.6l-1.9.4v2.8l1.9.4c.2.6.4 1.1.7 1.6l-1.1 1.6 1.9 1.9 1.6-1.1c.5.3 1 .5 1.6.7l.4 1.9h2.8l.4-1.9c.6-.2 1.1-.4 1.6-.7l1.6 1.1 1.9-1.9-1.1-1.6c.3-.5.5-1 .7-1.6l1.9-.4v-2.8Z"/></svg>',
  check: '<svg viewBox="0 0 24 24" width="12" height="12"><path fill="currentColor" d="m9.5 16.2-4-4L4 13.7l5.5 5.5L20 8.7l-1.5-1.5z"/></svg>',
  reload: '<svg viewBox="0 0 24 24" width="15" height="15"><path fill="currentColor" d="M17.6 6.4A8 8 0 1 0 20 12h-2a6 6 0 1 1-1.8-4.2L13 11h7V4z"/></svg>',
  close: '<svg viewBox="0 0 24 24" width="15" height="15"><path fill="currentColor" d="m6.4 5 5.6 5.6L17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6L6.4 19 5 17.6l5.6-5.6L5 6.4z"/></svg>',
  columns: '<svg viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M3 4h18v16H3zm2 2v12h6V6zm8 0v12h6V6z"/></svg>',
  rows: '<svg viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M3 4h18v16H3zm2 2v5h14V6zm0 7v5h14v-5z"/></svg>',
  bellOn: '<svg viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M12 22a2.5 2.5 0 0 0 2.5-2.5h-5A2.5 2.5 0 0 0 12 22Zm7-6V11a7 7 0 0 0-5.5-6.8V3h-3v1.2A7 7 0 0 0 5 11v5l-2 2v.5h18V18z"/></svg>',
  bellOff: '<svg viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M12 22a2.5 2.5 0 0 0 2.5-2.5h-5A2.5 2.5 0 0 0 12 22Zm7-6.8V11a7 7 0 0 0-5.5-6.8V3h-3v1.2a6.8 6.8 0 0 0-2.3 1L19 15.2ZM3.3 2 2 3.3l3.4 3.4A7 7 0 0 0 5 11v5l-2 2v.5h14.7l3 3 1.3-1.3z"/></svg>',
  system: '<svg viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 2v14a7 7 0 0 1 0-14Z"/></svg>',
  light: '<svg viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M12 7a5 5 0 1 1 0 10 5 5 0 0 1 0-10Zm-1-6h2v3h-2zm0 19h2v3h-2zM1 11h3v2H1zm19 0h3v2h-3zM4.2 2.8l2.1 2.1-1.4 1.4-2.1-2.1zm14.9 14.9 2.1 2.1-1.4 1.4-2.1-2.1zM2.8 19.8l2.1-2.1 1.4 1.4-2.1 2.1zM17.7 4.9l2.1-2.1 1.4 1.4-2.1 2.1z"/></svg>',
  dark: '<svg viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M20.5 14.7A8.5 8.5 0 0 1 9.3 3.5a8.5 8.5 0 1 0 11.2 11.2Z"/></svg>',
};

const THEME_LABEL = { system: 'Tema: do sistema', light: 'Tema: claro', dark: 'Tema: escuro' };
const NEXT_THEME = { system: 'light', light: 'dark', dark: 'system' };

const $ = (sel) => document.querySelector(sel);
const els = {
  tabs: $('#tabs'),
  content: $('#content'),
  add: $('#add-account'),
  modeTabs: $('#mode-tabs'),
  modeSplit: $('#mode-split'),
  orientation: $('#orientation'),
  notify: $('#notify'),
  theme: $('#theme'),
  addDialog: $('#add-dialog'),
  addForm: $('#add-form'),
  addName: $('#add-name'),
  manageDialog: $('#manage-dialog'),
  manageForm: $('#manage-form'),
  manageName: $('#manage-name'),
  manageReload: $('#manage-reload'),
  manageRemove: $('#manage-remove'),
};

let state = loadState();
const unread = {};
let overlay = 0; // > 0 enquanto há diálogo aberto ou divisória sendo arrastada
let managingId = null;

// ---------- Estado ----------
function loadState() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
    return {
      ...DEFAULT_STATE,
      ...raw,
      split: { ...DEFAULT_STATE.split, ...(raw.split || {}) },
    };
  } catch (_) {
    return structuredClone(DEFAULT_STATE);
  }
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function account(id) {
  return state.accounts.find((a) => a.id === id);
}

function newId() {
  return crypto.randomUUID().replace(/-/g, '').slice(0, 12);
}

function normalizeState() {
  const ids = new Set(state.accounts.map((a) => a.id));
  if (!ids.has(state.active)) state.active = state.accounts[0]?.id ?? null;
  state.split.ids = state.split.ids.filter((id) => ids.has(id));
  for (const id of Object.keys(state.split.weights)) {
    if (!state.split.ids.includes(id)) delete state.split.weights[id];
  }
}

/** Contas que aparecem agora, na ordem das abas. */
function visibleIds() {
  if (state.mode === 'split') {
    const ids = state.accounts.map((a) => a.id).filter((id) => state.split.ids.includes(id));
    if (ids.length) return ids;
  }
  return state.active ? [state.active] : [];
}

// ---------- Layout das webviews ----------
let sending = false;
let pendingPanes = null;

/** Envia o layout ao Rust em ordem, sempre o mais recente. */
async function pushLayout(panes) {
  pendingPanes = panes;
  if (sending) return;
  sending = true;
  while (pendingPanes) {
    const next = pendingPanes;
    pendingPanes = null;
    try {
      await invoke('set_layout', { panes: next });
    } catch (error) {
      console.error('set_layout', error);
    }
  }
  sending = false;
}

let layoutQueued = false;
function scheduleLayout() {
  if (layoutQueued) return;
  layoutQueued = true;
  requestAnimationFrame(() => {
    layoutQueued = false;
    const panes =
      overlay > 0
        ? []
        : [...els.content.querySelectorAll('.pane-body')]
            .map((el) => {
              const r = el.getBoundingClientRect();
              return {
                id: el.dataset.id,
                x: Math.round(r.left),
                y: Math.round(r.top),
                width: Math.round(r.width),
                height: Math.round(r.height),
              };
            })
            .filter((p) => p.width > 0 && p.height > 0);
    pushLayout(panes);
  });
}

/** Esconde as webviews enquanto um diálogo está aberto ou uma divisória é arrastada,
 *  porque elas ficam por cima da interface. */
function setOverlay(on) {
  overlay = Math.max(0, overlay + (on ? 1 : -1));
  scheduleLayout();
}

// ---------- Renderização ----------
function render() {
  normalizeState();
  document.body.classList.toggle('split', state.mode === 'split');
  renderToolbar();
  renderTabs();
  renderPanes();
  saveState();
}

function renderToolbar() {
  els.modeTabs.setAttribute('aria-pressed', String(state.mode === 'tabs'));
  els.modeSplit.setAttribute('aria-pressed', String(state.mode === 'split'));

  const row = state.split.orientation === 'row';
  els.orientation.hidden = state.mode !== 'split';
  els.orientation.innerHTML = row ? ICONS.columns : ICONS.rows;
  els.orientation.title = row ? 'Colunas lado a lado (clique para linhas)' : 'Linhas empilhadas (clique para colunas)';

  els.notify.innerHTML = state.notifications ? ICONS.bellOn : ICONS.bellOff;
  els.notify.setAttribute('aria-pressed', String(state.notifications));
  els.notify.title = state.notifications ? 'Notificações ativadas' : 'Notificações desativadas';
  els.notify.setAttribute('aria-label', els.notify.title);

  els.theme.innerHTML = ICONS[state.theme];
  els.theme.title = `${THEME_LABEL[state.theme]} (clique para trocar)`;
  els.theme.setAttribute('aria-label', els.theme.title);
  document.documentElement.dataset.theme = state.theme;
}

function renderTabs() {
  els.tabs.replaceChildren(
    ...state.accounts.map((acc) => {
      const selected = state.mode === 'split' ? state.split.ids.includes(acc.id) : acc.id === state.active;
      const tab = document.createElement('button');
      tab.type = 'button';
      tab.className = 'tab';
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-selected', String(selected));
      tab.title = state.mode === 'split' ? 'Mostrar ou ocultar na tela dividida' : acc.name;
      tab.dataset.id = acc.id;

      const check = document.createElement('span');
      check.className = 'check';
      check.innerHTML = selected ? ICONS.check : '';

      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = acc.name;

      tab.append(check, name);

      if (unread[acc.id] > 0) {
        const badge = document.createElement('span');
        badge.className = 'badge';
        badge.textContent = unread[acc.id] > 99 ? '99+' : String(unread[acc.id]);
        tab.append(badge);
      }

      const gear = document.createElement('span');
      gear.className = 'gear';
      gear.dataset.manage = acc.id;
      gear.title = 'Gerenciar conta';
      gear.innerHTML = ICONS.gear;
      tab.append(gear);
      return tab;
    }),
  );
}

function renderPanes() {
  const ids = visibleIds();
  const column = state.mode === 'split' && state.split.orientation === 'column';
  els.content.classList.toggle('column', column);

  if (!state.accounts.length) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.innerHTML =
      '<h1>Conecte sua primeira conta</h1><p>Adicione quantas contas do WhatsApp quiser e use em abas ou lado a lado. Cada conta fica conectada separadamente.</p>';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn primary';
    btn.textContent = 'Adicionar conta';
    btn.addEventListener('click', openAddDialog);
    empty.append(btn);
    els.content.replaceChildren(empty);
    scheduleLayout();
    return;
  }

  const showHeaders = state.mode === 'split';
  const weights = ids.map((id) => state.split.weights[id] || 1);
  const nodes = [];

  ids.forEach((id, index) => {
    const acc = account(id);
    const pane = document.createElement('section');
    pane.className = 'pane';
    pane.style.flexGrow = String(state.mode === 'split' ? weights[index] : 1);

    if (showHeaders) {
      const header = document.createElement('div');
      header.className = 'pane-header';
      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = acc.name;
      const reload = iconButton(ICONS.reload, 'Recarregar', () => invoke('reload_account', { id }));
      const hide = iconButton(ICONS.close, 'Tirar da tela dividida', () => toggleInSplit(id));
      header.append(name, reload, hide);
      pane.append(header);
    }

    const body = document.createElement('div');
    body.className = 'pane-body';
    body.dataset.id = id;
    const label = document.createElement('div');
    const strong = document.createElement('strong');
    strong.textContent = acc.name;
    label.append(strong, document.createTextNode('Carregando o WhatsApp… Se aparecer o QR Code, escaneie com o celular.'));
    body.append(label);
    pane.append(body);

    if (index > 0) nodes.push(splitter(index - 1));
    nodes.push(pane);
  });

  els.content.replaceChildren(...nodes);
  scheduleLayout();
}

function iconButton(svg, title, onClick) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'icon-btn';
  btn.title = title;
  btn.setAttribute('aria-label', title);
  btn.innerHTML = svg;
  btn.addEventListener('click', onClick);
  return btn;
}

// ---------- Divisórias redimensionáveis ----------
function splitter(index) {
  const el = document.createElement('div');
  el.className = 'splitter';
  el.setAttribute('role', 'separator');
  el.title = 'Arraste para redimensionar · duplo clique para igualar';
  el.addEventListener('pointerdown', (event) => startDrag(event, el, index));
  el.addEventListener('dblclick', () => equalize(index));
  return el;
}

function startDrag(event, el, index) {
  if (event.button !== 0) return;
  event.preventDefault();
  const horizontal = state.split.orientation === 'row';
  const panes = [...els.content.querySelectorAll('.pane')];
  const sizes = panes.map((p) => {
    const r = p.getBoundingClientRect();
    return horizontal ? r.width : r.height;
  });
  // Passa a usar os tamanhos em pixels como pesos durante o arraste.
  panes.forEach((p, i) => (p.style.flexGrow = String(sizes[i])));

  const start = horizontal ? event.clientX : event.clientY;
  const a = sizes[index];
  const b = sizes[index + 1];
  const min = Math.min(MIN_PANE, (a + b) / 2);

  el.classList.add('active');
  el.setPointerCapture(event.pointerId);
  document.body.classList.add('dragging');
  document.body.classList.toggle('column-drag', !horizontal);
  setOverlay(true);

  const move = (ev) => {
    const delta = (horizontal ? ev.clientX : ev.clientY) - start;
    const next = Math.min(Math.max(a + delta, min), a + b - min);
    sizes[index] = next;
    sizes[index + 1] = a + b - next;
    panes[index].style.flexGrow = String(sizes[index]);
    panes[index + 1].style.flexGrow = String(sizes[index + 1]);
  };

  const end = () => {
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerup', end);
    el.removeEventListener('pointercancel', end);
    el.classList.remove('active');
    document.body.classList.remove('dragging', 'column-drag');
    const total = sizes.reduce((s, v) => s + v, 0) || 1;
    visibleIds().forEach((id, i) => (state.split.weights[id] = (sizes[i] / total) * sizes.length));
    saveState();
    setOverlay(false);
  };

  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}

function equalize(index) {
  const ids = visibleIds();
  const [left, right] = [ids[index], ids[index + 1]];
  const avg = ((state.split.weights[left] || 1) + (state.split.weights[right] || 1)) / 2;
  state.split.weights[left] = avg;
  state.split.weights[right] = avg;
  render();
}

// ---------- Ações ----------
function selectTab(id) {
  if (state.mode === 'split') {
    toggleInSplit(id);
    return;
  }
  state.active = id;
  render();
}

function toggleInSplit(id) {
  const ids = state.split.ids;
  if (ids.includes(id)) {
    if (ids.length === 1) {
      // Sempre fica pelo menos uma conta na tela dividida.
      return;
    }
    state.split.ids = ids.filter((x) => x !== id);
  } else {
    state.split.ids = [...ids, id];
  }
  render();
}

function setMode(mode) {
  if (mode === state.mode) return;
  state.mode = mode;
  if (mode === 'split' && !state.split.ids.length) {
    state.split.ids = state.accounts.map((a) => a.id);
  }
  render();
}

async function addAccount(name) {
  const acc = { id: newId(), name };
  state.accounts.push(acc);
  state.active = acc.id;
  if (state.mode === 'split') state.split.ids.push(acc.id);
  render();
  try {
    await invoke('open_account', { id: acc.id, name: acc.name });
  } catch (error) {
    console.error('open_account', error);
  }
  scheduleLayout();
}

async function removeAccount(id) {
  try {
    await invoke('remove_account', { id });
  } catch (error) {
    console.error('remove_account', error);
  }
  state.accounts = state.accounts.filter((a) => a.id !== id);
  delete unread[id];
  render();
}

// ---------- Diálogos ----------
function openDialog(dialog) {
  setOverlay(true);
  dialog.showModal();
}

for (const dialog of [els.addDialog, els.manageDialog]) {
  dialog.addEventListener('close', () => setOverlay(false));
  dialog.querySelectorAll('[data-close]').forEach((btn) => btn.addEventListener('click', () => dialog.close()));
}

function openAddDialog() {
  els.addForm.reset();
  openDialog(els.addDialog);
  els.addName.focus();
}

els.addForm.addEventListener('submit', () => {
  const name = els.addName.value.trim();
  if (name) addAccount(name);
});

function openManageDialog(id) {
  const acc = account(id);
  if (!acc) return;
  managingId = id;
  els.manageName.value = acc.name;
  resetRemoveButton();
  openDialog(els.manageDialog);
  els.manageName.select();
}

function resetRemoveButton() {
  els.manageRemove.classList.remove('confirm');
  els.manageRemove.textContent = 'Remover conta';
}

els.manageForm.addEventListener('submit', () => {
  const acc = account(managingId);
  const name = els.manageName.value.trim();
  if (!acc || !name) return;
  acc.name = name;
  invoke('open_account', { id: acc.id, name }).catch(console.error);
  render();
});

els.manageReload.addEventListener('click', () => {
  if (managingId) invoke('reload_account', { id: managingId }).catch(console.error);
  els.manageDialog.close();
});

els.manageRemove.addEventListener('click', () => {
  // Pede um segundo clique: remover apaga a sessão e exige escanear o QR Code de novo.
  if (!els.manageRemove.classList.contains('confirm')) {
    els.manageRemove.classList.add('confirm');
    els.manageRemove.textContent = 'Confirmar remoção';
    return;
  }
  const id = managingId;
  els.manageDialog.close();
  if (id) removeAccount(id);
});

// ---------- Eventos ----------
els.tabs.addEventListener('click', (event) => {
  const gear = event.target.closest('[data-manage]');
  if (gear) {
    event.stopPropagation();
    openManageDialog(gear.dataset.manage);
    return;
  }
  const tab = event.target.closest('.tab');
  if (tab) selectTab(tab.dataset.id);
});

els.tabs.addEventListener('contextmenu', (event) => {
  const tab = event.target.closest('.tab');
  if (!tab) return;
  event.preventDefault();
  openManageDialog(tab.dataset.id);
});

els.add.addEventListener('click', openAddDialog);
els.modeTabs.addEventListener('click', () => setMode('tabs'));
els.modeSplit.addEventListener('click', () => setMode('split'));

els.orientation.addEventListener('click', () => {
  state.split.orientation = state.split.orientation === 'row' ? 'column' : 'row';
  render();
});

els.notify.addEventListener('click', () => {
  state.notifications = !state.notifications;
  invoke('set_notifications', { enabled: state.notifications }).catch(console.error);
  renderToolbar();
  saveState();
});

els.theme.addEventListener('click', () => {
  state.theme = NEXT_THEME[state.theme] || 'system';
  invoke('set_theme', { theme: state.theme }).catch(console.error);
  renderToolbar();
  saveState();
});

window.addEventListener('resize', scheduleLayout);
new ResizeObserver(scheduleLayout).observe(els.content);

// ---------- Início ----------
async function init() {
  render();
  await invoke('set_theme', { theme: state.theme }).catch(console.error);
  await invoke('set_notifications', { enabled: state.notifications }).catch(console.error);

  await listen('wa-unread', ({ payload }) => {
    if (!payload || !account(payload.id)) return;
    unread[payload.id] = payload.count;
    renderTabs();
  });

  for (const acc of state.accounts) {
    try {
      await invoke('open_account', { id: acc.id, name: acc.name });
    } catch (error) {
      console.error('open_account', acc.id, error);
    }
  }
  scheduleLayout();
}

init();

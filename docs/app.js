import { Chess } from './chess.js';
import { chooseChessMove } from './chess-ai.js?v=12';
import { initialBoard, legalMoves, applyMove, aiMove, WHITE, BLACK, sideOf, isKingPiece } from './checkers.js';

const $ = (s) => document.querySelector(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function initTelegram() {
  try {
    if (window.Telegram && window.Telegram.WebApp) {
      const tg = window.Telegram.WebApp;
      tg.ready();
      if (tg.expand) tg.expand();
      if (tg.setHeaderColor) tg.setHeaderColor('#10122b');
    }
  } catch (_) {}
}

// ===== Тема =====
function initTheme() {
  const saved = localStorage.getItem('vasilek_theme');
  if (saved === 'light') document.body.classList.add('light');
  const btn = $('#themeBtn');
  if (btn) btn.addEventListener('click', () => {
    document.body.classList.toggle('light');
    localStorage.setItem('vasilek_theme', document.body.classList.contains('light') ? 'light' : 'dark');
  });
}

// ===== Вкладки =====
document.querySelectorAll('.tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t === tab));
    document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${tab.dataset.view}`));
    if (tab.dataset.view === 'chess') renderChess();
    if (tab.dataset.view === 'checkers') renderCheckers();
  });
});

// ===== Конфетти =====
function celebrate() {
  const colors = ['#ffd166', '#ff6b9d', '#7c6cff', '#4fd1ff', '#5ee6a8', '#ff9f43'];
  for (let i = 0; i < 36; i++) {
    const c = document.createElement('span');
    c.className = 'confetti';
    c.style.left = Math.random() * 100 + 'vw';
    c.style.background = colors[i % colors.length];
    c.style.animationDelay = Math.random() * 0.5 + 's';
    c.style.setProperty('--dx', (Math.random() * 120 - 60) + 'px');
    document.body.appendChild(c);
    setTimeout(() => c.remove(), 2800);
  }
}

// ================= CHAT =================
const RELAY_BASES = ['https://ntfy.adminforge.de'];
const RELAY_INBOX = 'vasilek_in_7f3a9c2e1b6d4a80';
const RELAY_OUTBOX = 'vasilek_out_3c9e7b1d4f60a2c8';
const tgApp = (window.Telegram && window.Telegram.WebApp) || null;
const tgUser = tgApp && tgApp.initDataUnsafe && tgApp.initDataUnsafe.user;
const tgInitData = (tgApp && tgApp.initData) || '';
const MAX_FILE_BYTES = 8 * 1024 * 1024;

const chatMessagesEl = $('#messages');
const chatFormEl = $('#chatForm');
const chatInputEl = $('#chatInput');
const chatSendEl = $('#sendBtn');
const chatTypingEl = $('#chatTyping');
const chatProgressEl = $('#chatProgress');
const progressStageEl = $('#progressStage');
const progressPercentEl = $('#progressPercent');
const progressFillEl = $('#progressFill');
const chatHintEl = $('#chatHint');
const attachBtnEl = $('#attachBtn');
const fileInputEl = $('#fileInput');
const filePreviewEl = $('#filePreview');
const filePreviewImgEl = $('#filePreviewImg');
const filePreviewNameEl = $('#filePreviewName');
const fileRemoveEl = $('#fileRemove');

const chatState = {
  uid: tgUser ? tgUser.id : null,
  cursor: {},
  seen: new Set(),
  eventSeen: new Set(),
  pending: new Map(),
  typingTimer: null,
  messages: [],
  lastServerTs: 0,
  fileMeta: new Map(),
  fileAtt: new Map(),
  filesShown: new Set(),
  selectedFile: null,
  previewUrl: null,
  uploading: false,
};

const cacheKey = chatState.uid ? `vasilek_chat_cache_v2_${chatState.uid}` : null;

function loadCache() {
  if (!cacheKey) return;
  try {
    const raw = JSON.parse(localStorage.getItem(cacheKey) || 'null');
    if (raw && Array.isArray(raw.messages)) {
      chatState.messages = raw.messages.slice(-200);
      chatState.lastServerTs = Number(raw.lastServerTs || 0);
    }
  } catch (_) {}
}

function saveCache() {
  if (!cacheKey) return;
  try {
    localStorage.setItem(cacheKey, JSON.stringify({ messages: chatState.messages.slice(-200), lastServerTs: chatState.lastServerTs }));
  } catch (_) {}
}

function fmtTime(ts) {
  try {
    const d = ts ? new Date(ts * 1000) : new Date();
    return d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  } catch (_) { return ''; }
}

function fmtSize(n) {
  if (!n && n !== 0) return '';
  if (n < 1024) return n + ' Б';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' КБ';
  return (n / 1024 / 1024).toFixed(1) + ' МБ';
}

function scrollChat() { chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight; }

function userInitials(u) {
  const a = ((u && u.first_name) || '').trim();
  const b = ((u && u.last_name) || '').trim();
  let s = ((a[0] || '') + (b[0] || '')).toUpperCase();
  if (!s) s = (((u && u.username) || 'Г')[0] || 'Г').toUpperCase();
  return s;
}

function tgAvatarUrl(u) {
  if (!u) return '';
  if (u.photo_url) return u.photo_url;
  if (u.username) return 'https://t.me/i/userpic/320/' + encodeURIComponent(u.username) + '.jpg';
  return '';
}

function fillAvatar(el, u) {
  if (!el) return;
  el.innerHTML = '';
  const src = tgAvatarUrl(u);
  if (src) {
    const img = document.createElement('img');
    img.src = src;
    img.alt = '';
    img.referrerPolicy = 'no-referrer';
    img.onerror = () => { el.textContent = u ? userInitials(u) : 'Г'; };
    el.appendChild(img);
  } else {
    el.textContent = u ? userInitials(u) : 'Г';
  }
}

function createUserAvatarButton(extraClass) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'user-avatar' + (extraClass ? ' ' + extraClass : '');
  btn.title = 'Твой аккаунт';
  fillAvatar(btn, tgUser);
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    openAccountSheet();
  });
  return btn;
}

function addChatBubble(role, text, ts) {
  const wrap = document.createElement('div');
  wrap.className = `msg ${role === 'user' ? 'user' : 'bot'}`;
  if (role !== 'user') {
    const av = document.createElement('div');
    av.className = 'mini-avatar';
    const avImg = document.createElement('img');
    avImg.src = 'assets/vasek.jpg?v=2';
    avImg.alt = 'Васёк';
    av.appendChild(avImg);
    wrap.appendChild(av);
  }
  const bubble = document.createElement('div');
  bubble.className = 'bubble';
  const body = document.createElement('div');
  body.textContent = text;
  bubble.appendChild(body);
  const t = document.createElement('div');
  t.className = 'msg-time';
  t.textContent = fmtTime(ts);
  bubble.appendChild(t);
  wrap.appendChild(bubble);
  if (role === 'user') wrap.appendChild(createUserAvatarButton('msg-avatar'));
  chatMessagesEl.appendChild(wrap);
  scrollChat();
  return wrap;
}

function addUserAttachmentBubble(file, isImg, url, caption) {
  const wrap = document.createElement('div');
  wrap.className = 'msg user';
  const bubble = document.createElement('div');
  bubble.className = 'bubble';
  if (isImg && url) {
    const img = document.createElement('img');
    img.className = 'chat-photo';
    img.src = url;
    bubble.appendChild(img);
  }
  const body = document.createElement('div');
  body.textContent = caption || file.name;
  bubble.appendChild(body);
  const t = document.createElement('div');
  t.className = 'msg-time';
  t.textContent = fmtTime(Date.now() / 1000);
  bubble.appendChild(t);
  wrap.appendChild(bubble);
  wrap.appendChild(createUserAvatarButton('msg-avatar'));
  chatMessagesEl.appendChild(wrap);
  scrollChat();
}

function addFileCard(meta, att) {
  const wrap = document.createElement('div');
  wrap.className = 'msg bot';
  const av = document.createElement('div');
  av.className = 'mini-avatar';
  const avImg = document.createElement('img');
  avImg.src = 'assets/vasek.jpg?v=2';
  avImg.alt = 'Васёк';
  av.appendChild(avImg);
  wrap.appendChild(av);
  const bubble = document.createElement('div');
  bubble.className = 'bubble file-bubble';
  const card = document.createElement('div');
  card.className = 'file-card';
  const isHtml = /\.html?$/i.test(meta.filename || '') || /html/i.test(meta.mime || '');
  const icon = document.createElement('div');
  icon.className = 'file-icon';
  icon.textContent = isHtml ? '🌐' : '📄';
  const info = document.createElement('div');
  info.className = 'file-info';
  const name = document.createElement('div');
  name.className = 'file-name';
  name.textContent = meta.filename || 'file';
  const sub = document.createElement('div');
  sub.className = 'file-size';
  sub.textContent = [fmtSize(meta.size), meta.caption].filter(Boolean).join(' · ');
  info.appendChild(name);
  info.appendChild(sub);
  const actions = document.createElement('div');
  actions.className = 'file-actions';
  if (isHtml) {
    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.className = 'file-open';
    openBtn.textContent = '🌐 Открыть';
    openBtn.addEventListener('click', async () => {
      if (meta.url) {
        try {
          if (window.Telegram && window.Telegram.WebApp && window.Telegram.WebApp.openLink) {
            window.Telegram.WebApp.openLink(meta.url);
            return;
          }
        } catch (_) {}
        window.open(meta.url, '_blank');
        return;
      }
      openBtn.disabled = true;
      try {
        const res = await fetch(att.url);
        if (!res.ok) throw new Error('http');
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        window.open(url, '_blank');
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      } catch (_) {
        window.open(att.url, '_blank');
      }
      openBtn.disabled = false;
    });
    actions.appendChild(openBtn);
  }
  const dl = document.createElement('button');
  dl.type = 'button';
  dl.className = 'file-download';
  dl.textContent = '⬇ Скачать';
  dl.addEventListener('click', async () => {
    const old = dl.textContent;
    dl.disabled = true;
    dl.textContent = 'Загрузка…';
    try {
      const res = await fetch(att.url);
      if (!res.ok) throw new Error('http');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = meta.filename || 'file';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (_) {
      window.open(att.url, '_blank');
    }
    dl.disabled = false;
    dl.textContent = old;
  });
  actions.appendChild(dl);
  card.appendChild(icon);
  card.appendChild(info);
  card.appendChild(actions);
  bubble.appendChild(card);
  wrap.appendChild(bubble);
  chatMessagesEl.appendChild(wrap);
  scrollChat();
}

function cachePush(role, text, ts, extra) {
  chatState.messages.push({ role, text, ts: ts || Date.now() / 1000, ...(extra || {}) });
  if (chatState.messages.length > 200) chatState.messages = chatState.messages.slice(-200);
  saveCache();
}

function isRecentDuplicate(role, text) {
  const start = Math.max(0, chatState.messages.length - 12);
  for (let i = chatState.messages.length - 1; i >= start; i--) {
    const m = chatState.messages[i];
    if (m.role === role && m.text === text) return true;
  }
  return false;
}

function setChatTyping(show) {
  if (!chatTypingEl) return;
  chatTypingEl.classList.toggle('hidden', !show);
  if (chatState.typingTimer) { clearTimeout(chatState.typingTimer); chatState.typingTimer = null; }
  if (show) chatState.typingTimer = setTimeout(() => chatTypingEl.classList.add('hidden'), 120000);
}

let progressHideTimer = null;
function showProgress(percent, stage) {
  if (!chatProgressEl) return;
  const pct = Math.max(0, Math.min(100, Number(percent) || 0));
  chatProgressEl.classList.remove('hidden');
  if (progressStageEl) progressStageEl.textContent = stage || 'Васёк работает…';
  if (progressPercentEl) progressPercentEl.textContent = pct + '%';
  if (progressFillEl) progressFillEl.style.width = pct + '%';
  if (chatTypingEl) chatTypingEl.classList.add('hidden');
  if (progressHideTimer) { clearTimeout(progressHideTimer); progressHideTimer = null; }
  if (pct >= 100) progressHideTimer = setTimeout(() => hideProgress(), 900);
}

function hideProgress() {
  if (!chatProgressEl) return;
  chatProgressEl.classList.add('hidden');
  if (progressHideTimer) { clearTimeout(progressHideTimer); progressHideTimer = null; }
}

function tryRenderFile(mid) {
  if (chatState.filesShown.has(mid)) return;
  const meta = chatState.fileMeta.get(mid);
  const att = chatState.fileAtt.get(mid);
  if (!meta || !att) return;
  chatState.filesShown.add(mid);
  setChatTyping(false);
  hideProgress();
  addFileCard(meta, att);
  const ts = Number(meta.ts) || Date.now() / 1000;
  const label = `📄 Файл «${meta.filename}»`;
  if (!isRecentDuplicate('assistant', label)) cachePush('assistant', label, ts);
  if (ts > chatState.lastServerTs) { chatState.lastServerTs = ts; saveCache(); }
}

function handleRelayEvent(payload) {
  if (!payload || typeof payload !== 'object') return;
  if (payload.type === 'support_link') {
    if (payload.uid === undefined || Number(payload.uid) === Number(chatState.uid)) handleSupportInvoice(payload);
    return;
  }
  if (payload.type === 'support_error') {
    if (payload.uid === undefined || Number(payload.uid) === Number(chatState.uid)) handleSupportError(payload);
    return;
  }
  if (payload.type === 'progress') {
    if (payload.uid === undefined || Number(payload.uid) === Number(chatState.uid)) {
      showProgress(payload.percent, payload.stage);
    }
    return;
  }
  if (payload.type === 'file') {
    const mid = String(payload.mid || '');
    if (mid) { chatState.fileMeta.set(mid, payload); tryRenderFile(mid); }
    return;
  }
  if (payload.uid !== undefined && Number(payload.uid) !== Number(chatState.uid)) return;
  const mid = String(payload.mid || '');
  const part = Number(payload.part || 0);
  const total = Number(payload.total || 1);
  const key = `${mid}:${part}`;
  if (chatState.seen.has(key)) return;
  chatState.seen.add(key);
  if (chatState.seen.size > 1800) chatState.seen = new Set([...chatState.seen].slice(-900));
  let entry = chatState.pending.get(mid);
  if (!entry) {
    entry = { role: payload.role === 'user' ? 'user' : 'assistant', parts: new Array(total), have: 0, total, ts: payload.ts };
    chatState.pending.set(mid, entry);
  }
  entry.parts[part] = String(payload.text || '');
  entry.have += 1;
  if (entry.have >= entry.total) {
    chatState.pending.delete(mid);
    const fullText = entry.parts.join('');
    if (!fullText.trim()) return;
    if (entry.role === 'assistant') { setChatTyping(false); hideProgress(); }
    const ts = Number(entry.ts) || Date.now() / 1000;
    if (isRecentDuplicate(entry.role, fullText)) {
      if (ts > chatState.lastServerTs) { chatState.lastServerTs = ts; saveCache(); }
      return;
    }
    addChatBubble(entry.role, fullText, ts);
    cachePush(entry.role, fullText, ts);
    if (ts > chatState.lastServerTs) { chatState.lastServerTs = ts; saveCache(); }
  }
}

function handleAttachmentEvent(ev) {
  const att = ev.attachment || {};
  const name = String(att.name || '');
  if (!name.startsWith('f_')) return;
  const mid = name.slice(2);
  chatState.fileAtt.set(mid, { url: att.url, name, size: att.size, type: att.type });
  tryRenderFile(mid);
}

function handleRelayLine(base, line) {
  const s = String(line || '').trim();
  if (!s) return;
  let ev;
  try { ev = JSON.parse(s); } catch (_) { return; }
  if (ev.event && ev.event !== 'message') return;
  if (ev.id) {
    if (chatState.eventSeen.has(ev.id)) return;
    chatState.eventSeen.add(ev.id);
    if (chatState.eventSeen.size > 2000) chatState.eventSeen = new Set([...chatState.eventSeen].slice(-1000));
    chatState.cursor[base] = ev.id;
  }
  if (ev.attachment) { handleAttachmentEvent(ev); return; }
  let payload;
  try { payload = JSON.parse(ev.message || ''); } catch (_) { return; }
  handleRelayEvent(payload);
}

async function pollRelayBase(base) {
  const since = chatState.cursor[base] || '10s';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const url = `${base}/${RELAY_OUTBOX}/json?poll=1&since=${encodeURIComponent(since)}`;
    const res = await fetch(url, { signal: controller.signal, cache: 'no-store' });
    if (!res.ok) return;
    const text = await res.text();
    for (const line of text.split('\n')) handleRelayLine(base, line);
  } catch (_) {
  } finally {
    clearTimeout(timer);
  }
}

// Мгновенная доставка через поток ntfy; опрос ниже работает как страховка.
async function streamRelayBase(base) {
  const since = chatState.cursor[base] || '10s';
  const controller = new AbortController();
  const res = await fetch(`${base}/${RELAY_OUTBOX}/json?since=${encodeURIComponent(since)}`, {
    signal: controller.signal,
    cache: 'no-store',
  });
  if (!res.ok || !res.body || typeof res.body.getReader !== 'function') throw new Error('stream unavailable');
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx);
      buf = buf.slice(idx + 1);
      handleRelayLine(base, line);
    }
  }
}

async function pollRelayLoop(base) {
  while (chatState.uid && tgInitData) {
    await pollRelayBase(base);
    await sleep(1400);
  }
}

async function streamRelayLoop(base) {
  while (chatState.uid && tgInitData) {
    try {
      await streamRelayBase(base);
    } catch (_) {}
    await sleep(1200);
  }
}

async function relayPostInbox(payload) {
  const body = JSON.stringify(payload);
  const results = await Promise.allSettled(
    RELAY_BASES.map((base) =>
      fetch(`${base}/${RELAY_INBOX}`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body })
        .then((r) => ({ ok: r.ok }))
    )
  );
  return results.some((r) => r.status === 'fulfilled' && r.value && r.value.ok);
}

async function sendChatMessage(text) {
  if (!chatState.uid || !tgInitData) return;
  const cid = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
  addChatBubble('user', text, Date.now() / 1000);
  cachePush('user', text, Date.now() / 1000, { local: true });
  showProgress(2, 'Отправляю сообщение…');
  const ok = await relayPostInbox({ v: 1, type: 'msg', cid, uid: chatState.uid, text, initData: tgInitData, ts: Date.now() });
  if (!ok) {
    setChatTyping(false);
    hideProgress();
    addChatBubble('assistant', '⚠️ Не удалось отправить сообщение. Проверь интернет и попробуй ещё раз.');
  }
}

function clearSelectedFile() {
  if (chatState.previewUrl) { try { URL.revokeObjectURL(chatState.previewUrl); } catch (_) {} chatState.previewUrl = null; }
  chatState.selectedFile = null;
  if (fileInputEl) fileInputEl.value = '';
  if (filePreviewEl) filePreviewEl.classList.add('hidden');
  if (filePreviewImgEl) filePreviewImgEl.classList.add('hidden');
}

async function sendAttachment(file, caption) {
  if (!chatState.uid || !tgInitData || chatState.uploading) return;
  const isImg = (file.type || '').startsWith('image/');
  const previewUrl = isImg ? URL.createObjectURL(file) : null;
  addUserAttachmentBubble(file, isImg, previewUrl, caption);
  cachePush('user', `📎 ${file.name}${caption ? ' — ' + caption : ''}`, Date.now() / 1000, { local: true });
  if (isImg && previewUrl) setTimeout(() => { try { URL.revokeObjectURL(previewUrl); } catch (_) {} }, 60000);
  chatState.uploading = true;
  if (chatSendEl) chatSendEl.disabled = true;
  showProgress(3, 'Готовлю вложение…');
  try {
    const uploadId = 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
    const cid = 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
    const meta = {
      v: 1, type: 'file_meta', cid, uid: chatState.uid, initData: tgInitData, upload_id: uploadId,
      filename: file.name || 'file', caption: caption || '', kind: isImg ? 'photo' : 'file',
      mime: file.type || 'application/octet-stream', ts: Date.now(),
    };
    const okMeta = await relayPostInbox(meta);
    if (!okMeta) throw new Error('meta');
    showProgress(8, 'Отправляю файл…');
    const res = await fetch(`${RELAY_BASES[0]}/${RELAY_INBOX}`, {
      method: 'PUT',
      headers: { Filename: uploadId, 'Content-Type': 'application/octet-stream' },
      body: file,
    });
    if (!res.ok) throw new Error('upload');
    showProgress(12, 'Файл загружен, жду ответа…');
    clearSelectedFile();
    if (chatInputEl) chatInputEl.value = '';
  } catch (_) {
    setChatTyping(false);
    hideProgress();
    addChatBubble('assistant', '⚠️ Не удалось прикрепить файл. Попробуй ещё раз или файл поменьше (до 8 МБ).');
  } finally {
    chatState.uploading = false;
    if (chatSendEl) chatSendEl.disabled = false;
  }
}

async function requestChatHistory() {
  if (!chatState.uid || !tgInitData) return;
  const cid = 'h' + Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
  await relayPostInbox({
    v: 1, type: 'history', cid, uid: chatState.uid, initData: tgInitData,
    since_ts: chatState.lastServerTs || 0, ts: Date.now(),
  });
}

// ===== Профиль Telegram и поддержка разработки звёздами =====
const SUPPORT_ACCOUNT = '@Fifnid';
const supportState = { amount: 25, busy: false, timer: null };

function openAccountSheet() {
  const sheet = $('#accountSheet');
  if (!sheet) return;
  const name = tgUser ? [tgUser.first_name, tgUser.last_name].filter(Boolean).join(' ') : '';
  const displayName = name || (tgUser && tgUser.username ? '@' + tgUser.username : 'Гость');
  const nm = $('#accountName'); if (nm) nm.textContent = displayName;
  const un = $('#accountUsername'); if (un) un.textContent = tgUser && tgUser.username ? '@' + tgUser.username : (tgUser ? 'username не указан' : 'Открой через Telegram');
  const id = $('#accountId'); if (id) id.textContent = tgUser && tgUser.id ? 'Telegram ID: ' + tgUser.id : 'Аккаунт не определён';
  const badge = $('#accountBadge'); if (badge) badge.textContent = tgUser ? '✓ Аккаунт Telegram подтверждён' : 'Открой мини-приложение из Telegram';
  fillAvatar($('#accountAvatar'), tgUser);
  sheet.classList.remove('hidden');
}

function closeAccountSheet() {
  const sheet = $('#accountSheet');
  if (sheet) sheet.classList.add('hidden');
}

function updateSupportSelection() {
  document.querySelectorAll('.star-btn').forEach((b) => b.classList.toggle('active', Number(b.dataset.amount) === Number(supportState.amount)));
  const send = $('#supportSend');
  if (send) send.textContent = supportState.busy ? 'Создаю счёт…' : `Отправить ${supportState.amount} ⭐`;
}

function openSupportSheet() {
  const sheet = $('#supportSheet');
  if (!sheet) return;
  const st = $('#supportStatus');
  if (st) {
    st.textContent = chatState.uid && tgInitData
      ? `Звёзды уходят ${SUPPORT_ACCOUNT} через Telegram Stars.`
      : 'Открой мини-приложение через Telegram, чтобы поддержать разработку звёздами.';
  }
  updateSupportSelection();
  sheet.classList.remove('hidden');
}

function closeSupportSheet() {
  const sheet = $('#supportSheet');
  if (sheet) sheet.classList.add('hidden');
}

async function sendSupportInvoice() {
  const st = $('#supportStatus');
  if (!chatState.uid || !tgInitData) {
    if (st) st.textContent = 'Открой через Telegram, чтобы отправить звёзды.';
    return;
  }
  if (supportState.busy) return;
  let amount = Number(supportState.amount) || 0;
  const custom = $('#customStars');
  if (custom && custom.value.trim()) amount = parseInt(custom.value.trim(), 10) || 0;
  if (!Number.isInteger(amount) || amount < 1 || amount > 10000) {
    if (st) st.textContent = 'Введи целое число звёзд от 1 до 10 000.';
    return;
  }
  supportState.amount = amount;
  supportState.busy = true;
  updateSupportSelection();
  if (st) st.textContent = 'Создаю счёт на оплату…';
  if (supportState.timer) { clearTimeout(supportState.timer); supportState.timer = null; }
  supportState.timer = setTimeout(() => {
    if (!supportState.busy) return;
    supportState.busy = false;
    supportState.timer = null;
    updateSupportSelection();
    const st2 = $('#supportStatus');
    if (st2) st2.textContent = '⚠️ Бот не ответил за 25 секунд. Проверь интернет и попробуй ещё раз.';
  }, 25000);
  const cid = 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
  const ok = await relayPostInbox({ v: 1, type: 'support_invoice', cid, uid: chatState.uid, initData: tgInitData, amount, ts: Date.now() });
  if (!ok) {
    if (supportState.timer) { clearTimeout(supportState.timer); supportState.timer = null; }
    supportState.busy = false;
    updateSupportSelection();
    if (st) st.textContent = '⚠️ Не удалось связаться с Telegram-ботом. Попробуй ещё раз.';
  }
}

function handleSupportError(payload) {
  if (supportState.timer) { clearTimeout(supportState.timer); supportState.timer = null; }
  supportState.busy = false;
  updateSupportSelection();
  const st = $('#supportStatus');
  if (st) st.textContent = '⚠️ ' + (payload.error || 'Не удалось создать счёт на оплату.');
}

function handleSupportInvoice(payload) {
  if (supportState.timer) { clearTimeout(supportState.timer); supportState.timer = null; }
  const url = payload && payload.url;
  const amount = Number(payload && payload.amount) || supportState.amount;
  supportState.busy = false;
  updateSupportSelection();
  const st = $('#supportStatus');
  if (!url) {
    if (st) st.textContent = '⚠️ Не удалось получить ссылку на оплату.';
    return;
  }
  if (st) st.textContent = 'Открываю окно оплаты Telegram Stars…';
  const onStatus = (status) => {
    if (st) {
      if (status === 'paid') st.textContent = `⭐ Спасибо за поддержку! Отправлено ${amount} ⭐.`;
      else if (status === 'cancelled') st.textContent = 'Оплата отменена.';
      else if (status === 'failed') st.textContent = '⚠️ Оплата не прошла. Попробуй ещё раз.';
      else st.textContent = 'Окно оплаты открыто…';
    }
    if (status === 'paid') setTimeout(closeSupportSheet, 1800);
  };
  try {
    if (tgApp && typeof tgApp.openInvoice === 'function') {
      tgApp.openInvoice(url, onStatus);
      return;
    }
  } catch (_) {}
  window.open(url, '_blank');
  onStatus('pending');
}

function initProfileAndSupport() {
  const profileBtn = $('#profileBtn');
  if (profileBtn) {
    const av = document.createElement('span');
    av.className = 'user-avatar';
    fillAvatar(av, tgUser);
    profileBtn.appendChild(av);
    profileBtn.addEventListener('click', openAccountSheet);
  }
  const accountClose = $('#accountClose'); if (accountClose) accountClose.addEventListener('click', closeAccountSheet);
  const accountSheet = $('#accountSheet'); if (accountSheet) accountSheet.addEventListener('click', (e) => { if (e.target === accountSheet) closeAccountSheet(); });
  const supportBtn = $('#supportBtn'); if (supportBtn) supportBtn.addEventListener('click', openSupportSheet);
  const supportFromAccount = $('#supportFromAccount'); if (supportFromAccount) supportFromAccount.addEventListener('click', () => { closeAccountSheet(); openSupportSheet(); });
  const supportClose = $('#supportClose'); if (supportClose) supportClose.addEventListener('click', closeSupportSheet);
  const supportSheet = $('#supportSheet'); if (supportSheet) supportSheet.addEventListener('click', (e) => { if (e.target === supportSheet) closeSupportSheet(); });
  document.querySelectorAll('.star-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const amt = Number(btn.dataset.amount || 0);
      if (amt > 0) {
        supportState.amount = amt;
        const custom = $('#customStars'); if (custom) custom.value = '';
        updateSupportSelection();
      }
    });
  });
  const custom = $('#customStars');
  if (custom) custom.addEventListener('input', () => {
    const v = parseInt(custom.value, 10);
    if (v > 0) { supportState.amount = v; updateSupportSelection(); }
  });
  const supportSend = $('#supportSend'); if (supportSend) supportSend.addEventListener('click', sendSupportInvoice);
  updateSupportSelection();
}

function initChat() {
  if (!chatMessagesEl) return;
  loadCache();
  const cached = chatState.messages.slice();
  cached.forEach((m) => addChatBubble(m.role === 'user' ? 'user' : 'assistant', m.text, m.ts));

  if (!chatState.uid || !tgInitData) {
    if (chatHintEl) chatHintEl.textContent = 'Чат доступен внутри Telegram — открой мини-приложение через бота «Васёк».';
    if (chatInputEl) { chatInputEl.disabled = true; chatInputEl.placeholder = 'Открой через бота в Telegram'; }
    if (chatSendEl) chatSendEl.disabled = true;
    if (attachBtnEl) attachBtnEl.disabled = true;
    if (cached.length === 0) addChatBubble('assistant', 'Привет! Я — Васёк. Открой меня через кнопку «Васёк» в чате с ботом в Telegram — и здесь можно будет переписываться со мной, прикреплять фото и файлы, а ещё сыграть в шахматы и шашки.');
    return;
  }
  if (chatHintEl) chatHintEl.textContent = 'Чат синхронизирован с Telegram · сообщения из приложения приходят в Telegram';

  chatFormEl.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = (chatInputEl.value || '').trim();
    if (chatState.selectedFile) {
      sendAttachment(chatState.selectedFile, text);
      return;
    }
    if (!text) return;
    chatInputEl.value = '';
    chatInputEl.style.height = 'auto';
    sendChatMessage(text);
  });
  chatInputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); chatFormEl.requestSubmit(); }
  });
  chatInputEl.addEventListener('input', () => {
    chatInputEl.style.height = 'auto';
    chatInputEl.style.height = Math.min(chatInputEl.scrollHeight, 120) + 'px';
  });

  if (attachBtnEl && fileInputEl) {
    attachBtnEl.addEventListener('click', () => fileInputEl.click());
    fileInputEl.addEventListener('change', () => {
      const f = fileInputEl.files && fileInputEl.files[0];
      if (!f) return;
      if (f.size > MAX_FILE_BYTES) {
        addChatBubble('assistant', '📦 Файл больше 8 МБ — не смогу прикрепить в приложении. Пришли его прямо в Telegram-чат.');
        clearSelectedFile();
        return;
      }
      clearSelectedFile();
      chatState.selectedFile = f;
      if (filePreviewNameEl) filePreviewNameEl.textContent = `${f.name} · ${fmtSize(f.size)}`;
      if (filePreviewImgEl) {
        if ((f.type || '').startsWith('image/')) {
          chatState.previewUrl = URL.createObjectURL(f);
          filePreviewImgEl.src = chatState.previewUrl;
          filePreviewImgEl.classList.remove('hidden');
        } else {
          filePreviewImgEl.classList.add('hidden');
        }
      }
      if (filePreviewEl) filePreviewEl.classList.remove('hidden');
    });
  }
  if (fileRemoveEl) fileRemoveEl.addEventListener('click', clearSelectedFile);

  document.querySelectorAll('.chip:not(.support-chip)').forEach((chip) => {
    chip.addEventListener('click', () => {
      if (chatState.uploading) return;
      const text = chip.dataset.text || chip.textContent.trim();
      sendChatMessage(text);
    });
  });

  requestChatHistory();
  RELAY_BASES.forEach((b) => {
    pollRelayLoop(b);
    streamRelayLoop(b);
  });
}

// ================= CHESS =================
const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const chessState = { game: new Chess(), selected: null, legal: [], history: [], lastMove: null, aiThinking: false };

// ===== Плавная анимация ходов (шахматы и шашки) =====
function playSlide(el, frames, duration, easing) {
  if (!el || typeof el.animate !== 'function') return;
  try {
    el.animate(frames, {
      duration,
      easing: easing || 'cubic-bezier(0.22, 0.61, 0.36, 1)',
      fill: 'none',
    });
  } catch (_) {}
}

function animateChessMove(fromSq, toSq, flags) {
  const bw = chessBoardEl && chessBoardEl.clientWidth;
  const bh = chessBoardEl && chessBoardEl.clientHeight;
  if (!bw || !bh || !fromSq || !toSq) return;
  const sqW = bw / 8;
  const sqH = bh / 8;
  const fromCol = FILES.indexOf(fromSq[0]);
  const toCol = FILES.indexOf(toSq[0]);
  const fromRank = parseInt(fromSq[1], 10);
  const toRank = parseInt(toSq[1], 10);
  if (fromCol < 0 || toCol < 0 || !fromRank || !toRank) return;
  const dx = (fromCol - toCol) * sqW;
  const dy = (toRank - fromRank) * sqH;
  const destSq = chessBoardEl.querySelector(`.sq[data-sq="${toSq}"]`);
  playSlide(destSq && destSq.querySelector('.piece-img'), [
    { transform: `translate(${dx}px, ${dy}px)` },
    { transform: 'translate(0px, 0px)' },
  ], 260);
  // Рокировка: одновременно двигаем ладью.
  if (flags && (flags.indexOf('k') >= 0 || flags.indexOf('q') >= 0)) {
    const rank = toSq[1];
    const rookFrom = (flags.indexOf('k') >= 0 ? 'h' : 'a') + rank;
    const rookTo = (flags.indexOf('k') >= 0 ? 'f' : 'd') + rank;
    const rdx = (FILES.indexOf(rookFrom[0]) - FILES.indexOf(rookTo[0])) * sqW;
    const rookDest = chessBoardEl.querySelector(`.sq[data-sq="${rookTo}"]`);
    playSlide(rookDest && rookDest.querySelector('.piece-img'), [
      { transform: `translate(${rdx}px, 0px)` },
      { transform: 'translate(0px, 0px)' },
    ], 280);
  }
}

function animateCheckersMove(mv) {
  if (!mv || !checkersBoardEl) return;
  const bw = checkersBoardEl.clientWidth;
  const bh = checkersBoardEl.clientHeight;
  if (!bw || !bh) return;
  const sqW = bw / 8;
  const sqH = bh / 8;
  const destSq = checkersBoardEl.querySelector(`.sq[data-i="${mv.to}"]`);
  const disc = destSq && destSq.querySelector('.disc');
  if (!disc) return;
  const points = [mv.from, ...(Array.isArray(mv.steps) && mv.steps.length ? mv.steps : [mv.to])];
  if (points[points.length - 1] !== mv.to) points.push(mv.to);
  const toCol = mv.to & 7;
  const toRow = mv.to >> 3;
  const frames = points.map((p) => ({
    transform: `translate(${((p & 7) - toCol) * sqW}px, ${((p >> 3) - toRow) * sqH}px)`,
  }));
  const duration = points.length > 2 ? Math.max(300, 200 * (points.length - 1)) : 280;
  playSlide(disc, frames, duration, points.length > 2 ? 'ease-in-out' : 'cubic-bezier(0.22, 0.61, 0.36, 1)');
}
function fitBoard(el) {
  const frame = el && el.parentElement;
  if (!frame) return;
  const w = frame.clientWidth - 8;
  const h = frame.clientHeight - 8;
  const m = Math.min(w, h);
  if (m > 80) {
    const size = Math.round(Math.min(m, 560));
    el.style.width = size + 'px';
    el.style.height = size + 'px';
  }
}
const chessBoardEl = $('#chessBoard');
const chessStatusEl = $('#chessStatus');
const chessLevelEl = $('#chessLevel');

function chessSquares() {
  const g = chessState.game;
  const out = [];
  for (let r = 7; r >= 0; r--) {
    for (let c = 0; c < 8; c++) {
      const sqName = FILES[c] + (r + 1);
      out.push({ sq: sqName, piece: g.get(sqName), light: (r + c) % 2 === 1 });
    }
  }
  return out;
}

function renderChess() {
  const g = chessState.game;
  chessBoardEl.innerHTML = '';
  chessSquares().forEach(({ sq, piece, light }) => {
    const el = document.createElement('div');
    el.className = `sq ${light ? 'light' : 'dark'}`;
    el.dataset.sq = sq;
    if (chessState.selected === sq) el.classList.add('selected');
    if (chessState.lastMove && (chessState.lastMove.from === sq || chessState.lastMove.to === sq)) el.classList.add('lastmove');
    if (piece) {
      const target = chessState.legal.find((m) => m.to === sq);
      if (target) el.classList.add('capture');
      const img = document.createElement('img');
      img.className = 'piece-img';
      img.src = `pieces/${piece.color}${piece.type.toUpperCase()}.svg`;
      img.alt = '';
      img.draggable = false;
      el.appendChild(img);
    } else if (chessState.legal.some((m) => m.to === sq)) {
      el.classList.add('legal');
    }
    chessBoardEl.appendChild(el);
  });
  if (g.in_checkmate()) {
    chessStatusEl.textContent = g.turn() === 'w' ? 'Мат! ИИ победил' : 'Мат! Вы победили 🎉';
  } else if (g.in_stalemate() || g.in_draw()) {
    chessStatusEl.textContent = 'Ничья';
  } else if (chessState.aiThinking) {
    chessStatusEl.textContent = 'ИИ думает…';
  } else {
    chessStatusEl.textContent = g.turn() === 'w' ? 'Ваш ход (белые)' : 'Ход чёрных';
  }
  fitBoard(chessBoardEl);
}

function chessOnSquare(sq) {
  const g = chessState.game;
  if (chessState.aiThinking || g.game_over()) return;
  const piece = g.get(sq);
  if (chessState.selected) {
    const mv = chessState.legal.find((m) => m.to === sq);
    if (mv) {
      try {
        const res = g.move({ from: mv.from, to: mv.to, promotion: mv.promotion || 'q' });
        if (res) {
          chessState.history.push(1);
          chessState.lastMove = { from: mv.from, to: mv.to };
          chessState.selected = null;
          chessState.legal = [];
          const aiNext = g.turn() === 'b' && !g.game_over();
          chessState.aiThinking = aiNext;
          if (g.in_checkmate() && g.turn() === 'b') celebrate();
          renderChess();
          animateChessMove(mv.from, mv.to, res.flags || '');
          if (aiNext) setTimeout(() => chessAiTurn(), 300);
          return;
        }
      } catch (_) {}
    }
  }
  if (piece && piece.color === g.turn()) {
    chessState.selected = sq;
    chessState.legal = g.moves({ square: sq, verbose: true }).map((m) => ({ from: m.from, to: m.to, promotion: m.promotion }));
  } else {
    chessState.selected = null;
    chessState.legal = [];
  }
  renderChess();
}

async function chessAiTurn() {
  const g = chessState.game;
  if (g.turn() !== 'b' || g.game_over()) { chessState.aiThinking = false; renderChess(); return; }
  chessState.aiThinking = true;
  await sleep(220);
  let mv = null;
  try {
    mv = await new Promise((resolve) => setTimeout(() => resolve(chooseChessMove(g, Number(chessLevelEl.value || 2))), 0));
  } catch (_) { mv = null; }
  let aiRes = null;
  if (mv) {
    try {
      aiRes = g.move({ from: mv.from, to: mv.to, promotion: mv.promotion || 'q' });
      chessState.history.push(2);
      chessState.lastMove = { from: mv.from, to: mv.to };
    } catch (_) { aiRes = null; }
  }
  chessState.aiThinking = false;
  renderChess();
  if (aiRes) animateChessMove(mv.from, mv.to, aiRes.flags || '');
}

chessBoardEl.addEventListener('click', (e) => {
  const sq = e.target.closest('.sq');
  if (sq) chessOnSquare(sq.dataset.sq);
});

$('#chessNew').addEventListener('click', () => {
  chessState.game = new Chess();
  chessState.selected = null;
  chessState.legal = [];
  chessState.history = [];
  chessState.lastMove = null;
  chessState.aiThinking = false;
  renderChess();
});

$('#chessUndo').addEventListener('click', () => {
  const g = chessState.game;
  if (!chessState.history.length || chessState.aiThinking) return;
  const steps = chessState.history.length >= 2 ? 2 : 1;
  for (let i = 0; i < steps; i++) { try { g.undo(); } catch (_) { break; } chessState.history.pop(); }
  chessState.selected = null;
  chessState.legal = [];
  chessState.lastMove = null;
  renderChess();
});

// ================= CHECKERS =================
const checkersState = { board: initialBoard(), side: WHITE, selected: null, legal: [], history: [], lastMove: null, aiThinking: false };
const checkersBoardEl = $('#checkersBoard');
const checkersStatusEl = $('#checkersStatus');
const checkersLevelEl = $('#checkersLevel');

function renderCheckers() {
  checkersBoardEl.innerHTML = '';
  const b = checkersState.board;
  for (let i = 0; i < 64; i++) {
    const r = i >> 3, c = i & 7;
    const el = document.createElement('div');
    const isDark = (r + c) % 2 === 1;
    el.className = `sq ${isDark ? 'checkers-dark' : 'checkers-light'}`;
    el.dataset.i = String(i);
    const piece = b[i];
    if (piece) {
      const s = sideOf(piece);
      const disc = document.createElement('div');
      disc.className = `disc ${s === WHITE ? 'white' : 'black'}` + (isKingPiece(piece) ? ' king' : '');
      el.appendChild(disc);
      if (checkersState.selected === i) el.classList.add('selected');
    }
    if (checkersState.lastMove && (checkersState.lastMove.from === i || checkersState.lastMove.to === i)) el.classList.add('lastmove');
    if (isDark && checkersState.legal.length) {
      const targets = checkersState.legal.filter((m) => m.to === i);
      if (targets.length) {
        const fromSelected = checkersState.selected !== null && targets.some((m) => m.from === checkersState.selected);
        if (fromSelected) el.classList.add(targets[0].captures.length ? 'capture' : 'legal');
        else if (checkersState.selected === null) el.classList.add('legal');
      }
    }
    checkersBoardEl.appendChild(el);
  }
  const opp = checkersState.side === WHITE ? BLACK : WHITE;
  const oppMoves = legalMoves(checkersState.board, opp);
  const myMoves = legalMoves(checkersState.board, checkersState.side);
  if (!myMoves.length) checkersStatusEl.textContent = checkersState.side === WHITE ? 'Вы проиграли 😔' : 'Вы победили 🎉';
  else if (!oppMoves.length) checkersStatusEl.textContent = checkersState.side === WHITE ? 'Вы победили 🎉' : 'Вы проиграли 😔';
  else if (checkersState.aiThinking) checkersStatusEl.textContent = 'ИИ думает…';
  else checkersStatusEl.textContent = checkersState.side === WHITE ? 'Ваш ход (белые)' : 'Ход чёрных';
  fitBoard(checkersBoardEl);
}

function checkersOnSquare(i) {
  if (checkersState.aiThinking || checkersState.side !== WHITE) return;
  const b = checkersState.board;
  if (checkersState.selected !== null) {
    const mv = checkersState.legal.find((m) => m.from === checkersState.selected && m.to === i);
    if (mv) {
      checkersState.board = applyMove(b, mv, WHITE);
      checkersState.side = BLACK;
      checkersState.history.push(mv);
      checkersState.lastMove = { from: mv.from, to: mv.to };
      checkersState.selected = null;
      checkersState.legal = [];
      const blackMoves = legalMoves(checkersState.board, BLACK);
      const aiNext = blackMoves.length > 0;
      checkersState.aiThinking = aiNext;
      if (!aiNext) celebrate();
      renderCheckers();
      animateCheckersMove(mv);
      if (aiNext) setTimeout(() => checkersAiTurn(), 320);
      return;
    }
  }
  if (b[i] && sideOf(b[i]) === WHITE) {
    checkersState.selected = i;
    checkersState.legal = legalMoves(b, WHITE).filter((m) => m.from === i);
  } else {
    checkersState.selected = null;
    checkersState.legal = [];
  }
  renderCheckers();
}

async function checkersAiTurn() {
  if (checkersState.side === WHITE) { checkersState.aiThinking = false; renderCheckers(); return; }
  checkersState.aiThinking = true;
  await sleep(240);
  const depth = Number(checkersLevelEl.value || 4);
  const mv = await new Promise((resolve) => setTimeout(() => resolve(aiMove(checkersState.board, BLACK, depth)), 0));
  if (mv) {
    checkersState.board = applyMove(checkersState.board, mv, BLACK);
    checkersState.side = WHITE;
    checkersState.history.push(mv);
    checkersState.lastMove = { from: mv.from, to: mv.to };
  }
  checkersState.aiThinking = false;
  renderCheckers();
  if (mv) animateCheckersMove(mv);
}

checkersBoardEl.addEventListener('click', (e) => {
  const sq = e.target.closest('.sq');
  if (sq) checkersOnSquare(Number(sq.dataset.i));
});

$('#checkersNew').addEventListener('click', () => {
  checkersState.board = initialBoard();
  checkersState.side = WHITE;
  checkersState.selected = null;
  checkersState.legal = [];
  checkersState.history = [];
  checkersState.lastMove = null;
  checkersState.aiThinking = false;
  renderCheckers();
});

$('#checkersUndo').addEventListener('click', () => {
  if (checkersState.aiThinking || !checkersState.history.length) return;
  const hist = checkersState.history.slice();
  hist.pop();
  let bb = initialBoard();
  let side = WHITE;
  for (const mv of hist) { bb = applyMove(bb, mv, side); side = side === WHITE ? BLACK : WHITE; }
  checkersState.board = bb;
  checkersState.side = WHITE;
  checkersState.history = hist;
  checkersState.selected = null;
  checkersState.legal = [];
  checkersState.lastMove = null;
  renderCheckers();
});

window.addEventListener('resize', () => {
  if (document.querySelector('#view-chess').classList.contains('active')) fitBoard(chessBoardEl);
  if (document.querySelector('#view-checkers').classList.contains('active')) fitBoard(checkersBoardEl);
});

// ---------- init ----------
initTelegram();
initTheme();
initProfileAndSupport();
renderChess();
renderCheckers();
initChat();

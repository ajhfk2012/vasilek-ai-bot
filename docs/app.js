import { Chess } from './chess.js';
import { chooseChessMove } from './chess-ai.js?v=9';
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

async function pollRelayBase(base) {
  const since = chatState.cursor[base] || '10s';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const url = `${base}/${RELAY_OUTBOX}/json?poll=1&since=${encodeURIComponent(since)}`;
    const res = await fetch(url, { signal: controller.signal, cache: 'no-store' });
    if (!res.ok) return;
    const text = await res.text();
    for (const line of text.split('\n')) {
      const s = line.trim();
      if (!s) continue;
      let ev;
      try { ev = JSON.parse(s); } catch (_) { continue; }
      if (ev.event && ev.event !== 'message') continue;
      if (ev.id) chatState.cursor[base] = ev.id;
      if (ev.attachment) { handleAttachmentEvent(ev); continue; }
      let payload;
      try { payload = JSON.parse(ev.message || ''); } catch (_) { continue; }
      handleRelayEvent(payload);
    }
  } catch (_) {
  } finally {
    clearTimeout(timer);
  }
}

async function pollRelayLoop(base) {
  while (chatState.uid && tgInitData) {
    await pollRelayBase(base);
    await sleep(2000);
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

  document.querySelectorAll('.chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      if (chatState.uploading) return;
      const text = chip.dataset.text || chip.textContent.trim();
      sendChatMessage(text);
    });
  });

  requestChatHistory();
  RELAY_BASES.forEach((b) => pollRelayLoop(b));
}

// ================= CHESS =================
const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const chessState = { game: new Chess(), selected: null, legal: [], history: [], lastMove: null, aiThinking: false };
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
          if (g.in_checkmate() && g.turn() === 'b') celebrate();
          renderChess();
          chessAiTurn();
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
  if (g.turn() !== 'b' || g.game_over()) return;
  chessState.aiThinking = true;
  renderChess();
  await sleep(120);
  let mv = null;
  try {
    mv = await new Promise((resolve) => setTimeout(() => resolve(chooseChessMove(g, Number(chessLevelEl.value || 2))), 0));
  } catch (_) { mv = null; }
  if (mv) {
    try {
      g.move({ from: mv.from, to: mv.to, promotion: mv.promotion || 'q' });
      chessState.history.push(2);
      chessState.lastMove = { from: mv.from, to: mv.to };
    } catch (_) {}
  }
  chessState.aiThinking = false;
  renderChess();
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
      if (!legalMoves(checkersState.board, BLACK).length) celebrate();
      renderCheckers();
      checkersAiTurn();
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
  if (checkersState.side === WHITE) return;
  checkersState.aiThinking = true;
  renderCheckers();
  await sleep(140);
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
renderChess();
renderCheckers();
initChat();

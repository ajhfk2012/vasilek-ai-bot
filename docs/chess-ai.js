// Шахматный ИИ мини-приложения «Василёк».
// Оценка: материал + таблицы позиций; поиск: negamax + альфа-бета + quiescence + итеративное углубление.

export const PIECE_VALUE = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
const MATE = 100000;
const now = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());

// Таблицы позиций для белых; строки идут от 8-й горизонтали к 1-й (как отдаёт chess.js board()).
const PST = {
  p: [
    0, 0, 0, 0, 0, 0, 0, 0,
    50, 50, 50, 50, 50, 50, 50, 50,
    10, 10, 20, 30, 30, 20, 10, 10,
    5, 5, 10, 25, 25, 10, 5, 5,
    0, 0, 0, 20, 20, 0, 0, 0,
    5, -5, -10, 0, 0, -10, -5, 5,
    5, 10, 10, -20, -20, 10, 10, 5,
    0, 0, 0, 0, 0, 0, 0, 0,
  ],
  n: [
    -50, -40, -30, -30, -30, -30, -40, -50,
    -40, -20, 0, 0, 0, 0, -20, -40,
    -30, 0, 10, 15, 15, 10, 0, -30,
    -30, 5, 15, 20, 20, 15, 5, -30,
    -30, 0, 15, 20, 20, 15, 0, -30,
    -30, 5, 10, 15, 15, 10, 5, -30,
    -40, -20, 0, 5, 5, 0, -20, -40,
    -50, -40, -30, -30, -30, -30, -40, -50,
  ],
  b: [
    -20, -10, -10, -10, -10, -10, -10, -20,
    -10, 0, 0, 0, 0, 0, 0, -10,
    -10, 0, 5, 10, 10, 5, 0, -10,
    -10, 5, 5, 10, 10, 5, 5, -10,
    -10, 0, 10, 10, 10, 10, 0, -10,
    -10, 10, 10, 10, 10, 10, 10, -10,
    -10, 5, 0, 0, 0, 0, 5, -10,
    -20, -10, -10, -10, -10, -10, -10, -20,
  ],
  r: [
    0, 0, 0, 0, 0, 0, 0, 0,
    5, 10, 10, 10, 10, 10, 10, 5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    0, 0, 0, 5, 5, 0, 0, 0,
  ],
  q: [
    -20, -10, -10, -5, -5, -10, -10, -20,
    -10, 0, 0, 0, 0, 0, 0, -10,
    -10, 0, 5, 5, 5, 5, 0, -10,
    -5, 0, 5, 5, 5, 5, 0, -5,
    0, 0, 5, 5, 5, 5, 0, -5,
    -10, 5, 5, 5, 5, 5, 0, -10,
    -10, 0, 5, 0, 0, 0, 0, -10,
    -20, -10, -10, -5, -5, -10, -10, -20,
  ],
  k: [
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -20, -30, -30, -40, -40, -30, -30, -20,
    -10, -20, -20, -20, -20, -20, -20, -10,
    20, 20, 0, 0, 0, 0, 20, 20,
    20, 30, 10, 0, 0, 10, 30, 20,
  ],
  kend: [
    -50, -40, -30, -20, -20, -30, -40, -50,
    -30, -20, -10, 0, 0, -10, -20, -30,
    -30, -10, 20, 30, 30, 20, -10, -30,
    -30, -10, 30, 40, 40, 30, -10, -30,
    -30, -10, 30, 40, 40, 30, -10, -30,
    -30, -10, 20, 30, 30, 20, -10, -30,
    -30, -30, 0, 0, 0, 0, -30, -30,
    -50, -30, -30, -30, -30, -30, -30, -50,
  ],
};

// Оценка в пользу белых.
export function evaluateWhite(game) {
  const board = game.board();
  let nonPawn = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (p && p.type !== 'p' && p.type !== 'k') nonPawn += PIECE_VALUE[p.type];
    }
  }
  const endgame = nonPawn <= 1400;
  let score = 0;
  let wB = 0, bB = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p) continue;
      const isW = p.color === 'w';
      const idx = isW ? r * 8 + c : (7 - r) * 8 + c;
      const table = p.type === 'k' ? (endgame ? PST.kend : PST.k) : PST[p.type];
      const v = PIECE_VALUE[p.type] + table[idx];
      if (isW) {
        score += v;
        if (p.type === 'b') wB++;
      } else {
        score -= v;
        if (p.type === 'b') bB++;
      }
    }
  }
  if (wB >= 2) score += 30;
  if (bB >= 2) score -= 30;
  return score;
}

function sideEval(game) {
  const e = evaluateWhite(game);
  return game.turn() === 'w' ? e : -e;
}

function moveOrderScore(m) {
  let s = 0;
  if (m.captured) s += 10 * PIECE_VALUE[m.captured] - PIECE_VALUE[m.piece] + 1000;
  if (m.promotion) s += 800 + PIECE_VALUE[m.promotion];
  return s;
}

function orderMoves(moves) {
  moves.sort((a, b) => moveOrderScore(b) - moveOrderScore(a));
  return moves;
}

function quiescence(game, alpha, beta, ply, ctx, qdepth) {
  ctx.nodes++;
  if (ctx.aborted) return 0;
  if (game.in_checkmate()) return -MATE + ply;
  if (game.in_stalemate() || game.in_draw()) return 0;
  const inCheck = game.in_check();
  let stand = -Infinity;
  if (!inCheck) {
    stand = sideEval(game);
    if (stand >= beta) return stand;
    if (stand > alpha) alpha = stand;
  }
  if (qdepth >= 4) return inCheck ? alpha : stand;
  let moves = game.moves({ verbose: true });
  if (!inCheck) moves = moves.filter((m) => m.captured || m.promotion);
  if (!moves.length) return stand === -Infinity ? 0 : stand;
  orderMoves(moves);
  let best = inCheck ? -Infinity : stand;
  for (const m of moves) {
    game.move(m);
    const sc = -quiescence(game, -beta, -alpha, ply + 1, ctx, qdepth + 1);
    game.undo();
    if (ctx.aborted) return 0;
    if (sc > best) best = sc;
    if (sc > alpha) alpha = sc;
    if (alpha >= beta) break;
  }
  return best;
}

function search(game, depth, alpha, beta, ply, ctx) {
  ctx.nodes++;
  if ((ctx.nodes & 511) === 0 && now() > ctx.deadline) ctx.aborted = true;
  if (ctx.aborted) return 0;
  if (game.in_checkmate()) return -MATE + ply;
  if (game.in_stalemate() || game.in_draw()) return 0;
  if (depth <= 0) return quiescence(game, alpha, beta, ply, ctx, 0);
  const moves = orderMoves(game.moves({ verbose: true }));
  if (!moves.length) return 0;
  let best = -Infinity;
  for (const m of moves) {
    game.move(m);
    const sc = -search(game, depth - 1, -beta, -alpha, ply + 1, ctx);
    game.undo();
    if (ctx.aborted) return 0;
    if (sc > best) best = sc;
    if (sc > alpha) alpha = sc;
    if (alpha >= beta) break;
  }
  return best;
}

const LEVELS = {
  1: { maxDepth: 2, timeMs: 300, random: 0.35, margin: 45 },
  2: { maxDepth: 3, timeMs: 700, random: 0.04, margin: 20 },
  3: { maxDepth: 5, timeMs: 1600, random: 0, margin: 0 },
};

// Возвращает лучший ход (verbose-объект из chess.js) или null.
export function chooseChessMove(game, level = 2) {
  if (!game || game.game_over()) return null;
  const moves = game.moves({ verbose: true });
  if (!moves.length) return null;
  const cfg = LEVELS[Number(level)] || LEVELS[2];
  const ctx = { deadline: now() + cfg.timeMs, nodes: 0, aborted: false };
  orderMoves(moves);
  let ordered = moves.slice();
  let bestMove = ordered[0];
  let lastScored = null;

  for (let depth = 1; depth <= cfg.maxDepth; depth++) {
    let alpha = -Infinity;
    let best = null;
    let bestScore = -Infinity;
    const scored = [];
    for (const m of ordered) {
      game.move(m);
      const sc = -search(game, depth - 1, -Infinity, -alpha, 1, ctx);
      game.undo();
      if (ctx.aborted) break;
      scored.push({ sc, m });
      if (sc > bestScore) {
        bestScore = sc;
        best = m;
      }
      if (sc > alpha) alpha = sc;
    }
    if (ctx.aborted) break;
    if (best) {
      bestMove = best;
      lastScored = scored;
      ordered = scored.slice().sort((a, b) => b.sc - a.sc).map((x) => x.m);
      if (bestScore > MATE - 200) break;
    }
    if (now() > ctx.deadline) break;
  }

  if (lastScored && cfg.random > 0) {
    const bestSc = lastScored.reduce((mx, x) => Math.max(mx, x.sc), -Infinity);
    const good = lastScored.filter((x) => x.sc >= bestSc - cfg.margin);
    if (good.length > 1 && Math.random() < cfg.random) {
      return good[Math.floor(Math.random() * good.length)].m;
    }
  }
  return bestMove;
}

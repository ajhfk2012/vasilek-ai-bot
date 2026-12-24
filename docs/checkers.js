// Шашки (русские) — движок для мини-приложения «Василёк»
// Board: массив из 64: 0 пусто, 1 белая шашка, 2 белая дамка, -1 чёрная шашка, -2 чёрная дамка

export const WHITE = 1;
export const BLACK = -1;
const DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];

function inside(r, c) { return r >= 0 && r < 8 && c >= 0 && c < 8; }
function isKing(p) { return Math.abs(p) === 2; }
export function sideOf(p) { return p > 0 ? 1 : p < 0 ? -1 : 0; }
export function isKingPiece(p) { return Math.abs(p) === 2; }

export function initialBoard() {
  const b = new Array(64).fill(0);
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if ((r + c) % 2 !== 1) continue;
      if (r < 3) b[r * 8 + c] = BLACK;
      else if (r > 4) b[r * 8 + c] = WHITE;
    }
  }
  return b;
}

function collectCaptures(board, pos, piece, side, origFrom, steps, captures, out) {
  let any = false;
  const r = pos >> 3, c = pos & 7;
  if (isKing(piece)) {
    for (const [dr, dc] of DIRS) {
      let rr = r + dr, cc = c + dc;
      while (inside(rr, cc) && board[rr * 8 + cc] === 0) { rr += dr; cc += dc; }
      if (!inside(rr, cc)) continue;
      const ej = rr * 8 + cc;
      if (sideOf(board[ej]) === side) continue; // своя шашка
      let lr = rr + dr, lc = cc + dc;
      while (inside(lr, lc) && board[lr * 8 + lc] === 0) {
        any = true;
        const land = lr * 8 + lc;
        const nb = board.slice();
        nb[ej] = 0;
        nb[pos] = 0;
        nb[land] = piece;
        collectCaptures(nb, land, piece, side, origFrom, steps.concat([land]), captures.concat([ej]), out);
        lr += dr; lc += dc;
      }
    }
  } else {
    for (const [dr, dc] of DIRS) {
      const mr = r + dr, mc = c + dc, lr = r + 2 * dr, lc = c + 2 * dc;
      if (!inside(lr, lc)) continue;
      const ej = mr * 8 + mc, land = lr * 8 + lc;
      if (board[ej] === 0 || sideOf(board[ej]) === side) continue;
      if (board[land] !== 0) continue;
      any = true;
      const nb = board.slice();
      nb[ej] = 0;
      nb[pos] = 0;
      const promoRow = side === WHITE ? 0 : 7;
      const np = lr === promoRow ? side * 2 : piece;
      nb[land] = np;
      collectCaptures(nb, land, np, side, origFrom, steps.concat([land]), captures.concat([ej]), out);
    }
  }
  if (!any && steps.length > 0) {
    out.push({ from: origFrom, to: pos, steps, captures });
  }
}

export function legalMoves(board, side) {
  const captures = [];
  for (let i = 0; i < 64; i++) {
    const p = board[i];
    if (sideOf(p) !== side) continue;
    collectCaptures(board.slice(), i, p, side, i, [], [], captures);
  }
  if (captures.length) return captures;

  const moves = [];
  for (let i = 0; i < 64; i++) {
    const p = board[i];
    if (sideOf(p) !== side) continue;
    const r = i >> 3, c = i & 7;
    if (isKing(p)) {
      for (const [dr, dc] of DIRS) {
        let rr = r + dr, cc = c + dc;
        while (inside(rr, cc) && board[rr * 8 + cc] === 0) {
          moves.push({ from: i, to: rr * 8 + cc, steps: [rr * 8 + cc], captures: [] });
          rr += dr; cc += dc;
        }
      }
    } else {
      const dr = side === WHITE ? -1 : 1;
      for (const dc of [-1, 1]) {
        const rr = r + dr, cc = c + dc;
        if (!inside(rr, cc)) continue;
        const j = rr * 8 + cc;
        if (board[j] === 0) moves.push({ from: i, to: j, steps: [j], captures: [] });
      }
    }
  }
  return moves;
}

export function applyMove(board, move, side) {
  const nb = board.slice();
  const piece = nb[move.from];
  nb[move.from] = 0;
  for (const c of move.captures) nb[c] = 0;
  let finalPiece = piece;
  if (Math.abs(piece) === 1) {
    const promoRow = side === WHITE ? 0 : 7;
    if (move.steps.some((sq) => (sq >> 3) === promoRow)) finalPiece = side * 2;
  }
  nb[move.to] = finalPiece;
  return nb;
}

export function evaluate(board, side) {
  let score = 0;
  let whiteMaterial = 0, blackMaterial = 0;
  for (let i = 0; i < 64; i++) {
    const p = board[i];
    if (!p) continue;
    const s = sideOf(p);
    const r = i >> 3, c = i & 7;
    let v;
    if (isKing(p)) {
      v = 380;
      if (c >= 2 && c <= 5 && r >= 2 && r <= 5) v += 16;
      if (c === 3 || c === 4) v += 6;
      if (r === 0 || r === 7) v -= 8;
    } else {
      const advance = s === WHITE ? 7 - r : r;
      v = 100 + advance * 8;
      if (c >= 2 && c <= 5) v += 6;
      if (c === 0 || c === 7) v -= 6;
      if ((s === WHITE && r === 7) || (s === BLACK && r === 0)) v += 8;
    }
    if (s === WHITE) whiteMaterial += v; else blackMaterial += v;
    score += s * v;
  }
  // небольшой бонус за общий перевес в материале
  score += (whiteMaterial - blackMaterial) * 0.04 * side;
  return score * side;
}

function moveScore(mv) {
  return (mv.captures ? mv.captures.length : 0) * 100 + (mv.steps ? mv.steps.length : 0) * 3;
}

function orderMoves(moves) {
  moves.sort((a, b) => moveScore(b) - moveScore(a));
  return moves;
}

const MATE = 100000;
let _deadline = 0;
let _aborted = false;
let _nodes = 0;
const _now = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());

function search(board, side, depth, alpha, beta, ply) {
  _nodes++;
  if ((_nodes & 127) === 0 && _now() > _deadline) _aborted = true;
  if (_aborted) return 0;
  const moves = legalMoves(board, side);
  if (!moves.length) return -MATE + ply;
  if (depth <= 0) return evaluate(board, side);
  orderMoves(moves);
  let best = -Infinity;
  for (const mv of moves) {
    const nb = applyMove(board, mv, side);
    const sc = -search(nb, -side, depth - 1, -beta, -alpha, ply + 1);
    if (_aborted) return 0;
    if (sc > best) best = sc;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  return best;
}

// depth — уровень сложности из select (2 — легко, 4 — средне, 6 — сложно).
export function aiMove(board, side, depth = 4) {
  const firstMoves = legalMoves(board, side);
  if (!firstMoves.length) return null;
  const lvl = Number(depth) || 4;
  let cfg;
  if (lvl <= 2) cfg = { maxDepth: 4, timeMs: 220, random: 0.3, margin: 35 };
  else if (lvl <= 4) cfg = { maxDepth: 7, timeMs: 650, random: 0.03, margin: 15 };
  else cfg = { maxDepth: 10, timeMs: 1500, random: 0, margin: 0 };

  _deadline = _now() + cfg.timeMs;
  _aborted = false;
  _nodes = 0;
  let ordered = orderMoves(firstMoves.slice());
  let bestMove = ordered[0];
  let lastScored = null;

  for (let d = 1; d <= cfg.maxDepth; d++) {
    let alpha = -Infinity;
    let best = null;
    let bestScore = -Infinity;
    const scored = [];
    for (const mv of ordered) {
      const nb = applyMove(board, mv, side);
      const sc = -search(nb, -side, d - 1, -Infinity, -alpha, 1);
      if (_aborted) break;
      scored.push({ mv, sc });
      if (sc > bestScore) {
        bestScore = sc;
        best = mv;
      }
      if (sc > alpha) alpha = sc;
    }
    if (_aborted) break;
    if (best) {
      bestMove = best;
      lastScored = scored;
      ordered = scored.slice().sort((a, b) => b.sc - a.sc).map((x) => x.mv);
      if (bestScore > MATE - 100) break;
    }
    if (_now() > _deadline) break;
  }

  if (lastScored && cfg.random > 0) {
    const bestSc = lastScored.reduce((mx, x) => Math.max(mx, x.sc), -Infinity);
    const good = lastScored.filter((x) => x.sc >= bestSc - cfg.margin);
    if (good.length > 1 && Math.random() < cfg.random) {
      return good[Math.floor(Math.random() * good.length)].mv;
    }
  }
  return bestMove;
}

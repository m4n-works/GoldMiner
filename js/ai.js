'use strict';

/* ============================================================
   AI - 敵の経路探索（グリッド BFS）
   ------------------------------------------------------------
   遷移規則はエンティティの移動規則と一致させること。
   ズレると「AIは行けると思っているのに動けない」硬直が起きる。
   ============================================================ */

const _bfsPrev  = new Int32Array(COLS * ROWS);
const _bfsQueue = new Int32Array(COLS * ROWS);
const _succ     = [];

/** (c,r) から 1 マスで到達できるセルを _succ に詰める */
function neighbors(world, c, r) {
  _succ.length = 0;

  // 支えが無ければ落下するのみ（横入力は効かない）
  if (!world.isSupported(c, r)) {
    if (!world.isBlocked(c, r + 1)) _succ.push([c, r + 1]);
    return _succ;
  }

  if (!world.isBlocked(c - 1, r)) _succ.push([c - 1, r]);
  if (!world.isBlocked(c + 1, r)) _succ.push([c + 1, r]);

  // 上へはハシゴでのみ
  if (r > 0 && world.isLadder(c, r) && !world.isBlocked(c, r - 1)) _succ.push([c, r - 1]);

  // 下へは降りる or 飛び降りる
  if (!world.isBlocked(c, r + 1)) _succ.push([c, r + 1]);

  return _succ;
}

/**
 * (sc,sr) から (tc,tr) への最短経路の「最初の一歩」を返す。
 * @returns {{dc:number, dr:number}|null}
 */
function firstStepToward(world, sc, sr, tc, tr) {
  if (sc === tc && sr === tr) return null;
  if (sc < 0 || sc >= COLS || sr < 0 || sr >= ROWS) return null;

  const start = sr * COLS + sc;
  const goal  = tr * COLS + tc;

  _bfsPrev.fill(-1);
  _bfsPrev[start] = start;

  let head = 0, tail = 0;
  _bfsQueue[tail++] = start;
  let found = false;

  while (head < tail) {
    const cur = _bfsQueue[head++];
    if (cur === goal) { found = true; break; }

    const cc = cur % COLS, cr = (cur / COLS) | 0;
    const ns = neighbors(world, cc, cr);

    for (let i = 0; i < ns.length; i++) {
      const nc = ns[i][0], nr = ns[i][1];
      if (nc < 0 || nc >= COLS || nr < 0 || nr >= ROWS) continue;
      const idx = nr * COLS + nc;
      if (_bfsPrev[idx] !== -1) continue;
      _bfsPrev[idx] = cur;
      _bfsQueue[tail++] = idx;
    }
  }

  if (!found) return null;

  // ゴールから遡って、start の次のマスを求める
  let node = goal;
  while (_bfsPrev[node] !== start) {
    node = _bfsPrev[node];
    if (node === start) return null;  // 念のため
  }

  const nc = node % COLS, nr = (node / COLS) | 0;
  return { dc: nc - sc, dr: nr - sr };
}

/** 経路が無い時の保険：とにかくプレイヤーの方へ横移動を試みる */
function greedyStep(world, sc, sr, tc, tr) {
  const dc = Math.sign(tc - sc);
  if (dc !== 0 && !world.isBlocked(sc + dc, sr)) return { dc, dr: 0 };

  const dr = Math.sign(tr - sr);
  if (dr < 0 && world.isLadder(sc, sr) && !world.isBlocked(sc, sr - 1)) return { dc: 0, dr: -1 };
  if (dr > 0 && !world.isBlocked(sc, sr + 1)) return { dc: 0, dr: 1 };

  return null;
}

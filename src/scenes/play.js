// 对局场景：棋盘交互、AI 回合、计时、记谱、悔棋/提示/认输、结算与解锁。
// 契约 docs/CONTRACT.md §7/§8；棋盘渲染委托 src/render/frame.js。
import {
  VIEW, BOARD, LAYOUT, squarePoint, pointSquare, actionRect, actionLabel, ACTION_IDS,
} from '../config.js';
import {
  INITIAL_FEN, createPosition, parseFen, toFen, clonePosition,
  generateMoves, isLegalMove, applyMove, getGameStatus, detectDraw,
  positionKey, moveToChinese, pieceLabel, sideOf, opposite, isInCheck, findKing,
} from '../rules/index.js';
import { getLevel, LEVELS } from '../ai/index.js';
import { createFrameRenderer } from '../render/frame.js';

const CLOCK_RED_START = 0;

function fmtClock(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  const mm = String(Math.floor(total / 60)).padStart(2, '0');
  const ss = String(total % 60).padStart(2, '0');
  return mm + ':' + ss;
}

function hit(rect, x, y) {
  return x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h;
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

export function createPlayScene(game) {
  const app = game.app;
  const frame = createFrameRenderer(game);

  let levelId = 1;
  let level = getLevel(1);
  let pos = createPosition();
  let selected = -1;
  let targets = [];
  let lastMove = null;
  let anim = null;
  let animEnabled = true;
  let mode = 'idle'; // idle | thinking | confirm | over
  let confirm = null; // { type:'resign'|'exit' }
  let result = null; // { kind, reason, unlockedLevel, ply, seconds }
  let outcome = { status: 'playing', winner: null };
  let snapshots = [];
  let moveLog = [];
  let capturedByRed = [];
  let capturedByBlack = [];
  let historyKeys = [];
  let historyChecks = [];
  let clock = { red: CLOCK_RED_START, black: CLOCK_RED_START };
  let aiToken = 0;
  let aiThinkStart = 0;
  let hint = null; // { from, to, ttl, uses }
  let hintUses = 3;
  let toast = '';
  let toastTtl = 0;
  let overlayT = 0;
  let dotsT = 0;
  let aiStats = null;
  let exited = false;
  let aiAuto = true;
  let resumeAiOnClose = false;
  // v1.1：棋士人格 / 复盘记忆 / 结算仪式 / 难度票
  let profile = null;
  let memory = null;
  let introT = 0;
  let undoCount = 0;
  let resultExt = null;
  let feedback = null;
  let ceremonyT = 0;
  let ceremonySfx = {};

  function levelStars(n) {
    let s = '';
    for (let i = 1; i <= 10; i += 1) s += i <= n ? '●' : '○';
    return s;
  }

  /** 读取本阶棋士档案（app.aiProfile 由 app.js 结合 persona/growth 生成；缺失时优雅降级）。 */
  function loadProfile() {
    let p = null;
    try {
      if (typeof app.aiProfile === 'function') p = app.aiProfile(levelId);
    } catch (err) {
      p = null;
    }
    if (!p) {
      p = {
        levelId,
        levelName: level ? level.name : '棋士',
        master: (level && level.master) || (level ? level.name : '棋士'),
        style: (level && level.style) || 'solid',
        styleLabel: (level && level.styleLabel) || '',
        motto: (level && level.motto) || '',
        disclosure: (level && level.disclosure) || '',
        rating: (level && level.rating) || 1200,
        band: (level && level.band) || [1200, 1300],
        mood: { key: 'normal', label: '', qi: 50, quote: '' },
        growth: { reviews: 0, hasLine: false, motif: null, label: '', learned: false },
        params: {
          timeMs: level ? level.timeMs : 900,
          depth: level ? level.depth : 4,
          blunder: level ? level.blunder : 0.1,
          noise: level ? level.noise : 20,
        },
        avoidBook: false,
        badMoves: [],
        motifKey: null,
      };
    }
    return p;
  }

  function say(msg, ttl = 1.8) { toast = msg; toastTtl = ttl; }

  function resetGame(nextLevelId) {
    if (nextLevelId != null) levelId = nextLevelId;
    level = getLevel(levelId) || getLevel(1);
    aiToken += 1;
    app.ai.cancel();
    pos = createPosition();
    selected = -1;
    targets = [];
    lastMove = null;
    anim = null;
    mode = 'idle';
    confirm = null;
    result = null;
    outcome = { status: 'playing', winner: null };
    snapshots = [];
    moveLog = [];
    capturedByRed = [];
    capturedByBlack = [];
    historyKeys = [positionKey(pos)];
    historyChecks = [false];
    clock = { red: CLOCK_RED_START, black: CLOCK_RED_START };
    hint = null;
    hintUses = 3;
    toast = '';
    toastTtl = 0;
    overlayT = 0;
    aiStats = null;
    profile = loadProfile();
    memory = app.progress.aiMemory ? app.progress.aiMemory(levelId) : null;
    introT = 3.4;
    undoCount = 0;
    resultExt = null;
    feedback = null;
    ceremonyT = 0;
    ceremonySfx = {};
    frame.reset();
  }

  function finishGame(kind, reason) {
    if (mode === 'over') return;
    mode = 'over';
    overlayT = 0;
    ceremonyT = 0;
    ceremonySfx = {};
    app.ai.cancel();
    aiToken += 1;
    const plies = moveLog.length;
    const seconds = clock.red + clock.black;
    const hintUsed = Math.max(0, 3 - hintUses);
    result = {
      kind,
      reason,
      ply: plies,
      seconds,
      unlockedLevel: null,
      isRecord: false,
    };

    // 棋士复盘：玩家赢下会「学一手」的棋阶时，把本局赢法写进棋士记忆（纯本地、同步、有上限）。
    let review = null;
    if (kind === 'win' && level && level.learn && app.settings.aiLearn && typeof app.reviewLoss === 'function') {
      try {
        const rev = app.reviewLoss({ levelId, level, moves: moveLog, finalPos: pos, playerWon: true, memory });
        if (rev && rev.memory) {
          memory = rev.memory;
          app.progress.setAiMemory(levelId, memory);
          review = rev.summary || null;
        }
      } catch (err) {
        console.warn('[play] AI review failed', err);
      }
    }

    const rec = app.progress.recordMatch({
      levelId,
      kind,
      reason,
      plies,
      seconds,
      undo: undoCount,
      hint: hintUsed,
      day: typeof app.today === 'function' ? app.today() : undefined,
    });
    result.unlockedLevel = rec.unlockedLevel || null;
    resultExt = {
      achievements: rec.achievements || [],
      cosmetics: rec.cosmetics || [],
      titleUp: rec.titleUp || null,
      title: rec.title || app.progress.title,
      ratingDelta: rec.ratingDelta || 0,
      player: rec.player || app.progress.player,
      dailyFirstWin: !!rec.dailyFirstWin,
      review,
      insight: review && review.insight ? review.insight : null,
      stats: app.progress.stats,
    };

    // 仪式音效（按时间点触发，避免堆在一起）
    if (kind === 'win') app.audio.play('win');
    else app.audio.play('lose');
  }

  function pushSnapshot() {
    snapshots.push({
      pos: clonePosition(pos),
      selected,
      lastMove: lastMove ? { from: lastMove.from, to: lastMove.to } : null,
      capturedByRed: capturedByRed.slice(),
      capturedByBlack: capturedByBlack.slice(),
      keyLen: historyKeys.length,
      logLen: moveLog.length,
    });
  }

  /** 执行一步棋：更新局面/历史/动画/音效/胜负判定，返回是否终局。 */
  function commitMove(from, to, moverSide) {
    if (!isLegalMove(pos, { from, to })) return false;
    pushSnapshot();
    const movingPiece = pos.board[from];
    const captured = pos.board[to];
    const prev = pos;
    const notation = moveToChinese(prev, { from, to });
    pos = applyMove(prev, { from, to });
    lastMove = { from, to };
    selected = -1;
    targets = [];
    historyKeys.push(positionKey(pos));
    const givesCheck = isInCheck(pos, opposite(pos.turn));
    historyChecks.push(givesCheck);
    moveLog.push({ side: moverSide, notation, check: givesCheck, from, to, captured });

    if (captured) {
      if (moverSide === 'red') capturedByRed.push(captured);
      else capturedByBlack.push(captured);
    }
    if (animEnabled) {
      anim = { from, to, piece: movingPiece, captured, elapsed: 0, duration: captured ? 0.24 : 0.19 };
    } else {
      anim = null;
    }
    frame.notify(captured ? 'capture' : 'move', { from, to, sq: to, piece: captured || movingPiece });
    app.audio.play(captured ? 'capture' : 'move');
    if (givesCheck) {
      frame.notify('check', { side: opposite(pos.turn) });
      app.audio.play('check');
      say('将军！', 1.4);
    }

    const status = getGameStatus(pos);
    const draw = detectDraw(pos, historyKeys, historyChecks);
    outcome = { status: status.status, winner: status.winner, draw };
    if (status.status === 'checkmate') {
      finishGame(status.winner === 'red' ? 'win' : 'lose', 'checkmate');
      return true;
    }
    if (status.status === 'stalemate') {
      // 中国象棋：困毙判负
      finishGame(status.winner === 'red' ? 'win' : 'lose', 'stalemate');
      return true;
    }
    if (draw) {
      if (draw.winner) finishGame(draw.winner === 'red' ? 'win' : 'lose', draw.reason);
      else finishGame('draw', draw.reason);
      return true;
    }
    if (pos.turn === 'black') {
      if (aiAuto) requestAiMove();
      else mode = 'idle';
    } else {
      mode = 'idle';
    }
    return false;
  }

  function requestAiMove() {
    if (mode === 'over' || exited) return;
    mode = 'thinking';
    aiThinkStart = game.time;
    dotsT = 0;
    const token = ++aiToken;
    const startedAt = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    const persona = profile ? {
      timeMs: profile.params.timeMs,
      depth: profile.params.depth,
      blunder: profile.params.blunder,
      noise: profile.params.noise,
      seed: (levelId * 7919 + historyKeys.length * 104729 + ((profile.mood && profile.mood.qi) || 50)) >>> 0,
      avoidBook: !!profile.avoidBook,
      badMoves: profile.badMoves || [],
      motifKey: profile.motifKey || null,
    } : null;
    app.ai.think(pos, levelId, { keys: historyKeys.slice(), level, persona })
      .then((res) => {
        if (token !== aiToken || mode === 'over' || exited) return;
        const elapsedMs = ((typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()) - startedAt;
        const wait = Math.max(0, 420 - elapsedMs);
        const apply = () => {
          if (token !== aiToken || mode === 'over' || exited) return;
          let move = res && res.move;
          const legal = generateMoves(pos);
          if (!move || !legal.some((m) => m.from === move.from && m.to === move.to)) {
            if (res && res.move) console.warn('[play] AI returned illegal move, fallback', res.move);
            move = legal.length ? { from: legal[0].from, to: legal[0].to } : null;
          }
          if (!move) { mode = 'idle'; return; }
          aiStats = res && res.stats ? res.stats : null;
          const terminal = commitMove(move.from, move.to, 'black');
          if (!terminal) mode = 'idle';
        };
        if (wait > 0) setTimeout(apply, wait);
        else apply();
      })
      .catch((err) => {
        console.error('[play] AI failed', err);
        if (token !== aiToken || mode === 'over') return;
        const legal = generateMoves(pos);
        if (legal.length) { commitMove(legal[0].from, legal[0].to, 'black'); }
        mode = 'idle';
        say('电脑思考超时，已自动落子', 2);
      });
  }

  function undo() {
    if (mode === 'over') return;
    if (mode === 'thinking') {
      aiToken += 1;
      app.ai.cancel();
    }
    if (!snapshots.length) { say('还没走棋，无法悔棋'); return; }
    // 一直回退到红方行棋的局面
    let snap = snapshots.pop();
    pos = snap.pos;
    selected = -1;
    targets = [];
    anim = null;
    mode = 'idle';
    confirm = null;
    while (pos.turn !== 'red' && snapshots.length) snap = snapshots.pop();
    // 应用最近一次回退的快照
    pos = snap.pos;
    lastMove = snap.lastMove;
    capturedByRed = snap.capturedByRed.slice();
    capturedByBlack = snap.capturedByBlack.slice();
    historyKeys.length = snap.keyLen;
    historyChecks.length = snap.keyLen;
    moveLog.length = snap.logLen;
    outcome = { status: 'playing', winner: null };
    hint = null;
    undoCount += 1;
    app.audio.play('click');
    say('已悔棋', 1.2);
    if (pos.turn === 'black' && aiAuto) requestAiMove();
  }

  function requestHint() {
    if (mode !== 'idle' || pos.turn !== 'red') return;
    if (hintUses <= 0) { say('本局提示次数已用完'); return; }
    hintUses -= 1;
    say('正在寻找妙手…', 1.2);
    app.audio.play('click');
    const token = ++aiToken;
    const snapshotFen = toFen(pos);
    app.ai.hint(pos, 6, { keys: historyKeys.slice(), level: getLevel(6) }).then((res) => {
      if (token !== aiToken || mode === 'over') return;
      if (res && res.move) {
        let notation = '';
        try { notation = moveToChinese(pos, res.move); } catch (err) { notation = ''; }
        hint = { from: res.move.from, to: res.move.to, ttl: 3.2, uses: hintUses, notation };
        app.audio.play('select');
      } else {
        say('没有找到提示', 1.4);
      }
    }).catch(() => say('提示失败', 1.4));
  }

  function openConfirm(type) {
    if (mode === 'over') return;
    if (mode === 'thinking') {
      aiToken += 1;
      app.ai.cancel();
      resumeAiOnClose = true;
    } else {
      resumeAiOnClose = false;
    }
    confirm = { type };
    mode = 'confirm';
  }

  function closeConfirm() {
    confirm = null;
    mode = 'idle';
    if (resumeAiOnClose && pos.turn === 'black' && !result && aiAuto) {
      resumeAiOnClose = false;
      requestAiMove();
    }
  }

  const FEEDBACK_LABELS = { tooHard: '太难了', justRight: '刚好', tooEasy: '太简单' };

  function feedbackChips() {
    const kinds = ['tooHard', 'justRight', 'tooEasy'];
    const list = [];
    for (let i = 0; i < kinds.length; i += 1) {
      list.push({
        id: kinds[i],
        label: FEEDBACK_LABELS[kinds[i]],
        rect: { x: 38 + i * 94, y: 444, w: 88, h: 24 },
      });
    }
    return list;
  }

  function chooseFeedback(kind) {
    if (feedback === kind || !FEEDBACK_LABELS[kind]) return;
    feedback = kind;
    try { app.progress.recordFeedback(kind); } catch (err) {}
    app.audio.play('chime');
  }

  function tickCeremonySfx() {
    const ext = resultExt || {};
    const ach = ext.achievements || [];
    const cos = ext.cosmetics || [];
    if (!ceremonySfx.stamp && ceremonyT >= 0.3) { ceremonySfx.stamp = true; app.audio.play('stamp'); }
    if (!ceremonySfx.gong && result && result.kind === 'win' && levelId === 10 && ceremonyT >= 0.18) {
      ceremonySfx.gong = true;
      app.audio.play('gong');
    }
    if (!ceremonySfx.chime && ceremonyT >= 0.62 && (ach.length || ext.titleUp || ext.dailyFirstWin)) {
      ceremonySfx.chime = true;
      app.audio.play('chime');
    }
    if (!ceremonySfx.paper && ceremonyT >= 0.86 && cos.length) {
      ceremonySfx.paper = true;
      app.audio.play('paper');
    }
    if (!ceremonySfx.learn && ceremonyT >= 1.0 && ext.review) {
      ceremonySfx.learn = true;
      app.audio.play('learn');
    }
  }

  function afterOverlayTap(x, y) {
    if (!result) return;
    for (const chip of feedbackChips()) {
      if (hit(chip.rect, x, y)) {
        chooseFeedback(chip.id);
        return;
      }
    }
    const btns = resultButtons();
    for (const b of btns) {
      if (!hit(b.rect, x, y)) continue;
      app.audio.play('click');
      if (b.id === 'rematch') { app.startMatch(levelId); return; }
      if (b.id === 'levels') { app.exitToLevels(); return; }
      if (b.id === 'collection') { app.openCollection('honor'); return; }
      if (b.id === 'next') { app.startMatch(levelId + 1); return; }
    }
  }

  function resultButtons() {
    const list = [];
    const reachable = result && result.unlockedLevel && result.unlockedLevel <= LEVELS.length;
    if (reachable) {
      list.push({ id: 'next', label: '挑战第 ' + result.unlockedLevel + ' 阶 ›', rect: { x: 60, y: 504, w: 240, h: 40 }, primary: true });
      list.push({ id: 'rematch', label: '再来一局', rect: { x: 60, y: 552, w: 116, h: 34 } });
      list.push({ id: 'levels', label: '返回选关', rect: { x: 184, y: 552, w: 116, h: 34 } });
    } else {
      list.push({ id: 'rematch', label: '再战一局', rect: { x: 60, y: 504, w: 240, h: 40 }, primary: true });
      list.push({ id: 'levels', label: '返回选关', rect: { x: 60, y: 552, w: 116, h: 34 } });
      list.push({ id: 'collection', label: '棋缘 · 荣誉', rect: { x: 184, y: 552, w: 116, h: 34 } });
    }
    return list;
  }

  function afterConfirmTap(x, y) {
    const yes = { x: 62, y: 400, w: 104, h: 40 };
    const no = { x: 194, y: 400, w: 104, h: 40 };
    if (hit(no, x, y)) { app.audio.play('click'); closeConfirm(); return; }
    if (!hit(yes, x, y)) return;
    app.audio.play('click');
    if (confirm && confirm.type === 'resign') {
      confirm = null;
      mode = 'idle';
      finishGame('lose', 'resign');
    } else {
      confirm = null;
      app.exitToLevels();
    }
  }

  function tapActions(x, y) {
    const ids = ACTION_IDS;
    for (let i = 0; i < ids.length; i += 1) {
      if (!hit(actionRect(i), x, y)) continue;
      const id = ids[i];
      app.audio.play('click');
      if (id === 'undo') { undo(); return; }
      if (id === 'hint') { requestHint(); return; }
      if (id === 'resign') { openConfirm('resign'); return; }
      if (id === 'exit') { openConfirm('exit'); return; }
    }
  }

  function handleBoardTap(x, y) {
    if (mode !== 'idle' || pos.turn !== 'red' || result) return;
    const sq = pointSquare(x, y);
    if (sq == null) { selected = -1; targets = []; return; }
    if (selected >= 0 && targets.includes(sq)) {
      const terminal = commitMove(selected, sq, 'red');
      if (!terminal) mode = pos.turn === 'black' ? 'thinking' : 'idle';
      return;
    }
    const piece = pos.board[sq];
    if (piece && sideOf(piece) === 'red') {
      if (selected === sq) { selected = -1; targets = []; return; }
      selected = sq;
      const legal = generateMoves(pos);
      targets = legal.filter((m) => m.from === sq).map((m) => m.to);
      app.audio.play('select');
      frame.notify('select', { sq });
      return;
    }
    selected = -1;
    targets = [];
  }

  function handleTap(x, y) {
    if (mode === 'over') { afterOverlayTap(x, y); return; }
    if (mode === 'confirm') { afterConfirmTap(x, y); return; }
    // 顶栏：返回 & 音效
    if (x <= 52 && y <= 46) { openConfirm('exit'); return; }
    if (x >= 306 && y <= 46) { const on = app.settings.toggleSound(); say(on ? '音效已开启' : '音效已关闭'); return; }
    tapActions(x, y);
    if (y > LAYOUT.board.y && y < LAYOUT.board.y + LAYOUT.board.h) handleBoardTap(x, y);
  }

  const api = {
    enter() {
      exited = false;
      aiAuto = true;
      levelId = app.match ? app.match.levelId : levelId || 1;
      resetGame(levelId);
    },
    exit() {
      exited = true;
      aiToken += 1;
      app.ai.cancel();
    },
    update(dt) {
      dotsT += dt;
      if (toastTtl > 0) toastTtl = Math.max(0, toastTtl - dt);
      if (introT > 0) introT = Math.max(0, introT - dt);
      if (hint) { hint.ttl -= dt; if (hint.ttl <= 0) hint = null; }
      if (mode === 'over') { overlayT += dt; ceremonyT += dt; tickCeremonySfx(); }
      if (mode === 'thinking') clock.black += dt;
      else if (mode === 'idle' && pos.turn === 'red' && !result) clock.red += dt;
      if (anim) {
        anim.elapsed += dt;
        if (anim.elapsed >= anim.duration + 0.02) anim = null;
      }
      frame.update(dt, api._model());
      if (game.input.wasPressed('Escape')) {
        if (mode === 'confirm') closeConfirm();
        else if (mode === 'idle' || mode === 'thinking') openConfirm('exit');
      }
      for (const tapPoint of game.input.taps) handleTap(tapPoint.x, tapPoint.y);
    },
    _model() {
      return {
        pos,
        selected: selected >= 0 ? selected : null,
        targets,
        lastMove,
        checkSide: outcome && outcome.status === 'playing' && isInCheck(pos, pos.turn) ? pos.turn : null,
        anim,
        capturedByRed,
        capturedByBlack,
      };
    },
    draw(r) {
      const ctx = r.ctx;
      if (!ctx) return;
      drawBackground(ctx);
      drawHud(ctx);
      frame.draw(r, api._model());
      drawHintOverlay(ctx);
      drawInfo(ctx);
      drawActions(ctx);
      drawFooter(ctx);
      if (toastTtl > 0) drawToast(ctx);
      if (mode === 'confirm' && confirm) drawConfirm(ctx);
      if (mode === 'over' && result) drawResult(ctx);
    },
  };

  function drawHintOverlay(ctx) {
    if (!hint || mode === 'over') return;
    const a = squarePoint(hint.from);
    const b = squarePoint(hint.to);
    const pulse = 0.65 + 0.35 * Math.sin(game.time * 6);
    ctx.save();
    ctx.globalAlpha = Math.min(1, hint.ttl * 1.5) * pulse;
    ctx.strokeStyle = '#f0c264';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(a.x, a.y, BOARD.pieceRadius + 4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(b.x, b.y, BOARD.cell * 0.4, 0, Math.PI * 2);
    ctx.stroke();
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    const sx = a.x + Math.cos(ang) * (BOARD.pieceRadius + 6);
    const sy = a.y + Math.sin(ang) * (BOARD.pieceRadius + 6);
    const ex = b.x - Math.cos(ang) * (BOARD.cell * 0.42);
    const ey = b.y - Math.sin(ang) * (BOARD.cell * 0.42);
    ctx.setLineDash([7, 6]);
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(ex, ey);
    ctx.lineTo(ex - Math.cos(ang - 0.5) * 10, ey - Math.sin(ang - 0.5) * 10);
    ctx.moveTo(ex, ey);
    ctx.lineTo(ex - Math.cos(ang + 0.5) * 10, ey - Math.sin(ang + 0.5) * 10);
    ctx.stroke();
    ctx.restore();
  }

  // ---------------- HUD / overlays ----------------

  function drawBackground(ctx) {
    const g = ctx.createLinearGradient(0, 0, 0, VIEW.height);
    g.addColorStop(0, '#241a12');
    g.addColorStop(0.5, '#17110c');
    g.addColorStop(1, '#0d0a08');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    // 顶部柔光
    const rg = ctx.createRadialGradient(180, 40, 10, 180, 40, 300);
    rg.addColorStop(0, 'rgba(217,164,65,0.10)');
    rg.addColorStop(1, 'rgba(217,164,65,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, VIEW.width, 260);
  }

  function drawHud(ctx) {
    // 返回
    ctx.save();
    ctx.fillStyle = 'rgba(244,230,200,0.06)';
    roundRect(ctx, 14, 12, 36, 30, 8);
    ctx.fill();
    ctx.fillStyle = '#cbb995';
    ctx.font = '17px "CJK", "Noto Serif CJK SC", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('‹', 32, 28);

    // 音效
    ctx.fillStyle = 'rgba(244,230,200,0.06)';
    roundRect(ctx, 310, 12, 36, 30, 8);
    ctx.fill();
    ctx.fillStyle = app.settings.sound ? '#d9b26a' : '#6b5b44';
    ctx.font = '14px "CJK", serif';
    ctx.fillText(app.settings.sound ? '♪' : '×', 328, 28);
    ctx.restore();

    // 标题
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f0e2c4';
    ctx.font = '700 15px "CJK", "Noto Serif CJK SC", serif';
    const master = profile ? profile.master : (level ? level.name : '棋士');
    ctx.fillText('第 ' + levelId + ' 阶 · ' + master, 180, 25);
    ctx.fillStyle = '#9a8768';
    ctx.font = '9px "CJK", serif';
    const subParts = [];
    if (level) subParts.push(level.name);
    if (profile && profile.styleLabel) subParts.push(profile.styleLabel);
    if (profile && app.settings.mood && profile.mood && profile.mood.label) subParts.push('手风' + profile.mood.label);
    if (profile && profile.growth && profile.growth.reviews > 0) subParts.push('已复盘 ' + profile.growth.reviews + ' 次');
    if (!profile) subParts.push('AI 棋力 ' + levelStars(levelId));
    ctx.fillText(subParts.join(' · '), 180, 41);

    // 玩家卡片
    drawPlayerCard(ctx, 'red', 12, 50, 164, {
      name: '你',
      title: '执红',
      clock: fmtClock(clock.red),
      active: pos.turn === 'red' && mode !== 'over',
      check: isInCheck(pos, 'red'),
    });
    drawPlayerCard(ctx, 'black', 184, 50, 164, {
      name: profile ? profile.master : '电脑',
      title: (level ? level.name : '棋士') + (profile && profile.styleLabel ? ' · ' + profile.styleLabel : ''),
      clock: fmtClock(clock.black),
      active: pos.turn === 'black' && mode !== 'over',
      check: isInCheck(pos, 'black'),
      thinking: mode === 'thinking',
    });

  }

  function drawPlayerCard(ctx, side, x, y, w, opts) {
    const isRed = side === 'red';
    ctx.save();
    const active = opts.active;
    ctx.fillStyle = active ? (isRed ? 'rgba(150,40,26,0.28)' : 'rgba(60,52,42,0.5)') : 'rgba(244,230,200,0.045)';
    roundRect(ctx, x, y, w, 30, 9);
    ctx.fill();
    ctx.strokeStyle = active ? (isRed ? 'rgba(214,86,58,0.85)' : 'rgba(214,86,58,0.6)') : 'rgba(217,164,65,0.14)';
    ctx.lineWidth = active ? 1.6 : 1;
    roundRect(ctx, x, y, w, 30, 9);
    ctx.stroke();

    // 棋子小字
    const label = isRed ? '帅' : '将';
    ctx.beginPath();
    ctx.arc(x + 16, y + 15, 10.5, 0, Math.PI * 2);
    ctx.fillStyle = isRed ? '#b3271b' : '#2a241c';
    ctx.fill();
    ctx.strokeStyle = 'rgba(244,230,200,0.35)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
    ctx.fillStyle = '#f7ebd2';
    ctx.font = '700 11px "CJK", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x + 16, y + 15.5);

    ctx.textAlign = 'left';
    ctx.fillStyle = active ? '#f5e7c8' : '#bcab8b';
    ctx.font = '600 12px "CJK", "Noto Serif CJK SC", serif';
    ctx.fillText(opts.name, x + 32, y + 12);
    ctx.fillStyle = '#8b7a5e';
    ctx.font = '9px "CJK", serif';
    ctx.fillText(opts.title, x + 32, y + 24);

    if (opts.check) {
      ctx.fillStyle = 'rgba(200,52,34,0.9)';
      roundRect(ctx, x + w - 46, y + 7, 38, 16, 5);
      ctx.fill();
      ctx.fillStyle = '#ffe9d0';
      ctx.font = '700 9px "CJK", serif';
      ctx.textAlign = 'center';
      ctx.fillText('被将军', x + w - 27, y + 15.5);
    }

    ctx.textAlign = 'right';
    ctx.fillStyle = active ? '#f0d9a8' : '#9f8d6e';
    ctx.font = '600 13px "CJK", monospace';
    const dots = mode === 'thinking' && side === 'black' ? '···'.slice(0, 1 + (Math.floor(dotsT * 3) % 3)) : '';
    ctx.fillText(opts.clock + (dots ? ' ' : ''), x + w - 10, y + 15);
    if (dots) {
      ctx.fillStyle = '#d9a441';
      ctx.font = '10px "CJK", serif';
      ctx.fillText(dots, x + w - 10, y + 26);
    }
    ctx.restore();
  }

  function drawInfo(ctx) {
    ctx.save();
    // 分隔线
    ctx.strokeStyle = 'rgba(217,164,65,0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(20, 444);
    ctx.lineTo(340, 444);
    ctx.stroke();

    // 被吃子
    drawCaptures(ctx, capturedByRed, 20, 454, 'left');
    drawCaptures(ctx, capturedByBlack, 340, 454, 'right');

    // 棋谱标题 + 回合数
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(200,180,140,0.5)';
    ctx.font = '9px "CJK", serif';
    ctx.fillText('棋 谱', 180, 476);
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(200,180,140,0.55)';
    ctx.fillText('第 ' + (Math.floor(moveLog.length / 2) + 1) + ' 回合 · 第 ' + (moveLog.length + 1) + ' 手', 340, 476);
    const recent = moveLog.slice(-6);
    const startNo = moveLog.length - recent.length + 1;
    for (let i = 0; i < recent.length; i += 1) {
      const entry = recent[i];
      const col = i % 3;
      const row = Math.floor(i / 3);
      const cx = 68 + col * 112;
      const cy = 500 + row * 19;
      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(160,140,110,0.55)';
      ctx.font = '9px "CJK", serif';
      ctx.fillText(String(startNo + i) + '.', cx - 40, cy);
      ctx.textAlign = 'left';
      ctx.fillStyle = entry.side === 'red' ? '#e8a98d' : '#c9bda6';
      ctx.font = '11px "CJK", "Noto Serif CJK SC", serif';
      ctx.fillText(entry.notation + (entry.check ? '!' : ''), cx - 34, cy);
    }
    // 提示
    if (hint) {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#e0a93c';
      ctx.font = '10px "CJK", serif';
      const hintText = hint.notation ? '提示：' + hint.notation : '提示：已标记走法';
      ctx.fillText(hintText + '（剩 ' + hintUses + ' 次）', 180, 536);
    } else {
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(160,140,110,0.5)';
      ctx.font = '9px "CJK", serif';
      ctx.fillText('点击棋子选中，再点落点落子', 180, 536);
    }
    ctx.restore();
  }

  function drawCaptures(ctx, list, x, y, align) {
    const n = Math.min(list.length, 15);
    for (let i = 0; i < n; i += 1) {
      const piece = list[list.length - n + i];
      const row = Math.floor(i / 8);
      const col = i % 8;
      const cx = align === 'left' ? x + 8 + col * 16 : x - 8 - col * 16;
      const cy = y + 6 + row * 16;
      ctx.beginPath();
      ctx.arc(cx, cy, 7.2, 0, Math.PI * 2);
      ctx.fillStyle = '#e2c891';
      ctx.fill();
      ctx.strokeStyle = sideOf(piece) === 'red' ? 'rgba(150,40,26,0.7)' : 'rgba(45,35,22,0.8)';
      ctx.lineWidth = 0.9;
      ctx.stroke();
      ctx.fillStyle = sideOf(piece) === 'red' ? '#a52a1c' : '#2b241a';
      ctx.font = '700 8px "CJK", serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(pieceLabel(piece), cx, cy + 0.5);
    }
  }

  function drawActions(ctx) {
    for (let i = 0; i < ACTION_IDS.length; i += 1) {
      const id = ACTION_IDS[i];
      const r = actionRect(i);
      let enabled = true;
      if (id === 'undo') enabled = snapshots.length > 0 && mode !== 'over';
      if (id === 'hint') enabled = hintUses > 0 && mode === 'idle' && pos.turn === 'red';
      ctx.save();
      ctx.globalAlpha = enabled ? 1 : 0.38;
      ctx.fillStyle = 'rgba(244,230,200,0.06)';
      roundRect(ctx, r.x, r.y, r.w, r.h, 9);
      ctx.fill();
      ctx.strokeStyle = 'rgba(217,164,65,0.22)';
      ctx.lineWidth = 1;
      roundRect(ctx, r.x, r.y, r.w, r.h, 9);
      ctx.stroke();
      ctx.fillStyle = '#d9c9a6';
      ctx.font = '13px "CJK", "Noto Serif CJK SC", serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      let label = actionLabel(id);
      if (id === 'hint') label = '提示 ' + hintUses;
      ctx.fillText(label, r.x + r.w / 2, r.y + r.h / 2 + 0.5);
      ctx.restore();
    }
  }

  function drawFooter(ctx) {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(150,132,102,0.6)';
    ctx.font = '9px "CJK", serif';
    let text = '点击棋子选中，再点落点落子';
    if (introT > 0.15 && profile && profile.motto) {
      text = '「' + profile.motto + '」— ' + (profile.master || '');
      ctx.fillStyle = 'rgba(217,164,65,0.8)';
    } else if (mode === 'thinking') {
      text = '电脑正在思考…';
    } else if (outcome && outcome.status === 'playing' && isInCheck(pos, pos.turn)) {
      text = '你正被将军，请解将';
    }
    ctx.fillText(text, 180, 612);
    ctx.restore();
  }

  function drawToast(ctx) {
    ctx.save();
    ctx.globalAlpha = Math.min(1, toastTtl * 2);
    const w = Math.max(120, ctx.measureText(toast).width + 40);
    ctx.fillStyle = 'rgba(18,13,9,0.94)';
    ctx.strokeStyle = 'rgba(217,164,65,0.4)';
    ctx.lineWidth = 1;
    roundRect(ctx, 180 - w / 2, 586, w, 30, 9);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ecd9b4';
    ctx.font = '12px "CJK", "Noto Serif CJK SC", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(toast, 180, 601);
    ctx.restore();
  }

  function drawModalBase(ctx, x, y, w, h) {
    ctx.save();
    ctx.fillStyle = 'rgba(8,5,3,0.72)';
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    const g = ctx.createLinearGradient(x, y, x, y + h);
    g.addColorStop(0, '#2a2016');
    g.addColorStop(1, '#17110c');
    ctx.fillStyle = g;
    ctx.strokeStyle = 'rgba(217,164,65,0.5)';
    ctx.lineWidth = 1.4;
    ctx.shadowColor = 'rgba(0,0,0,0.7)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 8;
    roundRect(ctx, x, y, w, h, 14);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.stroke();
    ctx.restore();
  }

  function drawConfirm(ctx) {
    const type = confirm.type;
    drawModalBase(ctx, 44, 300, 272, 168);
    ctx.save();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f0e2c4';
    ctx.font = '700 17px "CJK", "Noto Serif CJK SC", serif';
    ctx.fillText(type === 'resign' ? '认输' : '退出对局', 180, 340);
    ctx.fillStyle = '#a89574';
    ctx.font = '11px "CJK", serif';
    const lines = type === 'resign'
      ? ['认输后本局判负，确定吗？']
      : ['当前对局进度不会保存，', '确定退出对局吗？'];
    lines.forEach((line, i) => ctx.fillText(line, 180, 366 + i * 17));

    for (const b of [{ id: 'yes', label: type === 'resign' ? '认输' : '退出', x: 62 }, { id: 'no', label: '继续对局', x: 194 }]) {
      ctx.fillStyle = b.id === 'yes' ? 'rgba(150,40,26,0.85)' : 'rgba(244,230,200,0.08)';
      roundRect(ctx, b.x, 400, 104, 40, 10);
      ctx.fill();
      ctx.strokeStyle = 'rgba(217,164,65,0.28)';
      ctx.lineWidth = 1;
      roundRect(ctx, b.x, 400, 104, 40, 10);
      ctx.stroke();
      ctx.fillStyle = '#f2e4c6';
      ctx.font = '600 13px "CJK", serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(b.label, b.x + 52, 420);
    }
    ctx.restore();
  }

  // ---------------- v1.1 结算仪式（落印 + 称号 + 成就 + 复盘 + 难度票） ----------------

  const RESULT_PANEL = { x: 30, y: 96, w: 300, h: 504 };
  const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
  const smooth = (v) => { const x = clamp01(v); return x * x * (3 - 2 * x); };
  const easeOutCubic = (v) => 1 - Math.pow(1 - clamp01(v), 3);

  function drawResultPanel(ctx) {
    const p = RESULT_PANEL;
    ctx.save();
    ctx.fillStyle = 'rgba(8,5,3,0.78)';
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    const g = ctx.createLinearGradient(p.x, p.y, p.x, p.y + p.h);
    g.addColorStop(0, '#2b2115');
    g.addColorStop(0.5, '#1d150d');
    g.addColorStop(1, '#120c08');
    ctx.fillStyle = g;
    ctx.strokeStyle = 'rgba(217,164,65,0.55)';
    ctx.lineWidth = 1.4;
    ctx.shadowColor = 'rgba(0,0,0,0.75)';
    ctx.shadowBlur = 26;
    ctx.shadowOffsetY = 10;
    roundRect(ctx, p.x, p.y, p.w, p.h, 16);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(217,164,65,0.16)';
    ctx.lineWidth = 1;
    roundRect(ctx, p.x + 5, p.y + 5, p.w - 10, p.h - 10, 13);
    ctx.stroke();
    const master = profile ? profile.master : (level ? level.name : '棋士');
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = 'rgba(217,164,65,0.82)';
    ctx.font = '600 10.5px "CJK", "Noto Serif CJK SC", serif';
    ctx.fillText('第 ' + levelId + ' 阶 · ' + master, 180, p.y + 24);
    ctx.strokeStyle = 'rgba(217,164,65,0.22)';
    ctx.beginPath();
    ctx.moveTo(p.x + 60, p.y + 33);
    ctx.lineTo(170, p.y + 33);
    ctx.moveTo(190, p.y + 33);
    ctx.lineTo(p.x + p.w - 60, p.y + 33);
    ctx.stroke();
    ctx.restore();
  }

  function drawResultSeal(ctx) {
    const isWin = result.kind === 'win';
    const isDraw = result.kind === 'draw';
    const cx = 180;
    const cy = 190;
    const tt = clamp01((ceremonyT - 0.02) / 0.3);
    const scale = 2.5 - 1.5 * easeOutCubic(tt);
    const rot = -0.16 + 0.12 * tt;
    const alpha = clamp01(tt * 4);
    let shake = 0;
    if (ceremonyT > 0.3) {
      const dt = ceremonyT - 0.3;
      shake = Math.sin(dt * 80) * 2.6 * Math.exp(-dt * 10);
    }
    if (ceremonyT >= 0.3) {
      const k = clamp01((ceremonyT - 0.3) / 0.7);
      for (let i = 0; i < 3; i += 1) {
        ctx.beginPath();
        ctx.arc(cx, cy, 34 + i * 9 + k * (16 + i * 8), 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(179,39,27,' + (0.24 * (1 - k) * (1 - i * 0.25)).toFixed(3) + ')';
        ctx.lineWidth = 2 - i * 0.4;
        ctx.stroke();
      }
    }
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(cx + shake, cy);
    ctx.rotate(rot);
    ctx.scale(scale, scale);
    ctx.strokeStyle = 'rgba(240,201,126,0.75)';
    ctx.lineWidth = 2;
    roundRect(ctx, -46, -46, 92, 92, 12);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(240,201,126,0.3)';
    ctx.lineWidth = 1;
    roundRect(ctx, -41, -41, 82, 82, 9);
    ctx.stroke();
    const g = ctx.createLinearGradient(-44, -44, 44, 44);
    if (isWin) { g.addColorStop(0, '#c23a20'); g.addColorStop(0.55, '#a52c18'); g.addColorStop(1, '#7d1c10'); }
    else if (isDraw) { g.addColorStop(0, '#6b5a3c'); g.addColorStop(1, '#463a26'); }
    else { g.addColorStop(0, '#5a4030'); g.addColorStop(0.6, '#402b1e'); g.addColorStop(1, '#2a1a12'); }
    ctx.fillStyle = g;
    roundRect(ctx, -44, -44, 88, 88, 10);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,220,190,0.06)';
    for (let i = 0; i < 7; i += 1) {
      const a = i * 2.1;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * 28, Math.sin(a * 1.3) * 28, 3 + (i % 3), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#f8ecd2';
    ctx.font = '700 46px "CJK", "Noto Serif CJK SC", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(isWin ? '胜' : isDraw ? '和' : '负', 0, 3);
    ctx.restore();
  }

  function drawCrownStreaks(ctx) {
    const k = clamp01((ceremonyT - 0.2) / 2.2);
    if (k >= 1) return;
    ctx.save();
    for (let i = 0; i < 26; i += 1) {
      const seed = (i * 2654435761) >>> 0;
      const x = 40 + (seed % 280);
      const y = 120 + ((seed >>> 9) % 380) + k * 220;
      const a = Math.sin(Math.PI * k) * (0.25 + (i % 5) * 0.08);
      ctx.strokeStyle = 'rgba(240,201,126,' + a.toFixed(3) + ')';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - 4 - (i % 6), y + 14 + (i % 9));
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawFeedbackRow(ctx) {
    const alpha = smooth((ceremonyT - 0.82) / 0.2);
    if (alpha <= 0.01) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = 'rgba(185,166,132,0.8)';
    ctx.font = '9px "CJK", serif';
    ctx.fillText(feedback ? '感谢反馈 · 已记入本地对局记录' : '这局难度如何？', 180, 438);
    for (const chip of feedbackChips()) {
      const on = feedback === chip.id;
      ctx.fillStyle = on ? 'rgba(168,72,36,0.85)' : 'rgba(244,230,200,0.06)';
      roundRect(ctx, chip.rect.x, chip.rect.y, chip.rect.w, chip.rect.h, 8);
      ctx.fill();
      ctx.strokeStyle = on ? 'rgba(240,201,126,0.8)' : 'rgba(217,164,65,0.22)';
      ctx.lineWidth = on ? 1.3 : 1;
      roundRect(ctx, chip.rect.x, chip.rect.y, chip.rect.w, chip.rect.h, 8);
      ctx.stroke();
      ctx.fillStyle = on ? '#fdf1d6' : '#c8b898';
      ctx.font = (on ? '700 ' : '500 ') + '11px "CJK", "Noto Serif CJK SC", serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(chip.label, chip.rect.x + chip.rect.w / 2, chip.rect.y + chip.rect.h / 2 + 0.5);
      ctx.textBaseline = 'alphabetic';
    }
    ctx.restore();
  }

  function drawResultButtons(ctx) {
    const alpha = smooth((ceremonyT - 0.9) / 0.22);
    if (alpha <= 0.01) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    for (const b of resultButtons()) {
      ctx.fillStyle = b.primary ? 'rgba(168,72,36,0.94)' : 'rgba(244,230,200,0.07)';
      roundRect(ctx, b.rect.x, b.rect.y, b.rect.w, b.rect.h, 10);
      ctx.fill();
      ctx.strokeStyle = b.primary ? 'rgba(240,186,110,0.75)' : 'rgba(217,164,65,0.24)';
      ctx.lineWidth = b.primary ? 1.4 : 1;
      roundRect(ctx, b.rect.x, b.rect.y, b.rect.w, b.rect.h, 10);
      ctx.stroke();
      ctx.fillStyle = b.primary ? '#fdf1d6' : '#d9c9a6';
      ctx.font = (b.primary ? '700 14px ' : '600 12px ') + '"CJK", "Noto Serif CJK SC", serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(b.label, b.rect.x + b.rect.w / 2, b.rect.y + b.rect.h / 2 + 0.5);
    }
    ctx.restore();
  }

  function drawResult(ctx) {
    if (!result) return;
    const fade = clamp01(ceremonyT / 0.16);
    const isWin = result.kind === 'win';
    const isDraw = result.kind === 'draw';
    const champion = isWin && levelId === 10;
    const ext = resultExt || {};
    const ach = ext.achievements || [];
    const cos = ext.cosmetics || [];
    ctx.save();
    ctx.globalAlpha = fade;
    drawResultPanel(ctx);
    if (champion) drawCrownStreaks(ctx);
    drawResultSeal(ctx);

    const headA = smooth((ceremonyT - 0.42) / 0.2);
    if (headA > 0.01) {
      ctx.save();
      ctx.globalAlpha = headA;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = isWin ? '#e8bc70' : isDraw ? '#b9a684' : '#d8a07e';
      ctx.font = '700 22px "CJK", "Noto Serif CJK SC", serif';
      const heading = champion ? '棋圣加冕' : isWin ? '旗开得胜' : isDraw ? '势均力敌' : '惜败一局';
      ctx.fillText(heading, 180, 268);
      const reasonText = {
        checkmate: champion ? '十阶尽破，天下无敌' : isWin ? '将死对手，拿下本局' : '被对手将死',
        stalemate: isWin ? '对手困毙，无子可动' : '无子可动，困毙判负',
        resign: '你认输了本局',
        repetition: '三次重复局面，判和',
        longcheck: '长将判负',
        move50: '自然限着已满，判和',
        debug: '（调试结算）',
      }[result.reason] || '对局结束';
      ctx.fillStyle = 'rgba(185,166,132,0.9)';
      ctx.font = '10.5px "CJK", "Noto Serif CJK SC", serif';
      ctx.fillText(reasonText, 180, 288);
      ctx.fillStyle = 'rgba(139,122,94,0.95)';
      ctx.font = '9px "CJK", serif';
      ctx.fillText('共 ' + result.ply + ' 手 · 用时 ' + fmtClock(result.seconds), 180, 305);
      ctx.restore();
    }

    const infoA = smooth((ceremonyT - 0.5) / 0.22);
    if (infoA > 0.01) {
      ctx.save();
      ctx.globalAlpha = infoA;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      const titleName = ext.title ? ext.title.name : (app.progress.title ? app.progress.title.name : '初入弈境');
      const titleUp = ext.titleUp;
      ctx.fillStyle = titleUp ? '#f3d28c' : 'rgba(200,180,140,0.9)';
      ctx.font = (titleUp ? '700 ' : '500 ') + '10.5px "CJK", "Noto Serif CJK SC", serif';
      ctx.fillText((titleUp ? '称号晋升 · ' : '称号 · ') + titleName, 180, 326);
      const player = ext.player || (app.progress.player || null);
      if (player && player.games > 0) {
        const delta = ext.ratingDelta || 0;
        const sign = delta > 0 ? '+' : '';
        ctx.fillStyle = delta > 0 ? 'rgba(232,188,112,0.95)' : delta < 0 ? 'rgba(160,140,110,0.85)' : 'rgba(139,122,94,0.9)';
        ctx.font = '9px "CJK", serif';
        ctx.fillText('棋力 ' + player.rating + ' ± ' + player.rd + ' · 本局 ' + sign + delta + ' · ' + player.label, 180, 343);
      }
      ctx.restore();
    }

    const rewardA = smooth((ceremonyT - 0.58) / 0.25);
    if (rewardA > 0.01) {
      ctx.save();
      ctx.globalAlpha = rewardA;
      let rowY = 362;
      if (ach.length) {
        ctx.textAlign = 'left';
        ctx.fillStyle = 'rgba(139,122,94,0.95)';
        ctx.font = '8.5px "CJK", serif';
        ctx.fillText('成就', 42, rowY - 2);
        for (let i = 0; i < Math.min(2, ach.length); i += 1) {
          const y = rowY + 8 + i * 19;
          ctx.fillStyle = 'rgba(179,39,27,0.85)';
          roundRect(ctx, 62, y - 9, 15, 15, 3.5);
          ctx.fill();
          ctx.fillStyle = '#f8ecd2';
          ctx.font = '700 9px "CJK", serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(ach[i].icon || '成', 69.5, y - 1);
          ctx.textAlign = 'left';
          ctx.textBaseline = 'alphabetic';
          ctx.fillStyle = '#e8d6ae';
          ctx.font = '600 10.5px "CJK", "Noto Serif CJK SC", serif';
          ctx.fillText(ach[i].name, 84, y + 2);
          ctx.fillStyle = 'rgba(139,122,94,0.8)';
          ctx.font = '8.5px "CJK", serif';
          ctx.fillText((ach[i].desc || '').slice(0, 14), 200, y + 2);
        }
        if (ach.length > 2) {
          ctx.fillStyle = 'rgba(139,122,94,0.9)';
          ctx.font = '8.5px "CJK", serif';
          ctx.textAlign = 'right';
          ctx.fillText('另 +' + (ach.length - 2) + ' 项', 318, rowY - 2);
        }
        rowY += 8 + Math.min(2, ach.length) * 19 + 4;
      }
      if (cos.length) {
        ctx.textAlign = 'center';
        ctx.fillStyle = '#e8bc70';
        ctx.font = '600 10px "CJK", "Noto Serif CJK SC", serif';
        const names = cos.slice(0, 2).map((c) => c.name).join(' / ');
        ctx.fillText('新外观 · ' + names + (cos.length > 2 ? ' 等' + cos.length + '件' : ''), 180, 408);
      }
      if (ext.review) {
        const r = ext.review;
        ctx.textAlign = 'center';
        ctx.fillStyle = '#d9b26a';
        ctx.font = '600 9.5px "CJK", "Noto Serif CJK SC", serif';
        const motif = r.motif && r.motif.label ? r.motif.label : null;
        const line = motif
          ? '他复盘了本局 · 记住了你的「' + motif + '」'
          : '他复盘了本局 · 下一局会换一条谱';
        ctx.fillText(line, 180, 424);
      } else if (profile && profile.growth && profile.growth.reviews > 0) {
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(139,122,94,0.85)';
        ctx.font = '9px "CJK", serif';
        ctx.fillText('这位棋士已复盘 ' + profile.growth.reviews + ' 次你的赢法', 180, 424);
      } else if (!ach.length && !cos.length) {
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(139,122,94,0.8)';
        ctx.font = '9px "CJK", serif';
        ctx.fillText('本局已记入棋力档案与对局历史', 180, 424);
      }
      ctx.restore();
    }

    drawFeedbackRow(ctx);

    const bannerA = smooth((ceremonyT - 0.66) / 0.22);
    if (bannerA > 0.01) {
      ctx.save();
      ctx.globalAlpha = bannerA;
      ctx.fillStyle = 'rgba(217,164,65,0.12)';
      roundRect(ctx, 48, 472, 264, 24, 8);
      ctx.fill();
      ctx.strokeStyle = 'rgba(217,164,65,0.5)';
      ctx.lineWidth = 1;
      roundRect(ctx, 48, 472, 264, 24, 8);
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#f0cb7e';
      ctx.font = '600 11px "CJK", "Noto Serif CJK SC", serif';
      let banner;
      if (champion) banner = '十阶通关 · 棋圣之名';
      else if (result.unlockedLevel) {
        const lv = getLevel(result.unlockedLevel);
        banner = '解锁第 ' + result.unlockedLevel + ' 阶 · ' + (lv ? lv.name : '');
      } else if (ext.dailyFirstWin) banner = '今日首胜 · 连续第 ' + ((ext.stats && ext.stats.daily && ext.stats.daily.streak) || 1) + ' 日';
      else if (isWin) banner = '第 ' + levelId + ' 阶 · 胜场 +1';
      else if (isDraw) banner = '和棋 · 胜负只在一念之间';
      else banner = '胜败乃兵家常事 · 再战一局';
      ctx.fillText(banner, 180, 484.5);
      ctx.restore();
    }

    drawResultButtons(ctx);
    ctx.restore();
  }

  // ---------------- 调试钩子（docs/CONTRACT.md §8） ----------------
  const debug = {
    status() {
      const st = getGameStatus(pos);
      return {
        levelId,
        turn: pos.turn,
        fen: toFen(pos),
        status: st.status,
        winner: st.winner,
        inCheck: isInCheck(pos, pos.turn),
        mode,
        selected: selected >= 0 ? selected : null,
        targets: targets.slice(),
        moveCount: moveLog.length,
        result: result ? { kind: result.kind, reason: result.reason } : null,
        fenKey: historyKeys[historyKeys.length - 1] || null,
      };
    },
    setLevel(id) {
      const target = Math.max(1, Math.min(LEVELS.length, Math.floor(Number(id) || 1)));
      app.match = { levelId: target };
      resetGame(target);
      return target;
    },
    loadFen(fen) {
      const next = parseFen(fen);
      pos = next;
      selected = -1;
      targets = [];
      lastMove = null;
      anim = null;
      mode = 'idle';
      result = null;
      confirm = null;
      outcome = { status: 'playing', winner: null };
      snapshots = [];
      moveLog = [];
      capturedByRed = [];
      capturedByBlack = [];
      historyKeys = [positionKey(next)];
      historyChecks = [false];
      overlayT = 0;
      return toFen(pos);
    },
    playUserMove(from, to) {
      if (!isLegalMove(pos, { from, to })) return false;
      const terminal = commitMove(from, to, pos.turn === 'red' ? 'red' : 'black');
      if (!terminal) mode = pos.turn === 'red' ? 'idle' : mode;
      return true;
    },
    setThinking(on) {
      mode = on ? 'thinking' : 'idle';
      if (on) aiThinkStart = game.time;
    },
    setAutoAi(on) { aiAuto = !!on; },
    setAnimating(on) { animEnabled = !!on; },
    /** finish(kind, keepPosition?)：keepPosition=true 时用当前局面结算（用于快照/复盘测试）。 */
    finish(kind, keepPosition) {
      if (!keepPosition) resetGame(levelId);
      mode = 'idle';
      undoCount = 0;
      finishGame(kind, 'debug');
      overlayT = 1;
      ceremonyT = 1.6;
      return result;
    },
    resultInfo() {
      const ext = resultExt || {};
      return {
        kind: result ? result.kind : null,
        reason: result ? result.reason : null,
        levelId,
        unlockedLevel: result ? result.unlockedLevel : null,
        achievements: (ext.achievements || []).map((a) => a.id),
        cosmetics: (ext.cosmetics || []).map((c) => c.id),
        titleUp: ext.titleUp ? ext.titleUp.to.name : null,
        title: ext.title ? ext.title.name : null,
        ratingDelta: ext.ratingDelta || 0,
        review: ext.review || null,
        feedback,
        buttons: resultButtons().map((b) => ({ id: b.id, rect: Object.assign({}, b.rect) })),
        feedbackChips: feedbackChips().map((c) => ({ id: c.id, rect: Object.assign({}, c.rect) })),
        profile: profile ? { master: profile.master, mood: profile.mood, growth: profile.growth } : null,
        ceremonyT,
      };
    },
    setFeedback(kind) { chooseFeedback(kind); return feedback; },
    setProfile(patch) { if (patch && profile) profile = Object.assign({}, profile, patch); },
    fullOverlay() { ceremonyT = 2.5; overlayT = 2.5; },
    openConfirm(type) { openConfirm(type); },
    closeOverlay() { mode = 'idle'; result = null; resultExt = null; confirm = null; },
    setCaptured(redList, blackList) {
      capturedByRed = (redList || []).slice();
      capturedByBlack = (blackList || []).slice();
    },
    setHint(from, to) {
      let notation = '';
      try { notation = moveToChinese(pos, { from, to }); } catch (err) {}
      hint = { from, to, ttl: 3, uses: hintUses, notation };
    },
    model() { return api._model(); },
  };
  api.debug = debug;
  api.undo = undo;
  api.requestHint = requestHint;
  return api;
}

#!/usr/bin/env node
// 渲染/模拟性能粗测（软件 canvas，数值偏保守；用于发现灾难性卡顿）。
//   node tools/bench.mjs [--frames 120] [--dpr 2]
import { createHeadlessApp, parseArgs, nowIso, writeJsonFile } from './lib/common.mjs';

const args = parseArgs(process.argv.slice(2), {
  frames: { type: 'number', default: 120 },
  dpr: { type: 'number', default: 2 },
  out: { type: 'string', default: 'shots/bench.json' },
});

async function main() {
  const boot = await createHeadlessApp({ dpr: Math.max(1, Math.min(3, args.dpr)) });
  const { game } = boot;
  const app = game.app;
  app.startMatch(3);
  const scene = game.scene;
  scene.debug.setAutoAi(false);
  scene.debug.loadFen('rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1');
  scene.debug.playUserMove(70, 67);
  scene.debug.playUserMove(7, 24);

  const frames = Math.max(10, args.frames);
  const t0 = performance.now();
  for (let i = 0; i < frames; i += 1) { game.step(1 / 60); game.render(); }
  const total = performance.now() - t0;
  const per = total / frames;
  const report = {
    now: nowIso(), dpr: Math.max(1, Math.min(3, args.dpr)), frames,
    totalMs: Math.round(total * 10) / 10,
    avgFrameMs: Math.round(per * 100) / 100,
    fps: Math.round(1000 / per),
    note: '软件 2D canvas 无头环境，真机 GPU 合成后通常更稳；avgFrame < 16.6ms 视为有余量。',
  };
  writeJsonFile(args.out, report);
  console.log(JSON.stringify(report, null, 2));
}

main().catch((e) => { console.error(e); process.exit(1); });

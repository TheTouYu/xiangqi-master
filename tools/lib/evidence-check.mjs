// 证据校验（纯函数）：verify 与测试共用，避免「校验逻辑只存在于 CLI 里、只能靠跑整个 verify 覆盖」。
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { sha256File } from './evidence.mjs';

export const DEFAULTS = { minTests: 213, minScenarios: 69, dpr: 2 };

/** 测试证据：报告存在 + 绑定当前输入 + fail=0 + 用例数下限 + TAP 文件可读。 */
export function validateTestEvidence(report, currentFingerprint, options = {}) {
  const minTests = options.minTests ?? DEFAULTS.minTests;
  const tapPath = options.tapPath || null;
  if (!report) {
    return [{ name: '测试证据存在', ok: false, detail: '缺 shots/test-report.json：先运行 npm run test:report（同一 suite 只跑一次）' }];
  }
  const fresh = report.fingerprint === currentFingerprint;
  const items = [
    {
      name: '测试证据绑定当前输入',
      ok: fresh,
      detail: fresh
        ? '指纹 ' + String(currentFingerprint).slice(0, 12)
        : '输入已变（' + String(report.fingerprint).slice(0, 12) + ' → ' + String(currentFingerprint).slice(0, 12) + '）：重跑 npm run test:report',
    },
    { name: '测试失败数 = 0', ok: report.fail === 0, detail: 'fail=' + report.fail },
    { name: '测试用例数 ≥ ' + minTests, ok: report.tests >= minTests && report.pass >= minTests, detail: 'tests=' + report.tests + ' pass=' + report.pass },
  ];
  if (tapPath) items.push({ name: 'TAP 报告存在', ok: existsSync(tapPath), detail: tapPath });
  return items;
}

/** 快照证据：场景清单 + dpr + 失败场景 + 每个 PNG 的 sha256 与 meta 一致。 */
export function validateSnapshotEvidence(meta, currentFingerprint, options = {}) {
  const minScenarios = options.minScenarios ?? DEFAULTS.minScenarios;
  const dpr = options.dpr ?? DEFAULTS.dpr;
  const outDir = options.outDir;
  if (!meta) {
    return [{ name: '快照证据存在', ok: false, detail: '缺 shots/meta.json：先运行 node tools/snapshot.mjs --scenario all --dpr 2' }];
  }
  const fresh = meta.inputsFingerprint === currentFingerprint;
  const scenarios = Array.isArray(meta.scenarios) ? meta.scenarios : [];
  const items = [
    {
      name: '快照证据绑定当前输入',
      ok: fresh,
      detail: fresh
        ? '指纹 ' + String(currentFingerprint).slice(0, 12)
        : '输入已变：重跑 node tools/snapshot.mjs --scenario all --dpr 2（--force 可跳过缓存）',
    },
    { name: '快照 dpr = ' + dpr + '（终图口径）', ok: meta.dpr === dpr, detail: 'dpr=' + meta.dpr },
    { name: '快照场景数 ≥ ' + minScenarios, ok: scenarios.length >= minScenarios, detail: 'scenarios=' + scenarios.length },
  ];
  const failed = scenarios.filter((scenario) => scenario.error);
  items.push({
    name: '快照无失败场景',
    ok: failed.length === 0,
    detail: failed.length ? '失败: ' + failed.slice(0, 3).map((scenario) => scenario.name).join(',') : scenarios.length + ' 个',
  });
  const mismatch = [];
  for (const scenario of scenarios) {
    if (!scenario.sha256 || !outDir) { mismatch.push(scenario.name); continue; }
    const file = join(outDir, scenario.name + '.png');
    try {
      if (!existsSync(file) || sha256File(file) !== scenario.sha256) mismatch.push(scenario.name);
    } catch (error) {
      mismatch.push(scenario.name);
    }
  }
  items.push({
    name: '快照 sha256 与文件一致',
    ok: mismatch.length === 0,
    detail: mismatch.length ? '不一致: ' + mismatch.slice(0, 3).join(',') : '逐字节一致',
  });
  return items;
}

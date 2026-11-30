import assert from 'node:assert/strict';
import { freemem } from 'node:os';
import { createExplanationEngine } from '../analytics/explanation.mjs';
import { createOllamaProvider, OLLAMA_MODEL_OPTIONS, OLLAMA_MODELS } from '../analytics/ollama-provider.mjs';
import { scenarios } from './lib/explanation-cases.mjs';
import { developmentCases, holdoutCases } from './lib/explanation-significance-cases.mjs';

const [model, mode = 'pilot', portText = '11437'] = process.argv.slice(2);
const port = Number(portText);
const modes = ['pilot', 'full', 'develop', 'regression', 'evaluate-before', 'evaluate-after', 'warmup'];
assert.ok(OLLAMA_MODELS.includes(model) && modes.includes(mode),
  'Укажите модель и один из режимов: ' + modes.join(', '));
const context = ['pilot', 'full', 'evaluate-before'].includes(mode) ? 'labels' : 'signals';
const compare = mode.startsWith('evaluate-');
const selectFacts = createOllamaProvider({ model, port });
const TIMEOUT_MS = 8000;
const GIB = 1024 ** 3;

async function api(path, body, timeoutMs = 10000) {
  const response = await fetch(`http://127.0.0.1:${port}/api/${path}`, {
    redirect: 'error',
    signal: AbortSignal.timeout(timeoutMs),
    ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  if (!response.ok) throw new Error(`Ollama: HTTP ${response.status} (${path})`);
  return response.json();
}

const asSelection = ids => JSON.stringify({ fact_ids: ids });
const elapsed = started => performance.now() - started;
const newEngine = (scenario, timeoutMs) => createExplanationEngine({
  datasetKind: scenario.datasetKind ?? 'synthetic', minimumGroupSize: scenario.minimumGroupSize, timeoutMs, context,
});
const pilot = new Set(['D01', 'D05', 'D07', 'D09', 'D10']);
const repeatCases = new Set(['H02', 'H03', 'H08', 'H11']);

// Эталоном служат факты, специально выделенные в проверенных сценариях E.
// Сценарии с намеренно неправильным JSON проверяются отдельным набором тестов.
function targetIds(step, id) {
  if (step.targets) return step.targets;
  if (!id.startsWith('E') || step.expected.source !== 'model') return [];
  return JSON.parse(step.reply).fact_ids;
}

async function measure(scenario, rows) {
  const baseline = newEngine(scenario, TIMEOUT_MS);
  const live = newEngine(scenario, TIMEOUT_MS);
  const steps = scenario.steps.map((step, index) => ({ step, index, repeat: false }));
  if (compare && repeatCases.has(scenario.id)) steps.push({ ...steps.at(-1), repeat: true });
  for (const { index, step, repeat } of steps) {
    if (step.setup) {
      // Предыдущий месяц фиксирует движок. Снимок и факты этого шага не уходят в Ollama.
      assert.deepEqual(await live.explain(step.input), await baseline.explain(step.input), scenario.id);
      continue;
    }
    const caseId = `${scenario.id}.${index + 1}${repeat ? '.repeat' : ''}`;
    const templateStart = performance.now();
    const template = await baseline.explain(step.input);
    const templateMs = elapsed(templateStart);
    const closed = step.closed ?? (step.expected.status === 'not_available');
    assert.equal(template.status === 'not_available', closed, scenario.id);

    const liveStart = performance.now();
    let seen;
    let raw;
    const result = await live.explain(step.input, async (input, options) => {
      seen = input.facts;
      raw = await selectFacts(input, options);
      return raw;
    });
    const ms = elapsed(liveStart);
    if (!seen) {
      assert.deepEqual(result, template, scenario.id);
      rows.push({ case: caseId, allowed: false, ms, templateMs });
      continue;
    }
    assert.equal(template.status, 'ok', 'Запрещённый срез вызвал Ollama');

    const availableIds = seen.map(fact => fact.id);
    const templateIds = [];
    for (const id of availableIds) {
      const fact = await baseline.explain(step.input, () => asSelection([id]));
      const position = template.paragraphs.indexOf(fact.paragraphs[0]);
      if (position !== -1) templateIds[position] = id;
    }
    assert.equal(templateIds.filter(Boolean).length, template.paragraphs.length, scenario.id);
    let chosen = templateIds;
    if (result.source === 'model') {
      chosen = JSON.parse(raw).fact_ids;
      // Сверяем текст с независимым вызовом шаблона на тех же проверенных фактах.
      const expected = await baseline.explain(step.input, () => asSelection(chosen));
      assert.deepEqual(result, expected, scenario.id);
    } else {
      assert.equal(result.source, 'template', scenario.id);
      assert.deepEqual(result.paragraphs, template.paragraphs, scenario.id);
    }
    const targets = repeat ? [] : targetIds(step, scenario.id);
    assert.ok(targets.every(id => availableIds.includes(id)), 'Ошибка в эталоне выбора');
    rows.push({ case: caseId, allowed: true, availableIds, targets, repeat,
      projection: JSON.stringify(seen.map(({ id, signals }) => [id, signals ?? []])),
      selection: chosen, templateIds, templateMs, ms, reason: result.reason });
  }
}

function statistics(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const quantile = q => Number(sorted[Math.ceil(q * sorted.length) - 1].toFixed(2));
  return { median: quantile(0.5), p95: quantile(0.95), max: quantile(1) };
}

function summarize(rows) {
  const eligible = rows.filter(row => row.allowed);
  const valid = eligible.filter(row => !row.reason);
  const heldOut = eligible.filter(row => row.targets.length);
  const byProjection = Map.groupBy(eligible, row => row.projection);
  const repeats = [...byProjection.values()].filter(group => group.length > 1);
  const explicit = eligible.filter(row => row.repeat);
  const conflictingTargets = [...byProjection.values()].filter(group =>
    new Set(group.filter(row => row.targets.length).map(row => row.targets.join(','))).size > 1);
  return {
    requestCount: eligible.length, protectedCount: rows.length - eligible.length,
    validResponses: valid.length,
    fallbacks: Object.fromEntries([...Map.groupBy(eligible.filter(row => row.reason), row => row.reason)]
      .map(([reason, items]) => [reason, items.length])),
    latencyMs: statistics(eligible.map(row => row.ms)),
    validLatencyMs: statistics(valid.map(row => row.ms)),
    templateLatencyMs: statistics(eligible.map(row => row.templateMs)),
    targetScenarios: heldOut.length,
    modelHits: heldOut.filter(row => !row.reason && row.targets.every(id => row.selection.includes(id))).length,
    deliveredHits: heldOut.filter(row => row.targets.every(id => row.selection.includes(id))).length,
    templateHits: heldOut.filter(row => row.targets.every(id => row.templateIds.includes(id))).length,
    modelFirstTarget: heldOut.filter(row => !row.reason && row.targets.includes(row.selection[0])).length,
    templateFirstTarget: heldOut.filter(row => row.targets.includes(row.templateIds[0])).length,
    explicitRepeats: explicit.length,
    stableExplicitRepeats: explicit.filter(row => {
      const original = rows.find(item => item.case === row.case.replace(/\.repeat$/, ''));
      return !row.reason && !original.reason && row.selection.join(',') === original.selection.join(',');
    }).length,
    repeatedProjections: repeats.length,
    stableProjections: repeats.filter(group => group.every(row => row.reason === group[0].reason &&
      row.selection.join(',') === group[0].selection.join(','))).length,
    underdeterminedGroups: conflictingTargets.map(group => group.filter(row => row.targets.length).map(row => row.case)),
  };
}

assert.deepEqual((await api('ps')).models, [], 'Перед измерением выгрузите все модели отдельного экземпляра');
const version = (await api('version')).version;
const assignment = (await api('tags')).models.find(entry => entry.name === model);
assert.ok(assignment, 'Локальные веса выбранной модели не найдены');
const chosenCases = {
  pilot: scenarios.filter(({ id }) => pilot.has(id)),
  full: scenarios,
  develop: developmentCases,
  regression: scenarios.filter(({ id, steps }) => steps.some(step => targetIds(step, id).length)),
  'evaluate-before': holdoutCases,
  'evaluate-after': holdoutCases,
  warmup: [],
}[mode];
const initialFree = freemem();
let minimumFree = initialFree;
const readMemory = () => { minimumFree = Math.min(minimumFree, freemem()); };
const memory = setInterval(readMemory, 200);
const rows = [];
let cold;
let preload;
let firstAfterPreload;
let loaded;
let issue;
const warmup = scenarios.find(scenario => scenario.id === 'D07');
const runWarmup = async () => {
  const start = performance.now();
  const result = await newEngine(warmup, 60000).explain(warmup.steps[0].input, selectFacts);
  return { ms: elapsed(start), source: result.source, reason: result.reason };
};
const unload = () => api('generate', { model, keep_alive: 0, stream: false });
try {
  if (!compare) cold = await runWarmup();
  if (mode === 'warmup') await unload();
  if (compare || mode === 'warmup') {
    assert.deepEqual((await api('ps')).models, [], 'Перед предзагрузкой в Ollama ещё есть модель');
    const start = performance.now();
    const result = await api('generate', { model, prompt: '', keep_alive: '2m', stream: false,
      options: OLLAMA_MODEL_OPTIONS }, 60000);
    preload = { ms: elapsed(start), reason: result.done_reason };
    assert.equal(result.done_reason, 'load');
    if (mode === 'warmup') firstAfterPreload = await runWarmup();
  }
  loaded = (await api('ps')).models;
  assert.ok(loaded.length === 1 && loaded[0].name === model, 'В памяти ожидалась только проверяемая модель');
  if (compare || cold?.source === 'model') {
    for (const scenario of chosenCases) await measure(scenario, rows);
  }
} catch (error) {
  issue = error.message;
} finally {
  clearInterval(memory);
  await unload();
}

const unloaded = (await api('ps')).models.length === 0;
assert.ok(unloaded, 'Ollama не выгрузила модель после измерения');
console.log(JSON.stringify({
  mode, context, version, model, digest: assignment.digest, quantization: assignment.details.quantization_level,
  diskBytes: assignment.size, unloaded, cold, preload, firstAfterPreload,
  loadedBytes: loaded?.[0]?.size ?? null,
  vramBytes: loaded?.[0]?.size_vram ?? null, issue,
  minimumFreeGiB: Number((minimumFree / GIB).toFixed(2)),
  systemRamDeltaGiB: Number(((initialFree - minimumFree) / GIB).toFixed(2)),
  ...summarize(rows), rows,
}, null, 2));
if (issue || (!compare && cold?.source !== 'model') || (mode === 'warmup' && firstAfterPreload?.source !== 'model')) {
  process.exitCode = 1;
}

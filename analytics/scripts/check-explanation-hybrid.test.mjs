import assert from 'node:assert/strict';
import test from 'node:test';
import { createExplanationEngine } from '../analytics/explanation.mjs';
import { createOllamaProvider } from '../analytics/ollama-provider.mjs';
import { snapshot } from './lib/explanation-cases.mjs';

const inactive = () => { throw new Error('Провайдер вызван без необходимости'); };
const engine = options => createExplanationEngine({ datasetKind: 'synthetic', context: 'hybrid', ...options });
const choice = (...fact_ids) => JSON.stringify({ fact_ids });
const amount = /Медианная запрашиваемая сумма: 1\s000,25 ₽/;
const count = /аграрных заявок физлиц: 40/;
const noShare = () => snapshot('individual', 40, {
  metrics: { all_individual_count: 45, agricultural_share_pct: 88.9 },
  purposes: [['education', 30, true], ['other', 10, false]],
  extra: { client_id: 'CLIENT_SECRET', rows: ['CLIENT_SECRET'] },
});

test('Модель выбирает только дополнения, порядок обязательных и числовые значения задаёт движок', async () => {
  let seen;
  const explanation = await engine().explain(noShare(), input => {
    seen = input;
    return choice('term_mean', 'amount_median');
  });
  assert.deepEqual([explanation.status, explanation.source, explanation.reason], ['ok', 'model', null]);
  assert.match(explanation.paragraphs[0], count);
  assert.equal(explanation.paragraphs[1], 'Средний срок кредита: 12 мес.');
  assert.match(explanation.paragraphs[2], amount);
  assert.equal(seen.purpose, 'supplement');
  assert.equal(seen.schema.properties.fact_ids.maxItems, 2);
  assert.deepEqual(seen.schema.properties.fact_ids.items.enum, ['amount_median', 'amount_mean', 'term_mean', 'income_median']);
  assert.doesNotMatch(JSON.stringify(seen), /CLIENT_SECRET|1234\.56|88\.9|аграрных заявок|education|leading_purpose|agricultural_share/i);
});

test('Обязательная выручка сохраняется, даже когда модель выбирает среднюю сумму', async () => {
  const result = await engine().explain(snapshot('company'), input => {
    assert.equal(input.schema.properties.fact_ids.maxItems, 1);
    return choice('amount_mean');
  });
  assert.equal(result.source, 'model');
  assert.match(result.paragraphs[1], /Медианная выручка компаний: 765\s432 ₽ в год/);
  assert.match(result.paragraphs[2], /Средняя запрашиваемая сумма/);
});

test('Все обязательные факты сохраняются сверх лимита трёх абзацев', async () => {
  const input = snapshot('individual', 60, {
    metrics: { income_median: 0, amount_mean: 2000 },
    purposes: [['home_repair', 30, true], ['education', 30, true]],
  });
  const result = await engine().explain(input, inactive);
  assert.deepEqual([result.status, result.source, result.reason], ['ok', 'template', null]);
  assert.equal(result.paragraphs.length, 5);
  assert.match(result.paragraphs.join('\n'), /Наиболее частые цели.*по 30 заявок/);
  assert.match(result.paragraphs.join('\n'), /Медианный доход физлиц: 0 ₽ в месяц/);
  assert.match(result.paragraphs.join('\n'), /Среднее и медиана заметно различаются/);
});

test('При малой группе и отсутствии дополнений модель не вызывается', async () => {
  const retained = engine();
  assert.equal((await retained.explain(snapshot('individual', 19), inactive)).status, 'not_available');
  const result = await engine().explain(snapshot('company', 40, {
    metrics: { amount_median: null, amount_mean: null, term_mean: null },
  }), inactive);
  assert.equal(result.source, 'template');
  assert.equal(result.status, 'ok');
  assert.equal(result.paragraphs.length, 2);
});

test('Обязательный, скрытый, повторный и лишний ID отклоняются с тем же шаблонным резервом', async () => {
  const subject = engine();
  const data = snapshot();
  const template = await subject.explain(data);
  for (const proposed of [choice('count'), choice('leading_purpose'), choice('term_mean', 'term_mean'),
    choice('term_mean', 'income_median'), choice(), '{"fact_ids":["term_mean"],"text":"999"}']) {
    const result = await subject.explain(data, () => proposed);
    assert.deepEqual([result.status, result.source, result.reason], ['fallback', 'template', 'INVALID_SELECTION']);
    assert.deepEqual(result.paragraphs, template.paragraphs);
  }
});

test('Отказ и таймаут модели сохраняют обязательные факты и честный источник', async () => {
  const subject = engine({ timeoutMs: 30 });
  const data = snapshot();
  const template = await subject.explain(data);
  for (const [provider, reason] of [
    [() => { throw new Error('CLIENT_SECRET'); }, 'MODEL_UNAVAILABLE'],
    [() => new Promise(() => {}), 'MODEL_TIMEOUT'],
  ]) {
    const result = await subject.explain(data, provider);
    assert.deepEqual([result.status, result.source, result.reason], ['fallback', 'template', reason]);
    assert.deepEqual(result.paragraphs, template.paragraphs);
    assert.doesNotMatch(JSON.stringify(result), /CLIENT_SECRET/);
  }
});

test('Локальный Qwen3.5 выбирает дополнения для двух разрешённых срезов', {
  skip: process.env.AGROCREDIT_TEST_OLLAMA !== '1', timeout: 20_000,
}, async () => {
  const provider = createOllamaProvider({ model: 'qwen3.5:4b-q4_K_M' });
  const individuals = await engine().explain(noShare(), provider);
  const companies = await engine().explain(snapshot('company'), provider);
  assert.deepEqual([individuals.source, companies.source], ['model', 'model']);
  assert.match(individuals.paragraphs[0], count);
  assert.match(companies.paragraphs[1], /Медианная выручка компаний: 765\s432 ₽ в год/);
});

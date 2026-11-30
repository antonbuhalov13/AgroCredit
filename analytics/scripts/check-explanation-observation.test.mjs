import assert from 'node:assert/strict';
import test from 'node:test';
import { createExplanationEngine } from '../analytics/explanation.mjs';
import { snapshot } from './lib/explanation-cases.mjs';
import { previousMonth } from './lib/explanation-significance-cases.mjs';

const engine = options => createExplanationEngine({ datasetKind: 'synthetic', ...options });
const choose = (fact_id, reason_id) => JSON.stringify({ fact_id, reason_id });
const data = () => snapshot('individual', 60, {
  metrics: { amount_mean: 2000, term_mean: 45, income_median: 100_000 },
  extra: { private_rows: ['CLIENT_SECRET'] },
});

test('Отдельное наблюдение дополняет сводку и принимает проверенную пару кодов', async () => {
  const subject = engine();
  const current = data();
  const plain = await subject.explain(current);
  let input;
  const result = await subject.explain(current, value => {
    input = value;
    return choose('income_median', 'income_context');
  });
  assert.equal(result.contract_version, 'analytics-explanation-v2');
  assert.equal(result.source, 'model');
  assert.deepEqual(result.paragraphs, plain.paragraphs);
  assert.equal(result.paragraphs.length, 3);
  assert.equal(plain.observation.reason_id, 'term_long');
  assert.equal(result.observation.fact_id, 'income_median');
  assert.equal(result.observation.reason_id, 'income_context');
  assert.match(result.observation.paragraph, /100\s000 ₽ в месяц/);
  assert.deepEqual(input, { purpose: 'observation', choices: [
    { fact_id: 'term_mean', reason_id: 'term_long' },
    { fact_id: 'income_median', reason_id: 'income_context' },
  ] });
  assert.doesNotMatch(JSON.stringify(input), /CLIENT_SECRET|100000|amount_median|count/);
});

test('Подмена основания, повтор основного факта и произвольный текст возвращают расширенный шаблон', async () => {
  const subject = engine();
  const plain = await subject.explain(data());
  for (const invalid of [choose('income_median', 'term_long'), choose('count', 'income_context'),
    '{"fact_id":"term_mean","reason_id":"term_long","detail":"999"}',
    '{"fact_id":"term_mean","reason_id":"term_long","reason_id":"term_long"}',
    choose('term_mean', 'term_decrease')]) {
    const result = await subject.explain(data(), () => invalid);
    assert.deepEqual([result.status, result.source, result.reason], ['fallback', 'template', 'INVALID_SELECTION']);
    assert.deepEqual(result.observation, plain.observation);
    assert.deepEqual(result.paragraphs, plain.paragraphs);
  }
});

test('Закрытый срез, отсутствие наблюдения и единственный вариант обходятся без провайдера', async () => {
  const subject = engine();
  let calls = 0;
  const provider = () => { calls++; return choose('term_mean', 'term_long'); };
  const closed = await subject.explain(snapshot('individual', 19), provider);
  assert.equal(closed.status, 'not_available');
  assert.equal(closed.observation, null);
  const neutral = await subject.explain(snapshot('company', 60, { metrics: { amount_mean: 2000, term_mean: 18 } }), provider);
  assert.equal(neutral.source, 'template');
  assert.equal(neutral.observation, null);
  const single = await engine().explain(snapshot('company', 60, { metrics: { amount_mean: 2000, term_mean: 45 } }), provider);
  assert.equal(single.source, 'template');
  assert.equal(single.observation.reason_id, 'term_long');
  assert.equal(calls, 0);
});

test('Подтверждённое изменение с предыдущим месяцем доступно только после его разрешённой фиксации', async () => {
  const previous = previousMonth('individual', 60, { metrics: { amount_mean: 2000, term_mean: 47, income_median: 90_000 } });
  const subject = engine();
  await subject.explain(previous);
  const result = await subject.explain(data());
  assert.equal(result.observation.reason_id, 'term_decrease');
  assert.match(result.observation.paragraph, /снизился/);
  const legacy = engine();
  const first = await legacy.explain(data());
  await legacy.explain(previous);
  assert.deepEqual(await legacy.explain(data()), first);
  const suppressed = engine();
  await suppressed.explain(previousMonth('individual', 19, { metrics: { term_mean: 47 } }));
  assert.deepEqual(await suppressed.explain(data()), first);
});

test('Отказ и таймаут возвращают то же наблюдение, что программный алгоритм', async () => {
  const subject = engine({ timeoutMs: 25 });
  const plain = await subject.explain(data());
  for (const [provider, reason] of [
    [() => { throw new Error('CLIENT_SECRET'); }, 'MODEL_UNAVAILABLE'],
    [() => new Promise(() => {}), 'MODEL_TIMEOUT'],
  ]) {
    const result = await subject.explain(data(), provider);
    assert.deepEqual([result.status, result.source, result.reason], ['fallback', 'template', reason]);
    assert.deepEqual(result.observation, plain.observation);
    assert.deepEqual(result.paragraphs, plain.paragraphs);
  }
});

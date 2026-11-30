// Читающее сравнение на шести заранее выбранных месячных срезах БД 5000.
import assert from 'node:assert/strict';
import resolveBackendRequire from './lib/backend-paths.cjs';
import { getAnalytics } from '../analytics/service.mjs';
import { createExplanationEngine } from '../analytics/explanation.mjs';
import { createOllamaProvider } from '../analytics/ollama-provider.mjs';

assert.equal(process.env.DB_HOST, '127.0.0.1', 'Нужна локальная тестовая БД');
assert.equal(process.env.DB_NAME, 'agrocredit_demo5000', 'Нужна отдельная БД agrocredit_demo5000');
const pg = resolveBackendRequire()('pg');
const pool = new pg.Pool({
  host: process.env.DB_HOST, port: Number(process.env.DB_PORT), database: process.env.DB_NAME,
  user: process.env.DB_USER, password: process.env.DB_PASSWORD, max: 1, connectionTimeoutMillis: 5000,
  options: '-c default_transaction_read_only=on -c statement_timeout=15000',
});
const inputs = [
  ['individual', 2, 213], ['individual', 6, 190], ['individual', 10, 222],
  ['company', 2, 86], ['company', 6, 76], ['company', 10, 90],
];
const enableModel = process.argv.includes('--model');
const base = { datasetKind: 'synthetic' };
const template = createExplanationEngine(base);
const previousVersion = createExplanationEngine({ ...base, context: 'hybrid' });
const hybrid = createExplanationEngine(base);
const provider = createOllamaProvider({ model: 'qwen3.5:4b-q4_K_M' });
const number = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });

const filters = (client_type, month) => ({
  client_type, date_from: new Date(Date.UTC(2026, month - 1, 1)).toISOString().slice(0, 10),
  date_to: new Date(Date.UTC(2026, month, 0)).toISOString().slice(0, 10),
});

function grade({ observation, paragraphs }, current, previous) {
  if (!observation) return 0;
  const { fact_id, reason_id, paragraph } = observation;
  assert.ok(['term_mean', 'income_median'].includes(fact_id));
  const heading = fact_id === 'term_mean' ? 'Средний срок кредита:' : 'Медианный доход физлиц:';
  const suffix = fact_id === 'term_mean' ? 'мес.' : '₽ в месяц.';
  assert.ok(!paragraphs.some(line => line.startsWith(heading)), 'Дублирование основной сводки');
  const value = current.metrics[fact_id];
  assert.ok(value > 0 && paragraph.startsWith(heading + ' ' + number.format(value) + ' ' + suffix));
  if (reason_id === 'term_long' || reason_id === 'term_short') {
    assert.equal(fact_id, 'term_mean');
    assert.ok(reason_id === 'term_long' ? value >= 36 : value <= 12);
    return 2;
  }
  if (reason_id === 'income_context') {
    assert.equal(fact_id, 'income_median');
    return 1;
  }
  const prior = previous.metrics[fact_id];
  const prefix = fact_id === 'term_mean' ? 'term' : 'income';
  const grew = value > prior;
  assert.ok(prior > 0 && Math.abs(value - prior) >= (fact_id === 'term_mean' ? 2 : prior / 10));
  assert.equal(reason_id, prefix + (grew ? '_increase' : '_decrease'));
  assert.ok(paragraph.includes(grew ? 'вырос' : 'снизился'));
  return 3;
}

async function timed(engine, snapshot, select) {
  const start = performance.now();
  const response = await engine.explain(snapshot, select);
  return { response, elapsed_ms: Number((performance.now() - start).toFixed(2)) };
}

try {
  const fingerprint = async () => (await pool.query(`
    SELECT current_database() AS database, count(*)::integer AS count,
      min(id) AS first, max(id) AS last,
      md5(string_agg(to_jsonb(a)::text, '' ORDER BY id)) AS checksum
    FROM public.applications a
  `)).rows[0];
  const before = await fingerprint();
  assert.deepEqual([before.database, before.count, before.first, before.last],
    ['agrocredit_demo5000', 5000, 20001, 25000]);
  const results = [];
  for (const [type, month, expected] of inputs) {
    const previous = await getAnalytics(pool, filters(type, month - 1));
    const current = await getAnalytics(pool, filters(type, month));
    assert.equal(current.metrics.count, expected);
    // Оба режима получают тот же предшествующий месяц. Его ответ не измеряется.
    for (const engine of [template, hybrid, previousVersion]) await engine.explain(previous);
    const base = await timed(template, current);
    const old = await previousVersion.explain(current);
    let choices = [];
    const selected = enableModel ? await timed(hybrid, current, (input, options) => {
      choices = input.choices;
      return provider(input, options);
    }) : null;
    assert.deepEqual(base.response.paragraphs, old.paragraphs, 'Основная сводка изменилась');
    const result = { filters: current.filters, count: expected, main_count: old.paragraphs.length,
      template: { ...base, score: grade(base.response, current, previous) }, choices };
    if (selected) {
      assert.deepEqual(selected.response.paragraphs, old.paragraphs, 'Модель повлияла на основную сводку');
      result.hybrid = { ...selected, score: grade(selected.response, current, previous) };
    }
    results.push(result);
  }
  assert.deepEqual(await fingerprint(), before, 'Во время проверки изменились заявки');
  console.log(JSON.stringify({ dataset: 'demo_applications_5000.csv', slices: results.length,
    model_calls: results.filter(item => item.choices.length).length, results }, null, 2));
} catch (error) {
  // Подключение и содержимое БД в журналы не выводим.
  console.error('Проверка пояснений не завершена.', error.code ?? error.name);
  process.exitCode = 1;
} finally {
  await pool.end();
}

import assert from 'node:assert/strict';
import test from 'node:test';
import { createExplanationEngine } from '../analytics/explanation.mjs';
import { snapshot } from './lib/explanation-cases.mjs';
import { previousMonth } from './lib/explanation-significance-cases.mjs';

const engine = () => createExplanationEngine({ datasetKind: 'synthetic', context: 'signals' });
async function inspect(service, data, ids = ['count']) {
  let input;
  const reply = await service.explain(data, value => {
    input = value;
    return JSON.stringify({ fact_ids: ids });
  });
  return { reply, input, signals: Object.fromEntries((input?.facts ?? []).map(fact => [fact.id, fact.signals])) };
}

test('Значимость отмечается для безопасных лидеров, нуля и разрыва между средним и медианой', async () => {
  const { input, signals, reply } = await inspect(engine(), snapshot('individual', 60, {
    metrics: { income_median: 0, amount_mean: 98765.43, amount_median: 6789.12 },
    purposes: [['home_repair', 30, true], ['education', 30, true]],
    extra: { client_id: 'CLIENT_SECRET' },
  }), ['income_median', 'leading_purpose', 'amount_median']);
  assert.deepEqual(signals.income_median, ['zero_value']);
  assert.deepEqual(signals.leading_purpose, ['tied_leaders']);
  assert.deepEqual(signals.amount_median, ['wide_gap']);
  assert.doesNotMatch(JSON.stringify(input), /98765|6789|CLIENT_SECRET|home_repair|образование/i);
  assert.match(reply.paragraphs[0], /: 0 ₽ в месяц/);
  assert.match(reply.paragraphs[2], /заметно различаются/);
});

test('Направление и величина изменений считаются только по сопоставимому опубликованному месяцу', async () => {
  const service = engine();
  await service.explain(previousMonth('individual', 50, {
    metrics: { amount_median: 1000, all_individual_count: 100, agricultural_share_pct: 50 },
  }));
  const { signals, reply } = await inspect(service, snapshot('individual', 80, {
    metrics: { amount_median: 750, amount_mean: 800, all_individual_count: 160, agricultural_share_pct: 50 },
    extra: { monthly: [{ count_change_pct: -99 }] },
  }), ['count', 'amount_median']);
  assert.deepEqual(signals.count, ['large_increase']);
  assert.deepEqual(signals.amount_median, ['noticeable_decrease']);
  assert.deepEqual(signals.agricultural_share, []);
  assert.match(reply.paragraphs[0], /Значительно больше/);
  assert.match(reply.paragraphs[1], /Заметно меньше/);
});

test('Малая часть, малый предыдущий месяц, другой тип и скрытый знаменатель не дают признаков', async () => {
  const service = engine();
  await service.explain(previousMonth('individual', 19));
  await service.explain(previousMonth('company', 80));
  const { signals } = await inspect(service, snapshot('individual', 50, {
    metrics: { all_individual_count: 60, agricultural_share_pct: 83.3 },
    purposes: [['home_repair', 37, true], ['education', 13, false]],
  }));
  assert.deepEqual(signals.count, []);
  assert.equal(Object.hasOwn(signals, 'agricultural_share'), false);
  assert.equal(Object.hasOwn(signals, 'leading_purpose'), false);
});

test('Первый выпуск зафиксирован, в том числе при запоздавшем сравнительном месяце', async () => {
  const service = engine();
  const current = snapshot('company', 77);
  const before = await inspect(service, current);
  await service.explain(previousMonth('company', 34));
  const again = await inspect(service, current);
  assert.deepEqual(again, before);
  const changed = await inspect(service, snapshot('company', 78));
  assert.equal(changed.reply.status, 'not_available');
  assert.equal(changed.input, undefined);
});

test('Нулевое основание не даёт ложного относительного изменения и резерв использует проверенные факты', async () => {
  const service = engine();
  await service.explain(previousMonth('company', 60, { metrics: { amount_median: 0 } }));
  const current = snapshot('company', 60, { metrics: { revenue_median: 0 } });
  assert.deepEqual((await inspect(service, current)).signals.amount_median, []);
  const template = await service.explain(current);
  const fallback = await service.explain(current, () => '{"fact_ids":["hidden"]}');
  assert.match(template.paragraphs[0], /Медианная выручка компаний: 0 ₽ в год/);
  assert.equal(fallback.reason, 'INVALID_SELECTION');
  assert.deepEqual(fallback.paragraphs, template.paragraphs);
});

test('Ровно 20 процентов и 5 процентных пунктов попадают в порог', async () => {
  const service = engine();
  await service.explain(previousMonth('individual', 50, {
    metrics: { amount_median: 0.10, amount_mean: 0.10, all_individual_count: 100, agricultural_share_pct: 50 },
  }));
  const { signals } = await inspect(service, snapshot('individual', 55, {
    metrics: { amount_median: 0.12, amount_mean: 0.12, all_individual_count: 100, agricultural_share_pct: 55 },
  }));
  assert.deepEqual(signals.amount_median, ['noticeable_increase']);
  assert.deepEqual(signals.agricultural_share, ['noticeable_increase']);
  assert.deepEqual(signals.count, []);
});

test('Разрешённая доля текущего месяца не сравнивается со скрытой прошлой долей', async () => {
  const service = engine();
  await service.explain(previousMonth('individual', 60, {
    metrics: { all_individual_count: 69, agricultural_share_pct: 87 },
  }));
  const { signals, input } = await inspect(service, snapshot('individual', 60, {
    metrics: { all_individual_count: 100, agricultural_share_pct: 60 },
  }));
  assert.deepEqual(signals.agricultural_share, []);
  assert.doesNotMatch(JSON.stringify(input), /87|69/);
});

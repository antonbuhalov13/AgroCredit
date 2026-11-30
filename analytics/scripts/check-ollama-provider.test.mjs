import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import { createExplanationEngine } from '../analytics/explanation.mjs';
import { createOllamaProvider, OLLAMA_MODELS } from '../analytics/ollama-provider.mjs';
import { snapshot } from './lib/explanation-cases.mjs';

const fixture = snapshot('individual', 40, {
  extra: { client_id: 'CLIENT_SECRET', raw_rows: [{ workplace: 'CLIENT_SECRET' }] },
});

async function withOllama(t, handler) {
  const server = createServer(handler);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  return createOllamaProvider({ model: OLLAMA_MODELS[0], port: server.address().port });
}

const engine = (timeoutMs = 4000) => createExplanationEngine({ datasetKind: 'synthetic', timeoutMs, context: 'signals' });

test('Ollama получает только разрешённые названия, коды и схему', async t => {
  let request;
  const select = await withOllama(t, async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    request = { method: req.method, url: req.url, payload: JSON.parse(Buffer.concat(chunks)) };
    res.end(JSON.stringify({ done: true, done_reason: 'stop',
      message: { content: '{"fact_ids":["amount_median"]}', thinking: '999' } }));
  });
  const result = await engine().explain(fixture, (input, options) => select({
    ...input, snapshot: fixture, facts: input.facts.map(fact => ({
      ...fact, label: 'CLIENT_SECRET', signals: fact.id === 'amount_median' ? ['wide_gap', 'CLIENT_SECRET'] : [],
    })),
  }, options));
  assert.equal(result.source, 'model');
  assert.deepEqual(result.paragraphs.map(text => text.replace(/\s/g, ' ')), ['Медианная запрашиваемая сумма: 1 000,25 ₽.']);
  assert.equal(request.method, 'POST');
  assert.equal(request.url, '/api/chat');
  assert.equal(request.payload.model, OLLAMA_MODELS[0]);
  assert.equal(request.payload.stream, false);
  assert.equal(request.payload.think, false);
  assert.equal(request.payload.options.num_gpu, 0);
  assert.match(request.payload.messages[1].content,
    /^Приоритетные:\namount_median — .*\[заметное расхождение среднего и медианы\]\nДополнительные:\ncount —/);
  assert.deepEqual(request.payload.format.properties.fact_ids.items.enum,
    ['count', 'agricultural_share', 'amount_median', 'amount_mean', 'term_mean', 'income_median']);
  assert.doesNotMatch(JSON.stringify(request.payload), /CLIENT_SECRET|1234\.56|1000\.25|765432|raw_rows|snapshots?/);
});

test('Неизвестная модель, внешний адрес и неизвестный факт отклоняются', async () => {
  assert.throws(() => createOllamaProvider({ model: 'example-cloud', port: 11435 }), RangeError);
  assert.throws(() => createOllamaProvider({ model: OLLAMA_MODELS[0], port: 'https://example.com' }), RangeError);
  await assert.rejects(createOllamaProvider({ model: OLLAMA_MODELS[0] })({ facts: [{ id: 'unknown' }] }), TypeError);
});

test('Гибридный запрос ограничивает Ollama одним дополнением и исключает обязательные факты', async t => {
  let payload;
  const select = await withOllama(t, async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    payload = JSON.parse(Buffer.concat(chunks));
    res.end(JSON.stringify({ done: true, done_reason: 'stop',
      message: { content: '{"fact_ids":["term_mean"]}' } }));
  });
  const service = createExplanationEngine({ datasetKind: 'synthetic', context: 'hybrid' });
  const result = await service.explain(snapshot('company'), select);
  assert.equal(result.source, 'model');
  assert.deepEqual(payload.format.properties.fact_ids, {
    type: 'array', minItems: 1, maxItems: 1, uniqueItems: true,
    items: { type: 'string', enum: ['amount_median', 'amount_mean', 'term_mean'] },
  });
  assert.match(payload.messages[0].content, /дополнительные показатели/);
  assert.doesNotMatch(payload.messages[1].content, /count|revenue_median|765432|1234\.56/);
});

test('Ollama получает только разрешённые пары кодов отдельного наблюдения', async t => {
  let payload;
  const select = await withOllama(t, async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    payload = JSON.parse(Buffer.concat(chunks));
    res.end(JSON.stringify({ done: true, done_reason: 'stop',
      message: { content: '{"reason_id":"term_long","fact_id":"term_mean"}' } }));
  });
  const service = createExplanationEngine({ datasetKind: 'synthetic' });
  const data = snapshot('individual', 60, {
    metrics: { term_mean: 45, income_median: 100_000, amount_mean: 2000 },
    extra: { private_rows: ['CLIENT_SECRET'] },
  });
  const result = await service.explain(data, (input, options) => select({
    ...input,
    choices: input.choices.map(choice => ({ ...choice, label: 'CLIENT_SECRET', value: 100_000 })),
  }, options));
  assert.equal(result.source, 'model');
  assert.equal(result.observation.reason_id, 'term_long');
  assert.deepEqual(payload.format.required, ['fact_id', 'reason_id']);
  assert.deepEqual(payload.format.properties.reason_id.enum, ['income_context', 'term_long']);
  assert.doesNotMatch(JSON.stringify(payload), /CLIENT_SECRET|100000|agricultural_share|amount_median|2000/);
});

test('Малая выборка не вызывает HTTP-адаптер', async t => {
  let requests = 0;
  const select = await withOllama(t, (_req, res) => { requests++; res.end(); });
  const result = await engine().explain(snapshot('individual', 19), select);
  assert.equal(result.status, 'not_available');
  assert.equal(requests, 0);
});

test('Валидатор движка отклоняет лишний текст, даже если Ollama вернула HTTP 200', async t => {
  const select = await withOllama(t, (_req, res) => res.end(JSON.stringify({
    done: true, done_reason: 'stop', message: { content: '{"fact_ids":["count"],"text":"999"}' },
  })));
  const baseline = await engine().explain(fixture);
  const result = await engine().explain(fixture, select);
  assert.equal(result.reason, 'INVALID_SELECTION');
  assert.deepEqual(result.paragraphs, baseline.paragraphs);
});

test('Перенаправление Ollama не выполняется, движок возвращает резерв', async t => {
  let requests = 0;
  const select = await withOllama(t, (_req, res) => {
    requests++;
    res.writeHead(302, { Location: '/different' }).end('CLIENT_SECRET');
  });
  const result = await engine().explain(fixture, select);
  assert.equal(result.reason, 'MODEL_UNAVAILABLE');
  assert.equal(requests, 1);
  assert.doesNotMatch(JSON.stringify(result), /CLIENT_SECRET/);
});

test('Обрыв генерации или слишком большой ответ включает резерв', async t => {
  let requests = 0;
  const select = await withOllama(t, (_req, res) => {
    requests++;
    if (requests === 1) res.end(JSON.stringify({ done: true, done_reason: 'length', message: { content: '{"fact_ids":["count"]}' } }));
    else res.end('x'.repeat(70_000));
  });
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = await engine().explain(fixture, select);
    assert.equal(result.reason, 'INVALID_SELECTION');
  }
});

test('Таймаут прерывает HTTP-запрос и включает резерв', { timeout: 3000 }, async t => {
  let disconnected;
  const closed = new Promise(resolve => { disconnected = resolve; });
  const select = await withOllama(t, (_req, res) => { res.once('close', () => disconnected()); });
  const result = await engine(250).explain(fixture, select);
  assert.equal(result.reason, 'MODEL_TIMEOUT');
  await closed;
});

// Без --postgres проверяется только файл. С флагом импорт выполняется через HTTP
// исключительно в отдельную локальную agrocredit_demo5000.
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { once } = require('node:events');
const fs = require('node:fs');
const requireBackend = require('./lib/backend-paths.cjs')();
const { validateCsv } = requireBackend('./importer');
const { reference, contextFromFiles, readDictFile } = requireBackend('./reference');
const { toCsv, generate, outputFile } = require('./generate-large-demo.cjs');

const csv = fs.readFileSync(outputFile);
const csvContext = contextFromFiles();
const typeInfo = {
  individual: { category: 'profession', financial: 'income', other: 17, dictionary: readDictFile('professions.csv') },
  company: { category: 'company_industry', financial: 'company_revenue', other: 7, dictionary: readDictFile('company_industries.csv') },
};
const period = { date_from: '2025-11-01', date_to: '2026-10-31' };
const monthCounts = [300, 320, 340, 400, 450, 480, 430, 360, 460, 540, 500, 420];

function monthsBetween(from, to) {
  const result = [];
  const month = new Date(from.slice(0, 7) + '-01T00:00:00Z');
  while (month.toISOString().slice(0, 7) <= to.slice(0, 7)) {
    result.push(month.toISOString().slice(0, 7));
    month.setUTCMonth(month.getUTCMonth() + 1);
  }
  return result;
}

function isAgricultural(row, info) {
  const id = row[info.category];
  if (id === info.other) return row[info.category + '_classification'] === 'yes';
  return info.dictionary.some(item => item.id === id && item.is_agricultural);
}

function checkCsv() {
  assert.ok(csv.length <= 5 * 1024 * 1024, 'Файл превышает лимит загрузчика');
  assert.deepEqual(csv, Buffer.from(toCsv(generate())), 'CSV должен воспроизводиться побайтно');
  const [header, firstLine] = csv.toString('utf8').split('\r\n', 2);
  assert.deepEqual(header.replace(/^\uFEFF/, '').split(';'), [...reference.columns, 'purpose_details',
    'profession_details', 'profession_classification', 'company_industry_details', 'company_industry_classification']);
  const validated = validateCsv(csv, csvContext);
  const rejected = validated.filter(row => row.errors.length > 0);
  assert.equal(rejected.length, 0, JSON.stringify(rejected.slice(0, 3).map(({ line, errors }) => ({ line, errors }))));
  const rows = validated.map(row => row.value);
  assert.equal(rows.length, 5000);
  rows.forEach((row, index) => assert.equal(row.id, 20001 + index));
  const dates = rows.map(row => row.created_at).sort();
  assert.equal(dates[0], period.date_from);
  assert.equal(dates.at(-1), period.date_to);
  const months = monthsBetween(period.date_from, period.date_to);
  assert.deepEqual(months.map(month => rows.filter(row => row.created_at.startsWith(month)).length), monthCounts);

  for (const [type, info] of Object.entries(typeInfo)) {
    const selected = rows.filter(row => row.client_type === type);
    const agricultural = selected.filter(row => isAgricultural(row, info));
    assert.equal(selected.length, type === 'individual' ? 3500 : 1500);
    assert.deepEqual(new Set(selected.map(row => row[info.category])), new Set(info.dictionary.map(row => row.id)));
    assert.deepEqual(new Set(selected.filter(row => row[info.category] === info.other)
      .map(row => row[info.category + '_classification'])), new Set(['yes', 'no', 'unsure']));
    assert.ok(agricultural.some(row => Number(row[info.financial]) === 0));
    assert.ok(selected.some(row => !isAgricultural(row, info)));
    const pairs = new Set(agricultural.map(row => row.product_type + '/' + row.purpose));
    for (const [product, purposes] of Object.entries(reference.product_purposes[type])) {
      for (const purpose of purposes) assert.ok(pairs.has(product + '/' + purpose), `Нет пары ${type}/${product}/${purpose}`);
    }
    for (const month of months) {
      const regions = new Set(agricultural.filter(row => row.created_at.startsWith(month)).map(row => row.region));
      assert.deepEqual(regions, new Set(reference.regions), type + ' ' + month);
    }
  }
  const duplicates = validateCsv(Buffer.from([header, firstLine, firstLine, ''].join('\r\n')), csvContext);
  assert.equal(duplicates[0].errors.length, 0);
  assert.equal(duplicates[1].errors[0].code, 'duplicate_id');
  console.log(`CSV: 5000 приняты, 0 отклонены, ${csv.length} байт, SHA-256 ${createHash('sha256').update(csv).digest('hex')}`);
  console.log('Подтверждены 19 полей, все периоды, регионы, категории, пары продукт/цель и обработка дубля.');
  return rows;
}

// Независимый эталон берёт значения CSV и считает деньги в целых копейках.
function cents(value) {
  const [whole, fraction = ''] = String(value).split('.');
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
}

function average(rows, field) {
  if (!rows.length) return null;
  const count = BigInt(rows.length);
  const sum = rows.reduce((total, row) => total + cents(row[field]), 0n);
  return Number((sum + count / 2n) / count) / 100;
}

function median(rows, field) {
  if (!rows.length) return null;
  const values = rows.map(row => cents(row[field])).sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
  const middle = Math.floor(values.length / 2);
  const result = values.length % 2 ? values[middle] : (values[middle - 1] + values[middle] + 1n) / 2n;
  return Number(result) / 100;
}

const share = (part, whole) => whole ? Number((BigInt(part) * 1000n + BigInt(whole) / 2n) / BigInt(whole)) / 10 : null;

function checkSlice(rows, filters, response) {
  const type = filters.client_type;
  const info = typeInfo[type];
  const base = rows.filter(row => row.client_type === type && row.created_at >= filters.date_from
    && row.created_at <= filters.date_to && (!filters.region || row.region === filters.region));
  const group = base.filter(row => isAgricultural(row, info)
    && (!filters[info.category] || row[info.category] === filters[info.category]));
  const financial = type === 'individual' ? 'income' : 'revenue';
  const expected = {
    count: group.length, amount_mean: average(group, 'loan_amount'), amount_median: median(group, 'loan_amount'),
    term_mean: average(group, 'loan_term'), [financial + '_mean']: average(group, info.financial),
    [financial + '_median']: median(group, info.financial),
  };
  if (type === 'individual') {
    expected.all_individual_count = base.length;
    expected.agricultural_share_pct = share(group.length, base.length);
    expected.ratio_excluded = group.filter(row => Number(row.income) === 0).length;
  }
  for (const [key, value] of Object.entries(expected)) assert.equal(response.metrics[key], value, key);

  const monthly = monthsBetween(filters.date_from, filters.date_to).map(month => {
    const selected = group.filter(row => row.created_at.startsWith(month));
    return [month, selected.length, average(selected, 'loan_amount'), average(selected, info.financial)];
  });
  assert.deepEqual(response.monthly.map(row => [row.month, row.count, row.amount_mean, row[financial + '_mean']]), monthly);

  for (const dimension of ['region', info.category, 'purpose', 'product_type']) {
    const counts = new Map();
    for (const row of group) {
      const key = String(row[dimension]);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    const actual = response.distributions.filter(row => row.dimension === dimension);
    assert.equal(actual.length, counts.size);
    const leaders = dimension === 'purpose' && counts.size ? Math.max(...counts.values()) : null;
    for (const row of actual) {
      assert.equal(row.count, counts.get(row.category));
      assert.equal(row.share_pct, share(row.count, group.length));
      assert.equal(row.is_leading_purpose, leaders === null ? null : row.count === leaders);
      counts.delete(row.category);
    }
    assert.equal(counts.size, 0);
  }
  return expected;
}

async function checkPostgres(rows) {
  assert.equal(process.env.DB_HOST, '127.0.0.1');
  assert.equal(process.env.DB_NAME, 'agrocredit_demo5000');
  assert.ok(Number(process.env.DB_PORT) > 0 && process.env.DB_USER && process.env.DB_PASSWORD);
  // Локальный процесс проверяет публичные маршруты Express и использует только указанную БД.
  const pool = requireBackend('./db');
  let server;
  try {
    const { rows: [identity] } = await pool.query('SELECT current_database() AS name');
    assert.equal(identity.name, 'agrocredit_demo5000');
    const storedIds = async () => (await pool.query('SELECT id FROM public.applications ORDER BY id')).rows.map(row => row.id);
    const existing = await storedIds();
    const expectedIds = rows.map(row => row.id);
    if (existing.length) assert.deepEqual(existing, expectedIds, 'В БД обнаружен другой набор заявок');

    server = requireBackend('./app').listen(0, '127.0.0.1');
    await once(server, 'listening');
    const baseUrl = `http://127.0.0.1:${server.address().port}/api/`;
    if (!existing.length) {
      const data = new FormData();
      data.append('file', new Blob([csv], { type: 'text/csv' }), 'demo_applications_5000.csv');
      const response = await fetch(baseUrl + 'upload', { method: 'POST', body: data, signal: AbortSignal.timeout(30000) });
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { accepted: 5000, rejected: 0, errors: [] });
      console.log('HTTP-импорт: 5000 приняты, 0 отклонены.');
    } else {
      console.log('Набор уже загружен. Повторный импорт пропущен.');
    }
    assert.deepEqual(await storedIds(), expectedIds);

    const slices = [
      ['Физлица за весь период', { ...period, client_type: 'individual' }],
      ['Компании за весь период', { ...period, client_type: 'company' }],
      ['Физлица: регион и даты', { client_type: 'individual', region: reference.regions[0], date_from: '2025-11-01', date_to: '2026-02-28' }],
      ['Компании: регион и даты', { client_type: 'company', region: reference.regions[1], date_from: '2026-07-01', date_to: '2026-10-31' }],
      ['Профессия «Другое»', { ...period, client_type: 'individual', profession: 17 }],
      ['Сфера «Другое»', { ...period, client_type: 'company', company_industry: 7 }],
      ['Пустой месяц физлиц', { client_type: 'individual', date_from: '2025-10-01', date_to: '2025-10-31' }],
      ['Пустой месяц компаний', { client_type: 'company', date_from: '2026-11-01', date_to: '2026-11-30' }],
    ];
    for (const [label, filters] of slices) {
      const response = await fetch(baseUrl + 'analytics', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(filters), signal: AbortSignal.timeout(10000),
      });
      assert.equal(response.status, 200, label);
      const expected = checkSlice(rows, filters, await response.json());
      console.log(`${label}: ${expected.count} аграрных, средняя сумма ${expected.amount_mean}, медиана ${expected.amount_median}`);
    }
    console.log(`API: восемь срезов совпали с независимым расчётом по CSV.`);
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    await pool.end();
  }
}

const validatedRows = checkCsv();
if (process.argv.includes('--postgres')) checkPostgres(validatedRows).catch(error => {
  console.error(error);
  process.exitCode = 1;
});

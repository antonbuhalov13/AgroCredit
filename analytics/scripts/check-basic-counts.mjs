// Выполняет сами SQL-файлы, без перевода или замены выражений.
// Локальная SQLite в памяти — предварительная проверка, не PostgreSQL.
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { readCsv } from './lib/read-csv.mjs';
import { columns } from './generate-demo-data.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let DatabaseSync;
try { ({ DatabaseSync } = await import('node:sqlite')); }
catch {
  console.error('Для этой дополнительной проверки нужен Node.js с node:sqlite (проверено на Node.js 24). Старые команды подготовки CSV работают отдельно.');
  process.exit(1);
}
const db = new DatabaseSync(':memory:');
let checks = 0;
try {
  // Минимальная временная схема только для проверки SQL Богдана.
  // Эта база существует в памяти процесса; схема и БД Егора не меняются.
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE professions (id INTEGER PRIMARY KEY, name TEXT NOT NULL, is_agricultural INTEGER NOT NULL CHECK(is_agricultural IN (0,1)));
    CREATE TABLE company_industries (id INTEGER PRIMARY KEY, name TEXT NOT NULL, is_agricultural INTEGER NOT NULL CHECK(is_agricultural IN (0,1)));
    CREATE TABLE applications (
      id INTEGER PRIMARY KEY,
      client_type TEXT NOT NULL CHECK(client_type IN ('individual','company')),
      region TEXT NOT NULL,
      profession INTEGER REFERENCES professions(id),
      company_industry INTEGER REFERENCES company_industries(id),
      created_at TEXT NOT NULL,
      profession_classification TEXT,
      company_industry_classification TEXT
    );
  `);
  for (const [table, filename] of [['professions', 'professions.csv'], ['company_industries', 'company_industries.csv']]) {
    const rows = await readCsv(path.join(root, 'data', filename), ['id', 'name', 'is_agricultural']);
    const statement = db.prepare(`INSERT INTO ${table} VALUES (?, ?, ?)`);
    for (const row of rows) statement.run(Number(row.id), row.name, row.is_agricultural === 'true' ? 1 : 0);
  }
  const insert = db.prepare('INSERT INTO applications (id, client_type, region, profession, company_industry, created_at) VALUES (?, ?, ?, ?, ?, ?)');
  function load(rows) {
    db.exec('DELETE FROM applications');
    for (const row of rows) insert.run(Number(row.id), row.client_type, row.region,
      row.profession === '' ? null : Number(row.profession),
      row.company_industry === '' ? null : Number(row.company_industry), row.created_at);
  }
  const individualQuery = db.prepare(await fs.readFile(path.join(root, 'sql/individual-counts.sql'), 'utf8'));
  const companyQuery = db.prepare(await fs.readFile(path.join(root, 'sql/company-count.sql'), 'utf8'));
  function run(filters = {}) {
    const f = { client_type: 'individual', date_from: '2026-01-01', date_to: '2026-03-31', ...filters };
    const parameters = {
      '$1': f.date_from, '$2': f.date_to, '$3': f.region ?? null,
      '$4': f.client_type === 'individual' ? f.profession ?? null : f.company_industry ?? null,
    };
    return { ...(f.client_type === 'individual' ? individualQuery : companyQuery).get(parameters) };
  }
  function check(label, filters, expected) {
    assert.deepEqual(run(filters), expected, label);
    checks++;
  }
  const expectedControl = JSON.parse(await fs.readFile(path.join(root, 'data/control-expected.json'), 'utf8'));
  const control = await readCsv(path.join(root, 'data/control_applications.csv'), columns);
  load(control);
  for (const test of expectedControl.cases) {
    const fields = test.filters.client_type === 'individual'
      ? ['count', 'all_individual_count', 'agricultural_share_pct'] : ['count'];
    check(test.id, test.filters, Object.fromEntries(fields.map(key => [key, test.expected[key]])));
  }
  check('Только компании: отдельный подсчёт', {client_type:'company'}, {count:6});
  check('Один граничный день', {date_from:'2026-01-31',date_to:'2026-01-31'}, {count:1,all_individual_count:1,agricultural_share_pct:100});
  check('Доля при неаграрном единственном заявителе', {date_from:'2026-01-20',date_to:'2026-01-20'}, {count:0,all_individual_count:1,agricultural_share_pct:0});
  check('Регион — параметр, а не часть SQL', {region:"' OR 1=1 --"}, {count:0,all_individual_count:0,agricultural_share_pct:null});

  const demo = await readCsv(path.join(root, 'data/demo_applications.csv'), columns);
  load(demo);
  check('Демонстрационные физлица', {date_to:'2026-06-30'}, {count:180,all_individual_count:240,agricultural_share_pct:75});
  check('Отбор сельхозкомпаний из 60 компаний', {client_type:'company',date_to:'2026-06-30'}, {count:54});
  check('Известная неаграрная сфера исключена', {client_type:'company',date_to:'2026-06-30',company_industry:4}, {count:0});
  const monthly = [35,40,45,50,60,70];
  monthly.forEach((total, index) => {
    const month = String(index + 1).padStart(2, '0');
    const dates = {date_from:`2026-${month}-01`,date_to:new Date(Date.UTC(2026,index+1,0)).toISOString().slice(0,10)};
    const nonAgrarian = Math.floor(total / 5);
    check(`Физлица за месяц ${month}`, dates, {count:total-2*nonAgrarian,all_individual_count:total-nonAgrarian,agricultural_share_pct:75});
    check(`Компании за месяц ${month}`, {...dates,client_type:'company'}, {count:nonAgrarian-1});
  });

  // Округление 1/3 и 2/3: намеренно отличные от круглого результата 75%.
  load([control[0], control[6], control[7]]);
  check('Одна аграрная заявка из трёх', {}, {count:1,all_individual_count:3,agricultural_share_pct:33.3});
  load([control[0], control[1], control[6]]);
  check('Две аграрные заявки из трёх', {}, {count:2,all_individual_count:3,agricultural_share_pct:66.7});
  load([]);
  check('Пустая база: физлица', {}, {count:0,all_individual_count:0,agricultural_share_pct:null});
  check('Пустая база: компании', {client_type:'company'}, {count:0});
  console.log(`Этап 2.1: ${checks} SQL-сценариев — без расхождений.`);
  console.log('Выполнены исходные SQL-файлы в SQLite в памяти; внешний сервер не использовался.');
  console.log('Проверка в PostgreSQL и подключение к API остаются отдельными шагами.');
} finally { db.close(); }

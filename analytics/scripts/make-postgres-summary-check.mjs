// Создаёт SQL для реальной PostgreSQL. Сам к БД не подключается.
// По умолчанию все данные встроены через CTE, таблицы не создаются.
// --database: 14 основных сценариев читают таблицы Егора; 2 пограничных остаются автономными.
// --rounding-only: только автономные сценарии R01 и R02.
import fs from 'node:fs/promises';
import path from 'node:path';
import { readCsv } from './lib/read-csv.mjs';
import { columns } from './generate-demo-data.mjs';
import { projectRoot } from './lib/test-database.mjs';

const roundingOnly = process.argv.includes('--rounding-only');
const useDatabase = !roundingOnly && process.argv.includes('--database');
// Запросы используют эти поля для «Другое». В старых CSV их нет, поэтому в CTE они получают NULL.
const applicationColumns = [...columns, 'profession_classification', 'company_industry_classification'];
const control = await readCsv(path.join(projectRoot,'data/control_applications.csv'), columns);
const dictionaries = {};
for (const table of ['professions','company_industries']) dictionaries[table] = await readCsv(path.join(projectRoot,`data/${table}.csv`),['id','name','is_agricultural']);
const expectations = JSON.parse(await fs.readFile(path.join(projectRoot,'data/control-expected.json'),'utf8'));
const rounding = JSON.parse(await fs.readFile(path.join(projectRoot,'data/summary-rounding-cases.json'),'utf8'));
const queries = {};
for (const type of ['individual','company']) queries[type] = (await fs.readFile(path.join(projectRoot,`sql/${type}-summary.sql`),'utf8')).replace(/;\s*$/,'');
const quote = value => value === null || value === undefined || value === '' ? 'NULL' : `'${String(value).replaceAll("'","''")}'`;
const integer = new Set(['id','profession','company_industry','loan_term']);
const money = new Set(['income','company_revenue','loan_amount']);
function typedCell(row,key) {
  const type = integer.has(key) ? 'INTEGER' : money.has(key) ? 'NUMERIC' : key === 'created_at' ? 'DATE' : 'TEXT';
  return `CAST(${quote(row[key])} AS ${type})`;
}
function fixtures(rows) {
  const tables = [`applications (${applicationColumns.join(', ')}) AS (VALUES\n${rows.map(row=>`(${applicationColumns.map(key=>typedCell(row,key)).join(', ')})`).join(',\n')}\n)`];
  for (const table of ['professions','company_industries']) tables.push(`${table} (id, name, is_agricultural) AS (VALUES\n${dictionaries[table].map(row=>`(CAST(${quote(row.id)} AS INTEGER), ${quote(row.name)}, ${row.is_agricultural === 'true' ? 'TRUE' : 'FALSE'})`).join(',\n')}\n)`);
  return `WITH ${tables.join(',\n')}\n`;
}
const fields = {
  individual:['count','amount_mean','amount_median','term_mean','income_mean','income_median','amount_income_ratio_mean','ratio_excluded'],
  company:['count','amount_mean','amount_median','term_mean','revenue_mean','revenue_median'],
};
const tests = roundingOnly ? [] : expectations.cases.map(test=>({...test,rows:useDatabase ? null : control}));
for (const test of rounding.cases) {
  const template = test.client_type === 'individual' ? control[0] : control[8];
  tests.push({...test,filters:{client_type:test.client_type},rows:test.rows.map(row=>({...template,...row}))});
}
const chunks = [
  '-- Этап 2.2. Сгенерированный файл для PostgreSQL. Выполняет только чтение.',
  useDatabase ? '-- Основные C-сценарии требуют только 14 контрольных заявок в БД; R-сценарии автономны.' : '-- Все сценарии автономны: данные встроены в CTE, существующие таблицы не нужны.',
  '-- В каждом результате passed должно быть TRUE. FALSE или ошибка требуют расследования.',
  'BEGIN TRANSACTION READ ONLY;',
];
for (const test of tests) {
  const type = test.filters.client_type;
  const f = {date_from:'2026-01-01',date_to:'2026-03-31',...test.filters};
  const checks = Object.entries(test.expected).filter(([key])=>fields[type].includes(key)).map(([key,value])=>`actual.${key} IS NOT DISTINCT FROM ${value === null ? 'NULL' : String(value)}`);
  const statementName = `stage22_${test.id.toLowerCase()}`;
  chunks.push(`-- ${test.id}: ${test.description}\nPREPARE ${statementName} (date, date, text, integer) AS\n${test.rows ? fixtures(test.rows) : ''}SELECT ${quote(test.id)} AS scenario, actual.*,\n(${checks.join('\n AND ')}) AS passed\nFROM (\n${queries[type]}\n) AS actual;`);
  chunks.push(`EXECUTE ${statementName} (${[f.date_from,f.date_to,f.region ?? null,type === 'individual' ? f.profession ?? null : f.company_industry ?? null].map(quote).join(', ')});`);
  chunks.push(`DEALLOCATE ${statementName};`);
}
chunks.push('ROLLBACK;');
const outputName = roundingOnly ? 'summary-postgres-rounding.sql'
  : useDatabase ? 'summary-postgres-database.sql' : 'summary-postgres.sql';
await fs.mkdir(path.join(projectRoot,'outputs'),{recursive:true});
await fs.writeFile(path.join(projectRoot,'outputs',outputName),chunks.join('\n\n')+'\n','utf8');
console.log(`Создан outputs/${outputName}: ${tests.length} сценариев для PostgreSQL, включая точное округление.`);
console.log('Создание файла не выполняет SQL. Все passed нужно подтвердить запуском на PostgreSQL.');

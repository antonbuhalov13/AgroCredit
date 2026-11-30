// Готовит файл проверки для pgAdmin/psql. Не подключается к БД.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const expected = JSON.parse(await fs.readFile(path.join(root,'data/control-expected.json'),'utf8'));
const individual = await fs.readFile(path.join(root,'sql/individual-counts.sql'),'utf8');
const company = await fs.readFile(path.join(root,'sql/company-count.sql'),'utf8');
const literal = value => value === null || value === undefined ? 'NULL'
  : typeof value === 'number' ? String(value) : `'${String(value).replaceAll("'", "''")}'`;
const chunks = [
  '-- Этап 2.1. Только чтение. Запускать в отдельной учебной PostgreSQL.',
  '-- Предусловие: загружены справочники и только 14 контрольных заявок.',
  '-- applications.created_at должен иметь тип DATE; поля и связи описаны в docs/integration.md.',
  'BEGIN TRANSACTION READ ONLY;',
  `PREPARE stage21_individual (date, date, text, integer) AS\n${individual}`,
  `PREPARE stage21_company (date, date, text, integer) AS\n${company}`,
];
for (const test of expected.cases) {
  const f = {date_from:'2026-01-01',date_to:'2026-03-31',...test.filters};
  const isIndividual = f.client_type === 'individual';
  const fields = isIndividual ? ['count','all_individual_count','agricultural_share_pct'] : ['count'];
  const wanted = Object.fromEntries(fields.map(key=>[key,test.expected[key]]));
  chunks.push(`SELECT ${literal(`${test.id}: ${test.description}`)} AS scenario, ${literal(JSON.stringify(wanted))} AS expected;`);
  chunks.push(`EXECUTE ${isIndividual ? 'stage21_individual' : 'stage21_company'} (${[f.date_from,f.date_to,f.region??null,isIndividual ? f.profession??null : f.company_industry??null].map(literal).join(', ')});`);
}
chunks.push('DEALLOCATE stage21_individual;','DEALLOCATE stage21_company;','ROLLBACK;');
await fs.mkdir(path.join(root,'outputs'),{recursive:true});
await fs.writeFile(path.join(root,'outputs/basic-counts-postgres.sql'),chunks.join('\n\n')+'\n','utf8');
console.log('Создан outputs/basic-counts-postgres.sql: 14 сценариев для ручного сравнения в PostgreSQL.');
console.log('Запросы не выполнялись. Подключение и запуск в PostgreSQL — отдельный шаг.');

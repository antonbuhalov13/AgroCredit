// Создаёт автономную проверку исходных SQL на PostgreSQL; сам к БД не подключается.
// --rounding-only: только сценарии M29 и M30.
import fs from 'node:fs/promises';
import path from 'node:path';
import { projectRoot } from './lib/test-database.mjs';
import { columns } from './generate-demo-data.mjs';
import { cases, dictionaries } from './lib/monthly-cases.mjs';

const roundingOnly = process.argv.includes('--rounding-only');
const selectedCases = roundingOnly ? cases.filter(test => ['M29', 'M30'].includes(test.id)) : cases;
// Запросы используют эти поля для «Другое». В старых CSV их нет, поэтому в CTE они получают NULL.
const applicationColumns = [...columns, 'profession_classification', 'company_industry_classification'];
const quote = v => v === null || v === undefined || v === '' ? 'NULL' : `'${String(v).replaceAll("'","''")}'`;
const integer = new Set(['id','profession','company_industry','loan_term']);
const money = new Set(['income','company_revenue','loan_amount']);
const inputType = key => integer.has(key) ? 'INTEGER' : money.has(key) ? 'NUMERIC' : key === 'created_at' ? 'DATE' : 'TEXT';
const cell = (value,type) => `CAST(${quote(value)} AS ${type})`;
function relation(name, names, rows, types) {
  const content = rows.length ? `VALUES\n${rows.map(r=>`(${names.map((key,i)=>cell(r[key],types[i])).join(', ')})`).join(',\n')}` : `SELECT ${types.map(type=>`CAST(NULL AS ${type})`).join(', ')} WHERE FALSE`;
  return `${name} (${names.join(', ')}) AS (${content})`;
}
const queries = {};
for (const type of ['individual','company']) {
  queries[type] = {};
  for (const [kind,suffix] of [['monthly','monthly'],['structure','monthly-structure']]) {
    queries[type][kind] = (await fs.readFile(path.join(projectRoot,`sql/${type}-${suffix}.sql`),'utf8')).replace(/;\s*$/,'');
  }
}
const chunks = [
  `-- Этап 2.4: ${selectedCases.length} сценариев × 2 результата. Все данные синтетические и встроены в CTE.`,
  '-- Выполняет оригинальные PostgreSQL-запросы без календарных замен. Таблицы проекта не нужны.',
  '-- В каждой строке passed должно быть TRUE. Создание файла не подтверждает выполнение.',
  'BEGIN TRANSACTION READ ONLY;',
];
for (const test of selectedCases) {
  const f = test.filters, type = f.client_type, label = type === 'individual' ? 'income' : 'revenue';
  for (const kind of ['monthly','structure']) {
    const fields = kind === 'monthly' ? ['month','count','amount_mean',`${label}_mean`,'count_change_pct','amount_change_pct',`${label}_change_pct`] : ['month','dimension','category','count','share_pct','share_change_pp'];
    const resultTypes = fields.map(key=>['month','dimension','category'].includes(key)?'TEXT':key==='count'?'BIGINT':'NUMERIC');
    const ctes = [relation('applications',applicationColumns,test.rows,applicationColumns.map(inputType))];
    for (const table of ['professions','company_industries']) ctes.push(relation(table,['id','name','is_agricultural'],dictionaries[table],['INTEGER','TEXT','BOOLEAN']));
    ctes.push(`actual AS (\n${queries[type][kind]}\n)`);
    ctes.push(relation('expected',fields,test.expected[kind],resultTypes));
    const name = `stage24_${test.id.toLowerCase()}_${kind}`;
    const names = fields.join(', ');
    chunks.push(`-- ${test.id}: ${test.description}; ${kind}\nPREPARE ${name} (date, date, text, integer) AS\nWITH ${ctes.join(',\n')}\nSELECT ${quote(test.id + '/' + kind)} AS scenario,\n (SELECT COUNT(*) FROM actual) AS actual_rows,\n (SELECT COUNT(*) FROM expected) AS expected_rows,\n NOT EXISTS (\n   (SELECT ${names} FROM actual EXCEPT ALL SELECT ${names} FROM expected)\n   UNION ALL\n   (SELECT ${names} FROM expected EXCEPT ALL SELECT ${names} FROM actual)\n ) AS passed;`);
    chunks.push(`EXECUTE ${name} (${[f.date_from,f.date_to,f.region??null,type==='individual'?f.profession??null:f.company_industry??null].map(quote).join(', ')});\nDEALLOCATE ${name};`);
  }
}
chunks.push('ROLLBACK;');
const outputName = roundingOnly ? 'monthly-postgres-rounding.sql' : 'monthly-postgres.sql';
await fs.mkdir(path.join(projectRoot,'outputs'),{recursive:true});
await fs.writeFile(path.join(projectRoot,'outputs',outputName),chunks.join('\n\n')+'\n','utf8');
console.log(`Создан outputs/${outputName}: ${selectedCases.length} сценариев, ${selectedCases.length*2} проверок результатов.`);
console.log('Файл ещё нужно выполнить на PostgreSQL: все passed должны быть TRUE.');

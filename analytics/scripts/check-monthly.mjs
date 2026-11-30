// Локальная проверка логики. Только календарные выражения PostgreSQL адаптируются для SQLite.
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { openTestDatabase, projectRoot, parameters } from './lib/test-database.mjs';
import { cases } from './lib/monthly-cases.mjs';
import { sqliteCalendar } from './lib/sqlite-calendar.mjs';
const queries = {};
for (const type of ['individual','company']) {
  queries[type] = {};
  for (const [kind,suffix] of [['monthly','monthly'],['structure','monthly-structure']]) {
    queries[type][kind] = sqliteCalendar(await fs.readFile(path.join(projectRoot,`sql/${type}-${suffix}.sql`),'utf8'));
  }
}
const database = await openTestDatabase();
let scenarios=0, rowsChecked=0;
try {
  for (const test of cases.filter(c=>!c.postgresOnly)) {
    database.load(test.rows);
    for (const kind of ['monthly','structure']) {
      const actual = database.db.prepare(queries[test.filters.client_type][kind]).all(parameters(test.filters)).map(r=>({...r}));
      assert.deepEqual(actual,test.expected[kind],`${test.id}: ${kind}`);
      rowsChecked += actual.length;
    }
    const monthlyTotal = test.expected.monthly.reduce((sum,r)=>sum+r.count,0);
    const countQuery = await fs.readFile(path.join(projectRoot,`sql/${test.filters.client_type === 'individual' ? 'individual-counts' : 'company-count'}.sql`),'utf8');
    assert.equal(database.db.prepare(countQuery).get(parameters(test.filters)).count,monthlyTotal,`${test.id}: сумма по месяцам и этап 2.1`);
    scenarios++;
  }
} finally { database.close(); }
console.log(`Динамика: ${scenarios} локальных сценариев прошли; ${rowsChecked} строк месячных итогов и структуры.`);
console.log('Календарь SQL адаптирован для SQLite. Это не запуск PostgreSQL.');
console.log('M29–M30 (половина копейки) оставлены для PostgreSQL NUMERIC; локально не засчитаны.');

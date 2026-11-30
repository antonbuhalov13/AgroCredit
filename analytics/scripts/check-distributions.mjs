import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { openTestDatabase, fixtureRows, projectRoot, parameters } from './lib/test-database.mjs';
import { readCsv } from './lib/read-csv.mjs';

const testDb = await openTestDatabase();
let cases = 0, categoryChecks = 0;
try {
  const queries = {}, countQueries = {};
  for (const type of ['individual','company']) {
    queries[type] = testDb.db.prepare(await fs.readFile(path.join(projectRoot,`sql/${type}-distributions.sql`),'utf8'));
    countQueries[type] = testDb.db.prepare(await fs.readFile(path.join(projectRoot,`sql/${type === 'individual' ? 'individual-counts' : 'company-count'}.sql`),'utf8'));
  }
  function check(label, filters, selectedRows) {
    const type = filters.client_type ?? 'individual';
    const dimensions = ['region',type === 'individual' ? 'profession' : 'company_industry','purpose','product_type'];
    const actual = queries[type].all(parameters(filters)).map(row=>({...row,is_leading_purpose:row.is_leading_purpose===null ? null : Boolean(row.is_leading_purpose)}));
    assert.equal(countQueries[type].get(parameters(filters)).count,selectedRows.length,`${label}: общий отбор`);
    const expected = [];
    for (const dimension of dimensions) {
      const totals = new Map();
      for (const row of selectedRows) totals.set(String(row[dimension]),(totals.get(String(row[dimension])) ?? 0)+1);
      const max = Math.max(0,...totals.values());
      for (const [category,count] of totals) expected.push({dimension,category,count,share_pct:Math.round(count/selectedRows.length*1000)/10,is_leading_purpose:dimension==='purpose' ? count===max : null});
      assert.equal(actual.filter(row=>row.dimension===dimension).reduce((sum,row)=>sum+row.count,0),selectedRows.length,`${label}: сумма ${dimension}`);
    }
    const key = row => `${row.dimension}\u0000${row.category}`;
    const sort = (a,b)=>key(a)<key(b) ? -1 : key(a)>key(b) ? 1 : 0;
    assert.deepEqual(actual.sort(sort),expected.sort(sort),label);
    categoryChecks += expected.length;
    cases++;
    return actual;
  }
  const expected = JSON.parse(await fs.readFile(path.join(projectRoot,'data/control-expected.json'),'utf8'));
  const control = await fixtureRows('control_applications.csv');
  const omittedIds = {C05:[1001,1004],C08:[],C09:[],C13:[],C14:[]};
  testDb.load(control);
  for (const test of expected.cases) {
    const ids = test.expected.selected_ids ?? omittedIds[test.id];
    assert(Array.isArray(ids),`${test.id}: нужен независимый список ожидаемых ID`);
    const rows = control.filter(row=>ids.includes(Number(row.id)));
    assert.equal(rows.length,test.expected.count);
    const actual = check(test.id,test.filters,rows);
    // Дополнительно сверяем базовые распределения с вручную составленным эталоном.
    if (['C01','C02'].includes(test.id)) {
      const manual = expected.distributions[test.filters.client_type];
      for (const [dimension,counts] of Object.entries(manual)) {
        if (dimension === 'leading_purposes') {
          assert.deepEqual(actual.filter(r=>r.is_leading_purpose).map(r=>r.category).sort(),counts);
        } else assert.deepEqual(Object.fromEntries(actual.filter(r=>r.dimension===dimension).map(r=>[r.category,r.count])),counts);
      }
    }
  }
  const january = control.filter(r=>[1001,1002,1003].includes(Number(r.id)));
  const januaryResult = check('Один лидер цели',{date_to:'2026-01-31'},january);
  assert.deepEqual(januaryResult.filter(r=>r.is_leading_purpose).map(r=>r.category),['home_repair']);
  testDb.load([...control].reverse());
  check('Порядок загрузки не меняет распределение',{},control.filter(r=>Number(r.id)<=1006));
  check('Неаграрная сфера',{client_type:'company',company_industry:4},[]);
  check('Регион передаётся параметром',{region:"' OR 1=1 --"},[]);

  const demo = await fixtureRows('demo_applications.csv');
  const lookup = {};
  for (const name of ['professions','company_industries']) {
    const dictionary = await readCsv(path.join(projectRoot,`data/${name}.csv`),['id','name','is_agricultural']);
    lookup[name] = new Set(dictionary.filter(r=>r.is_agricultural==='true').map(r=>r.id));
  }
  testDb.load(demo);
  for (const type of ['individual','company']) {
    const group = demo.filter(r=>r.client_type===type && (type==='individual' ? lookup.professions.has(r.profession) : lookup.company_industries.has(r.company_industry)));
    check(`Демонстрационные ${type}`,{client_type:type,date_to:'2026-06-30'},group);
  }
  testDb.load([]);
  check('Пустая база: физлица',{},[]);
  check('Пустая база: компании',{client_type:'company'},[]);
  console.log(`Этап 2.3: ${cases} SQL-сценария, ${categoryChecks} строк категорий — без расхождений.`);
  console.log('Проверены доли, все лидеры при равенстве частот, фильтры и совпадение отбора с этапом 2.1.');
  console.log('Исходный SQL выполнен в SQLite в памяти. Проверка PostgreSQL и API ещё впереди.');
} finally { testDb.close(); }

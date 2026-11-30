import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { openTestDatabase, fixtureRows, projectRoot, parameters } from './lib/test-database.mjs';

const testDb = await openTestDatabase();
let cases = 0, comparisons = 0;
const precisionDifferences = [];
const individualFields = ['count','amount_mean','amount_median','term_mean','income_mean','income_median','amount_income_ratio_mean','ratio_excluded'];
const companyFields = ['count','amount_mean','amount_median','term_mean','revenue_mean','revenue_median'];
try {
  const queries = {};
  const counts = {};
  for (const type of ['individual','company']) {
    queries[type] = testDb.db.prepare(await fs.readFile(path.join(projectRoot,`sql/${type}-summary.sql`),'utf8'));
    counts[type] = testDb.db.prepare(await fs.readFile(path.join(projectRoot,`sql/${type === 'individual' ? 'individual-counts' : 'company-count'}.sql`),'utf8'));
  }
  function result(filters = {}) {
    return {...queries[filters.client_type ?? 'individual'].get(parameters(filters))};
  }
  function check(label, filters, expected) {
    const actual = result(filters);
    const type = filters.client_type ?? 'individual';
    assert.deepEqual(Object.keys(actual).sort(), [...(type==='individual' ? individualFields : companyFields)].sort(),`${label}: поля результата`);
    for (const [key,value] of Object.entries(expected)) {
      assert.deepEqual(actual[key], value, `${label}: ${key}`);
      comparisons++;
    }
    assert.equal(actual.count, counts[type].get(parameters(filters)).count,`${label}: отбор должен совпадать с этапом 2.1`);
    cases++;
    return actual;
  }
  const control = await fixtureRows('control_applications.csv');
  const expectations = JSON.parse(await fs.readFile(path.join(projectRoot,'data/control-expected.json'),'utf8'));
  testDb.load(control);
  for (const test of expectations.cases) {
    const fields = test.filters.client_type === 'individual' ? individualFields : companyFields;
    check(test.id,test.filters,Object.fromEntries(Object.entries(test.expected).filter(([key])=>fields.includes(key))));
  }
  const baseline = result();
  testDb.load([...control].reverse());
  check('Порядок загрузки не меняет медиану',{},baseline);
  const person = (id,amount,income,term=12) => ({...control[0],id,loan_amount:amount,income,loan_term:term});
  const company = (id,amount,revenue,term=12) => ({...control[8],id,loan_amount:amount,company_revenue:revenue,loan_term:term});

  testDb.load([person(5001,100,10),person(5002,90,30)]);
  check('Среднее отношений отличается от отношения средних',{}, {count:2,amount_mean:95,amount_median:95,income_mean:20,income_median:20,amount_income_ratio_mean:6.5,ratio_excluded:0});
  testDb.load([person(5001,100,10),person(5002,900,0)]);
  check('Нулевой доход исключается только из коэффициента',{}, {count:2,amount_mean:500,amount_median:500,income_mean:5,income_median:5,amount_income_ratio_mean:10,ratio_excluded:1});
  testDb.load([person(5001,100,0),person(5002,900,0)]);
  check('Все доходы нулевые',{}, {income_mean:0,income_median:0,amount_income_ratio_mean:null,ratio_excluded:2});

  // Не подменяем точный эталон PostgreSQL результатом SQLite.
  // Эти два сценария диагностические: различия сохраняются и не считаются успехом.
  const roundingCases = JSON.parse(await fs.readFile(path.join(projectRoot,'data/summary-rounding-cases.json'),'utf8'));
  for (const test of roundingCases.cases) {
    const template = test.client_type === 'individual' ? control[0] : control[8];
    testDb.load(test.rows.map(row=>({...template,...row})));
    const actual = result({client_type:test.client_type});
    for (const [key,value] of Object.entries(test.expected)) {
      if (actual[key] !== value) {
        assert(['amount_mean','amount_median'].includes(key) && Math.abs(actual[key]-value) <= 0.010000001,
          `${test.id}: неожиданное отличие, не объясняемое известной границей округления: ${key}`);
        precisionDifferences.push({scenario:test.id,field:key,expected_postgres:value,actual_sqlite:actual[key]});
      }
    }
    // Дискретные величины и отбор обязаны совпадать независимо от округления.
    assert.equal(actual.count,test.expected.count);
    if (test.client_type === 'individual') assert.equal(actual.ratio_excluded,test.expected.ratio_excluded);
  }
  testDb.load([person(5001,10,100),person(5002,10,300),person(5003,30,200),person(5004,50,400)]);
  check('Повторяющиеся суммы и отдельная сортировка дохода',{}, {count:4,amount_mean:25,amount_median:20,income_mean:250,income_median:250});
  testDb.load([person(5001,1000000,10),person(5002,10,10),person(5003,20,10)]);
  check('Допустимое крайнее значение не удаляется',{}, {count:3,amount_mean:333343.33,amount_median:20,income_mean:10,income_median:10});
  testDb.load([person(5001,123.45,10,7)]);
  check('Одна дробная сумма',{}, {count:1,amount_mean:123.45,amount_median:123.45,term_mean:7,amount_income_ratio_mean:12.35,ratio_excluded:0});
  testDb.load([person(5001,1,3,1),person(5002,1,6,2)]);
  check('Промежуточные отношения не округляются',{}, {term_mean:1.5,amount_income_ratio_mean:0.25});

  const demo = await fixtureRows('demo_applications.csv');
  testDb.load(demo);
  check('Демонстрационная группа физлиц',{date_to:'2026-06-30'}, {count:180,ratio_excluded:6});
  check('Демонстрационная группа компаний',{client_type:'company',date_to:'2026-06-30'}, {count:54});
  check('Неаграрная сфера',{client_type:'company',date_to:'2026-06-30',company_industry:4}, {count:0,amount_mean:null,amount_median:null,term_mean:null,revenue_mean:null,revenue_median:null});
  const emptyPerson = {count:0,amount_mean:null,amount_median:null,term_mean:null,income_mean:null,income_median:null,amount_income_ratio_mean:null,ratio_excluded:0};
  check('Текст региона не исполняется как SQL',{region:"' OR 1=1 --"},emptyPerson);
  testDb.load([]);
  check('Пустая база: физлица',{},emptyPerson);
  check('Пустая база: компании',{client_type:'company'}, {count:0,amount_mean:null,amount_median:null,term_mean:null,revenue_mean:null,revenue_median:null});
  console.log(`Этап 2.2: ${cases} SQL-сценариев, ${comparisons} сравнений значений — без расхождений.`);
  console.log('Каждый сценарий также сверяет количество выбранных заявок с запросами этапа 2.1.');
  console.log(`Отдельно 2 сценария точного округления НЕ подтверждены PostgreSQL; найдено отличий SQLite: ${precisionDifferences.length}.`);
  for (const difference of precisionDifferences) console.log(JSON.stringify(difference));
  console.log('Исходный SQL выполнен в SQLite в памяти. Результат не означает полное прохождение этапа на PostgreSQL.');
} finally { testDb.close(); }

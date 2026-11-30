import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { getAnalytics, publicError, jsonNumber } from '../analytics/service.mjs';
import { normalizeFilters, partialMonths } from '../analytics/filters.mjs';
import { fixturePool } from './lib/analytics-fixture.mjs';
import { fixtureRows, projectRoot } from './lib/test-database.mjs';
import { cases as monthlyCases } from './lib/monthly-cases.mjs';

const control = await fixtureRows('control_applications.csv');
const manual = JSON.parse(await fs.readFile(path.join(projectRoot,'data/control-expected.json'),'utf8'));
const base = {client_type:'individual',date_from:'2026-01-01',date_to:'2026-03-31'};
let responses=0, invalid=0, failures=0;
// 25 допустимых сценариев 2.4; неизвестные фильтры и обратные даты теперь отвергает API.
for (const test of monthlyCases.filter(c=>!c.postgresOnly && !['M18','M19','M27'].includes(c.id))) {
  const fixture = await fixturePool(test.rows);
  try {
    const actual=await getAnalytics(fixture.pool,test.filters);
    assert.deepEqual(actual.monthly,test.expected.monthly,test.id);
    assert.deepEqual(actual.monthly_structure,test.expected.structure,test.id);
    const expected=manual.cases.find(c=>c.id===test.id)?.expected;
    for (const [key,value] of Object.entries(expected??{})) if (key !== 'selected_ids') assert.equal(actual.metrics[key],value,`${test.id}: ${key}`);
    for (const dimension of ['region',test.filters.client_type==='individual'?'profession':'company_industry','purpose','product_type']) {
      assert.equal(actual.distributions.filter(r=>r.dimension===dimension).reduce((sum,r)=>sum+r.count,0),actual.metrics.count);
    }
    assert.deepEqual(fixture.releases,[false]);
    assert.equal(fixture.connects,1);
    assert.equal(fixture.calls[0].text,'BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    assert.equal(fixture.calls.at(-1).text,'COMMIT');
    assert.equal(fixture.calls.length,7);
    for (const call of fixture.calls.slice(1,-1)) assert.deepEqual(call.values,[test.filters.date_from,test.filters.date_to,test.filters.region??null,(test.filters.client_type==='individual'?test.filters.profession:test.filters.company_industry)??null]);
    assert.deepEqual(JSON.parse(JSON.stringify(actual)),actual);
    assert.doesNotMatch(JSON.stringify(actual),/workplace|СИНТЕТИКА|"selected_ids"/);
    responses++;
  } finally { fixture.close(); }
}
const badInputs = [null,[],{}, {...base,client_type:'all'}, {...base,date_from:'2026-02-29'}, {...base,date_from:'2026-04-31'}, {...base,date_from:'2026-1-01'}, {...base,date_from:'2026-01-01T00:00:00Z'}, {...base,date_from:'0000-01-01'}, {...base,date_from:'2026-04-01'}, {...base,date_to:'2036-01-01'}, {...base,region:''}, {...base,region:"' OR 1=1 --"}, {...base,profession:'1'}, {...base,profession:999}, {...base,profession:0}, {...base,profession:1.5}, {...base,company_industry:1}, {...base,client_type:'company',profession:1}, {...base,client_type:'company',company_industry:99}, {...base,purpose:'home_repair'}, {...base,limit:5}];
for (const input of badInputs) {
  let connected=false;
  await assert.rejects(getAnalytics({connect(){connected=true;}},input),error=>{
    const result=publicError(error);
    assert.equal(result.status,400);
    assert.equal(result.body.error.code,'INVALID_FILTER');
    assert.doesNotMatch(JSON.stringify(result),/OR 1=1/);
    return true;
  });
  assert.equal(connected,false);
  invalid++;
}
assert.deepEqual(partialMonths(normalizeFilters({...base,date_from:'2026-01-31',date_to:'2026-02-01'})),['2026-01','2026-02']);
assert.deepEqual(partialMonths(normalizeFilters({...base,date_from:'2024-02-01',date_to:'2024-02-29'})),[]);
assert.deepEqual(partialMonths(normalizeFilters({...base,date_from:'2026-01-10',date_to:'2026-01-15'})),['2026-01']);
assert.equal(normalizeFilters({...base,date_to:'2035-12-31'}).date_to,'2035-12-31');
for (const option of [
  {connectError:true}, {beginError:true}, {failSelect:3}, {commitError:true}, {failSelect:2,rollbackError:true},
  {mutate(rows,n){if(n===2)rows[0].count='999';}},
  {mutate(rows,n){if(n===2)rows[0].amount_mean='9007199254740993.01';}},
]) {
  const fixture=await fixturePool(control,option);
  try {
    await assert.rejects(getAnalytics(fixture.pool,base),error=>{
      assert.ok([500,503].includes(publicError(error).status));
      assert.doesNotMatch(JSON.stringify(publicError(error)),/secret|private|query|stack|cause/);
      return true;
    });
    if(option.connectError) assert.deepEqual(fixture.releases,[]);
    else assert.deepEqual(fixture.releases,[Boolean(option.beginError||option.rollbackError)]);
    if(!option.connectError&&!option.beginError) assert.equal(fixture.calls.at(-1).text,'ROLLBACK');
    failures++;
  } finally { fixture.close(); }
}
for(const [input,expected] of [['0.00',0],['1.01',1.01],['-33.3',-33.3],['1e-7',0.0000001],['1000000.00',1000000]]) assert.equal(jsonNumber(input),expected);
assert.equal(jsonNumber(null,{nullable:true}),null);
for(const value of ['', 'NaN','Infinity','9007199254740993','0.10000000000000001',undefined]) assert.throws(()=>jsonNumber(value));
assert.throws(()=>jsonNumber('1.1',{integer:true}));
assert.throws(()=>jsonNumber('-1',{integer:true}));
assert.throws(()=>jsonNumber(null));
assert.deepEqual(publicError(new Error('secret')), {status:500,body:{error:{code:'INTERNAL_ERROR',message:'Не удалось обработать запрос.'}}});
// Посторонние поля результата драйвера не должны попасть в ответ.
const fixture=await fixturePool(control,{mutate(rows,n){if(n===2) rows[0].workplace='private';}});
try { assert.doesNotMatch(JSON.stringify(await getAnalytics(fixture.pool,base)),/private|workplace/); } finally {fixture.close();}
console.log(`Интеграция: ${responses} полных ответов, ${invalid} отклонённых запросов, ${failures} сценариев сбоя — без расхождений.`);
console.log('Дополнительно: числа/null, неполные месяцы, защита от лишних полей и утечки текста ошибок.');
console.log('Это тестовый пул + SQLite. PostgreSQL, изоляция при конкурентном импорте и HTTP ещё требуют проверки с командой.');

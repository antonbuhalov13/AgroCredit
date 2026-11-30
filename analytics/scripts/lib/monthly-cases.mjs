// Независимый эталон: календарь в JS, деньги в целых копейках (BigInt).
// SQL не используется для получения ожидаемых результатов.
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fixtureRows, projectRoot } from './test-database.mjs';
import { readCsv } from './read-csv.mjs';

export const dictionaries = {};
for (const name of ['professions','company_industries']) {
  dictionaries[name] = await readCsv(path.join(projectRoot, `data/${name}.csv`), ['id','name','is_agricultural']);
}
const control = await fixtureRows('control_applications.csv');
const demo = await fixtureRows('demo_applications.csv');
const manual = JSON.parse(await fs.readFile(path.join(projectRoot,'data/control-expected.json'),'utf8'));
export const filters = input => ({client_type:'individual', date_from:'2026-01-01',date_to:'2026-03-31',...input});
export function rounded(numerator, denominator, places) {
  if (denominator === 0n) return null;
  const negative = (numerator < 0n) !== (denominator < 0n);
  const n = (numerator < 0n ? -numerator : numerator) * 10n ** BigInt(places);
  const d = denominator < 0n ? -denominator : denominator;
  const units = n / d + (2n * (n % d) >= d ? 1n : 0n);
  return Number(negative ? -units : units) / 10 ** places;
}
function cents(text) {
  assert.match(String(text), /^\d+(?:\.\d{1,2})?$/);
  const [whole, fraction = ''] = String(text).split('.');
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2,'0'));
}
export function expectedMonthly(rows, input) {
  const f = filters(input), individual = f.client_type === 'individual';
  const category = individual ? 'profession' : 'company_industry';
  const financial = individual ? 'income' : 'company_revenue';
  const label = individual ? 'income' : 'revenue';
  const allAgricultural = dictionaries[individual ? 'professions' : 'company_industries'].filter(d=>d.is_agricultural === 'true');
  const ids = new Set(allAgricultural.map(d=>String(d.id)));
  const categories = allAgricultural.filter(d=>f[category] == null || Number(d.id) === Number(f[category]));
  const selected = rows.filter(r=>r.client_type === f.client_type && ids.has(String(r[category])) && r.created_at >= f.date_from && r.created_at <= f.date_to && (f.region == null || r.region === f.region) && (f[category] == null || Number(r[category]) === Number(f[category])));
  const months = [];
  let [year, month] = f.date_from.slice(0,7).split('-').map(Number);
  while (f.date_from <= f.date_to) {
    const key = `${year}-${String(month).padStart(2,'0')}`;
    if (key > f.date_to.slice(0,7)) break;
    months.push(key);
    if (++month === 13) { month = 1; year++; }
  }
  const result = [], structure = [];
  let previous = null;
  for (const month of months) {
    const group = selected.filter(r=>r.created_at.startsWith(month));
    const n = BigInt(group.length);
    const amount = group.reduce((sum,r)=>sum+cents(r.loan_amount),0n);
    const finance = group.reduce((sum,r)=>sum+cents(r[financial]),0n);
    const changeMean = key => previous && n > 0n && previous.n > 0n && previous[key] > 0n ? rounded(100n * ( (key === 'amount' ? amount : finance) * previous.n - previous[key] * n), n * previous[key], 1) : null;
    result.push({month,count:Number(n),amount_mean:rounded(amount,100n*n,2),[`${label}_mean`]:rounded(finance,100n*n,2),count_change_pct:previous ? rounded(100n*(n-previous.n),previous.n,1) : null,amount_change_pct:changeMean('amount'),[`${label}_change_pct`]:changeMean('finance')});
    const counts = new Map();
    for (const d of categories) {
      const count = BigInt(group.filter(r=>String(r[category]) === String(d.id)).length);
      counts.set(String(d.id),count);
      structure.push({month,dimension:category,category:String(d.id),count:Number(count),share_pct:rounded(100n*count,n,1),share_change_pp:previous ? rounded(100n*(count*previous.n-previous.counts.get(String(d.id))*n),n*previous.n,1) : null});
    }
    previous = {n,amount,finance,counts};
  }
  return {monthly:result,structure};
}
export const cases = manual.cases.map(c=>({id:c.id,description:c.description,filters:filters(c.filters),rows:control}));
function add(id,description,extra={},rows=control) { cases.push({id,description,filters:filters(extra),rows}); }
add('M15','Нулевая база количества',{profession:4});
add('M16','Нулевая база выручки',{client_type:'company',company_industry:3,date_from:'2026-02-01'});
add('M17','Неаграрная сфера',{client_type:'company',company_industry:4});
add('M18','Неизвестная категория',{profession:999});
add('M19','Строка SQL в параметре региона',{region:"' OR 1=1 --"});
add('M20','Демо физлиц',{date_to:'2026-06-30'},demo);
add('M21','Демо компаний',{client_type:'company',date_to:'2026-06-30'},demo);
add('M22','Порядок ввода не влияет',{},[...control].reverse());
add('M23','Пустой месяц между двумя непустыми',{},[control[0],{...control[3],created_at:'2026-03-01'}]);
add('M24','Переход года и високосный февраль',{date_from:'2023-12-31',date_to:'2024-03-01'},['2023-12-31','2024-01-01','2024-02-29','2024-03-01','2024-03-02'].map((date,i)=>({...control[0],id:7000+i,created_at:date})));
add('M25','Один день с заявкой',{date_from:'2026-01-31',date_to:'2026-01-31'});
add('M26','Совершенно пустая база',{},[]);
add('M27','Обратные даты дают пустой результат, API должен отклонить',{date_from:'2026-03-01',date_to:'2026-01-01'});
add('M28','Изменение до округления средних',{date_to:'2026-02-28'},['1.00','1.00','1.01','1.00','1.01','1.01'].map((amount,i)=>({...control[0],id:8000+i,loan_amount:amount,created_at:i<3?'2026-01-01':'2026-02-01'})));
// Границы половины копейки проверяются только на PostgreSQL NUMERIC.
for (const [type,template] of [['individual',control[0]],['company',control[8]]]) {
  add(type === 'individual' ? 'M29' : 'M30','Точное округление половины копейки',{client_type:type,date_to:'2026-01-31'},['1.00','1.01'].map((amount,i)=>({...template,id:9000+i,loan_amount:amount})));
  cases.at(-1).postgresOnly = true;
}
for (const test of cases) test.expected = expectedMonthly(test.rows,test.filters);
assert.deepEqual(cases[0].expected.monthly,manual.monthly.individual);
assert.deepEqual(cases[1].expected.monthly,manual.monthly.company);
assert.equal(cases.find(c=>c.id==='M28').expected.monthly[1].amount_change_pct,0.3);
const companyFebruary = cases[1].expected.structure.filter(r=>r.month==='2026-02');
assert.deepEqual(companyFebruary.map(r=>r.share_change_pp),[0,-50,50]);
assert.equal(cases[0].expected.structure.find(r=>r.month==='2026-02' && r.category==='2').share_change_pp,-33.3);

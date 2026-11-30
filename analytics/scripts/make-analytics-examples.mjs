// Только синтетические примеры для интерфейса. Это не ответы запущенного HTTP API.
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { getAnalytics, publicError } from '../analytics/service.mjs';
import { fixturePool } from './lib/analytics-fixture.mjs';
import { fixtureRows, projectRoot } from './lib/test-database.mjs';

const base={client_type:'individual',date_from:'2026-01-01',date_to:'2026-03-31'};
const scenarios=[
  ['individual','Все аграрные физлица',base],
  ['company','Все сельхозпредприятия',{...base,client_type:'company'}],
  ['empty-individual','Пустой месяц физлиц',{...base,date_from:'2026-04-01',date_to:'2026-04-30'}],
  ['empty-company','Пустой месяц компаний',{...base,client_type:'company',date_from:'2026-04-01',date_to:'2026-04-30'}],
  ['profession-individual','Агрономы: аграрная доля 25%, доля профессии 100%',{...base,profession:1}],
  ['partial-individual','Два неполных месяца',{...base,date_from:'2026-01-31',date_to:'2026-02-01'}],
  ['zero-base-company','Нулевая база выручки',{...base,client_type:'company',company_industry:3,date_from:'2026-02-01'}],
];
const directory=path.join(projectRoot,'examples/analytics');
const check=process.argv.includes('--check');
if (!check) await fs.mkdir(directory,{recursive:true});
async function save(name,value) {
  const text=JSON.stringify(value,null,2)+'\n';
  if (check) assert.equal(await fs.readFile(path.join(directory,name),'utf8'),text,`Изменился пример ${name}`);
  else await fs.writeFile(path.join(directory,name),text,'utf8');
}
const fixture=await fixturePool(await fixtureRows('control_applications.csv'));
try {
  for(const [name,,request] of scenarios) await save(`${name}.json`,await getAnalytics(fixture.pool,request));
  try { await getAnalytics(fixture.pool,{...base,date_from:'2026-02-30'}); throw new Error('Ошибка даты не обнаружена'); }
  catch(error) {
    const result=publicError(error);
    assert.equal(result.status,400);
    await save('invalid-filter.json',result.body);
  }
  await save('requests.json',{
    contract_version:'analytics-0.1-draft',
    provenance:'Синтетические 14 контрольных заявок; локальный тестовый пул SQLite с адаптацией календаря. Это не результат PostgreSQL или HTTP.',
    proposed_endpoint:'POST /api/analytics',
    cases:[...scenarios.map(([name,description,request])=>({description,request,status:200,response_file:`${name}.json`})),{description:'Несуществующая дата',request:{...base,date_from:'2026-02-30'},status:400,response_file:'invalid-filter.json'}],
  });
} finally {fixture.close();}
console.log(check?'Проверено: 7 успешных примеров, 1 ошибка и список запросов воспроизводятся побайтно.':'Создано: 7 успешных примеров, 1 ошибка и список запросов в examples/analytics.');

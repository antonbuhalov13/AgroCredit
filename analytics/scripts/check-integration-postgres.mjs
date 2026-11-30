// Только для отдельной тестовой БД с 14 контрольными заявками. Ничего не меняет в таблицах.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { getAnalytics } from '../analytics/service.mjs';
import { projectRoot } from './lib/test-database.mjs';
import { cases } from './lib/monthly-cases.mjs';
import resolveBackendRequire from './lib/backend-paths.cjs';

if (!process.argv.includes('--control-database') || !process.env.PGDATABASE) {
  console.error('Для проверки подготовьте отдельную тестовую БД с контрольным набором, задайте PGDATABASE и передайте --control-database. См. docs/integration.md.');
  process.exitCode=1;
} else {
  let pool;
  let stage='загрузка драйвера pg';
  try {
    // pg устанавливает Егор в серверном проекте; библиотека не нужна для локальных тестов.
    const pg=resolveBackendRequire()('pg');
    stage='подключение и состав контрольной базы';
    pool=new pg.Pool({max:1,connectionTimeoutMillis:5000,statement_timeout:10000});
    const probe=await pool.query('SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE id BETWEEN 1001 AND 1014) AS control FROM applications');
    assert.equal(Number(probe.rows[0].total),14);
    assert.equal(Number(probe.rows[0].control),14);
    const manual=JSON.parse(await fs.readFile(path.join(projectRoot,'data/control-expected.json'),'utf8'));
    for(const test of cases.filter(c=>c.id.startsWith('C'))) {
      stage=test.id;
      const actual=await getAnalytics(pool,test.filters);
      for(const [key,value] of Object.entries(manual.cases.find(c=>c.id===test.id).expected)) if(key!=='selected_ids') assert.equal(actual.metrics[key],value,`${test.id}/${key}`);
      assert.deepEqual(actual.monthly,test.expected.monthly,test.id);
      assert.deepEqual(actual.monthly_structure,test.expected.structure,test.id);
      for(const dimension of ['region',test.filters.client_type==='individual'?'profession':'company_industry','purpose','product_type']) assert.equal(actual.distributions.filter(r=>r.dimension===dimension).reduce((sum,r)=>sum+r.count,0),actual.metrics.count);
      console.log(`${test.id}: passed`);
    }
    console.log('14 контрольных ответов модуля прошли на PostgreSQL. HTTP, конкурентный импорт и округление R01/R02/M29/M30 проверяются отдельно.');
  } catch(error) {
    // Не печатаем ошибку драйвера: она может содержать адрес подключения и данные.
    console.error(`Проверка PostgreSQL не завершена. Этап: ${stage}. Проверьте наличие pg, подключение, схему и контрольные данные; подробности разбирайте локально без публикации секретов.`);
    process.exitCode=1;
  } finally {if(pool) await pool.end();}
}

// Модуль подключения к PostgreSQL через переданный пул с connect()/query()/release().
// Не запускает HTTP-сервер, не подключается к сети при импорте.
import fs from 'node:fs/promises';
import { AnalyticsError, normalizeFilters, sqlParameters, partialMonths } from './filters.mjs';

export const CONTRACT_VERSION = 'analytics-0.1-draft';
const files = type => [type === 'individual' ? 'individual-counts' : 'company-count',`${type}-summary`,`${type}-distributions`,`${type}-monthly`,`${type}-monthly-structure`];
const queries = {};
for (const type of ['individual','company']) queries[type] = await Promise.all(files(type).map(name=>fs.readFile(new URL(`../sql/${name}.sql`,import.meta.url),'utf8')));
function badResult(code='INVALID_ANALYTICS_RESULT') { throw new AnalyticsError(code,'Не удалось подготовить корректный результат аналитики.'); }

// Сравнение десятичного значения до и после JSON-преобразования.
// Не вычисляем статистику заново в Number и не меняем парсеры pg глобально.
function decimalKey(text) {
  const match = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(text);
  if (!match) badResult();
  let digits = (match[2]+(match[3]??'')).replace(/^0+/,'');
  if (!digits) return '0';
  let exponent = Number(match[4]??0)-(match[3]?.length??0);
  while (digits.endsWith('0')) { digits=digits.slice(0,-1); exponent++; }
  return `${match[1]}${digits}e${exponent}`;
}
export function jsonNumber(value, {nullable=false, integer=false}={}) {
  if (value === null) { if (nullable) return null; badResult(); }
  if (!['number','string','bigint'].includes(typeof value) || String(value).length > 1024) badResult();
  const n = Number(value);
  if (!Number.isFinite(n) || (integer && (!Number.isSafeInteger(n) || n < 0))) badResult('UNREPRESENTABLE_NUMBER');
  if (decimalKey(String(value)) !== decimalKey(String(n))) badResult('UNREPRESENTABLE_NUMBER');
  return Object.is(n,-0) ? 0 : n;
}
function selectNumbers(row, required, nullable=[]) {
  if (!row || typeof row !== 'object') badResult();
  return Object.fromEntries([...required,...nullable].map(key=>[key,jsonNumber(row[key],{nullable:nullable.includes(key),integer:['count','all_individual_count','ratio_excluded'].includes(key)})]));
}
function one(rows) { if (!Array.isArray(rows) || rows.length !== 1) badResult(); return rows[0]; }
function string(value) { if (typeof value !== 'string') badResult(); return value; }
function bool(value) { if (value === null || typeof value === 'boolean') return value; badResult(); }
function assemble(f, results) {
  if (results.some(r=>!Array.isArray(r?.rows))) badResult();
  const individual = f.client_type === 'individual', label = individual ? 'income' : 'revenue';
  const counts = selectNumbers(one(results[0].rows),individual?['count','all_individual_count']:['count'],individual?['agricultural_share_pct']:[]);
  const summary = selectNumbers(one(results[1].rows),individual?['count','ratio_excluded']:['count'],['amount_mean','amount_median','term_mean',`${label}_mean`,`${label}_median`,...(individual?['amount_income_ratio_mean']:[])]);
  if (counts.count !== summary.count) badResult();
  const distributions = results[2].rows.map(r=>({dimension:string(r.dimension),category:string(r.category),...selectNumbers(r,['count'],['share_pct']),is_leading_purpose:bool(r.is_leading_purpose)}));
  const monthly = results[3].rows.map(r=>({month:string(r.month),...selectNumbers(r,['count'],['amount_mean',`${label}_mean`,'count_change_pct','amount_change_pct',`${label}_change_pct`])}));
  const monthly_structure = results[4].rows.map(r=>({month:string(r.month),dimension:string(r.dimension),category:string(r.category),...selectNumbers(r,['count'],['share_pct','share_change_pp'])}));
  if (monthly.reduce((sum,r)=>sum+r.count,0) !== counts.count) badResult();
  return {
    contract_version:CONTRACT_VERSION,
    filters:f,
    metrics:{...counts,...summary},
    distributions,monthly,monthly_structure,
    meta:{unit_of_analysis:'application',timezone:'Europe/Moscow',money_unit:'RUB',financial_period:individual?'month':'year',change_unit:'percent',structure_change_unit:'percentage_point',partial_months:partialMonths(f),comparison:'previous_calendar_month_within_filter'},
  };
}

export async function getAnalytics(pool, input) {
  const f = normalizeFilters(input); // До обращения к БД; значения из формы не подставляются в SQL.
  let client, begun=false, destroy=false;
  try {
    client = await pool.connect();
    await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    begun=true;
    const results=[];
    for (const sql of queries[f.client_type]) results.push(await client.query(sql,sqlParameters(f)));
    const response=assemble(f,results);
    await client.query('COMMIT');
    begun=false;
    return response;
  } catch (error) {
    if (client && begun) {
      try { await client.query('ROLLBACK'); } catch { destroy=true; }
    } else if (client) destroy=true;
    if (error instanceof AnalyticsError) throw error;
    throw new AnalyticsError('ANALYTICS_FAILED','Не удалось получить аналитику. Повторите запрос позже.',503,undefined,{cause:error});
  } finally { if (client) client.release(destroy); }
}

// В HTTP передаётся только этот объект, не stack/cause/сырой ответ драйвера.
export function publicError(error) {
  if (!(error instanceof AnalyticsError)) return {status:500,body:{error:{code:'INTERNAL_ERROR',message:'Не удалось обработать запрос.'}}};
  return {status:error.status,body:{error:{code:error.code,message:error.message,...(error.field?{field:error.field}:{})}}};
}

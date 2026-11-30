import fs from 'node:fs/promises';
import { readCsv } from '../scripts/lib/read-csv.mjs';

const reference = JSON.parse(await fs.readFile(new URL('../data/reference-values.json',import.meta.url),'utf8'));
const ids = {};
for (const [field,file] of [['profession','professions'],['company_industry','company_industries']]) {
  ids[field] = new Set((await readCsv(new URL(`../data/${file}.csv`,import.meta.url),['id','name','is_agricultural'])).map(r=>Number(r.id)));
}
export class AnalyticsError extends Error {
  constructor(code, message, status = 500, field, options) {
    super(message, options);
    this.code = code;
    this.status = status;
    this.field = field;
  }
}
const invalid = field => { throw new AnalyticsError('INVALID_FILTER','Проверьте значение фильтра.',400,field); };
function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === value;
}
export const MAX_MONTHS = 120;
export function normalizeFilters(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) invalid('filters');
  const allowed = ['client_type','date_from','date_to','region','profession','company_industry'];
  if (Object.keys(input).some(key=>!allowed.includes(key))) invalid('filters');
  if (!['individual','company'].includes(input.client_type)) invalid('client_type');
  for (const field of ['date_from','date_to']) if (!validDate(input[field])) invalid(field);
  if (input.date_from > input.date_to) invalid('date_to');
  const monthIndex = date => Number(date.slice(0,4))*12+Number(date.slice(5,7));
  if (monthIndex(input.date_to)-monthIndex(input.date_from)+1 > MAX_MONTHS) invalid('date_to');
  if (input.region != null && !reference.regions.includes(input.region)) invalid('region');
  const own = input.client_type === 'individual' ? 'profession' : 'company_industry';
  const other = own === 'profession' ? 'company_industry' : 'profession';
  if (input[other] != null) invalid(other);
  if (input[own] != null && (!Number.isSafeInteger(input[own]) || !ids[own].has(input[own]))) invalid(own);
  return Object.freeze({client_type:input.client_type,date_from:input.date_from,date_to:input.date_to,region:input.region??null,profession:input.profession??null,company_industry:input.company_industry??null});
}
export function sqlParameters(f) {
  return [f.date_from,f.date_to,f.region,f.client_type === 'individual' ? f.profession : f.company_industry];
}
export function partialMonths(f) {
  const result = new Set();
  if (!f.date_from.endsWith('-01')) result.add(f.date_from.slice(0,7));
  const end = new Date(`${f.date_to}T00:00:00.000Z`);
  end.setUTCDate(end.getUTCDate()+1);
  if (end.getUTCDate() !== 1) result.add(f.date_to.slice(0,7));
  return [...result];
}

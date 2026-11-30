// Вспомогательная база только в памяти процесса. Рабочая БД не используется.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCsv } from './read-csv.mjs';
import { columns } from '../generate-demo-data.mjs';

export const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export async function fixtureRows(name) {
  return readCsv(path.join(projectRoot, 'data', name), columns);
}
export async function openTestDatabase() {
  let DatabaseSync;
  try { ({ DatabaseSync } = await import('node:sqlite')); }
  catch { throw new Error('Для локальных SQL-проверок нужен Node.js с node:sqlite; проверено на Node.js 24.'); }
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`
      PRAGMA foreign_keys = ON;
      CREATE TABLE professions (id INTEGER PRIMARY KEY, name TEXT NOT NULL, is_agricultural INTEGER NOT NULL CHECK(is_agricultural IN (0,1)));
      CREATE TABLE company_industries (id INTEGER PRIMARY KEY, name TEXT NOT NULL, is_agricultural INTEGER NOT NULL CHECK(is_agricultural IN (0,1)));
      CREATE TABLE applications (
        id INTEGER PRIMARY KEY, client_type TEXT NOT NULL, product_type TEXT NOT NULL,
        region TEXT NOT NULL, profession INTEGER REFERENCES professions(id), workplace TEXT,
        income NUMERIC, company_industry INTEGER REFERENCES company_industries(id), company_size TEXT,
        company_revenue NUMERIC, loan_amount NUMERIC NOT NULL, loan_term INTEGER NOT NULL,
        purpose TEXT NOT NULL, created_at TEXT NOT NULL, profession_details TEXT, profession_classification TEXT,
        company_industry_details TEXT, company_industry_classification TEXT
      );
    `);
    for (const table of ['professions', 'company_industries']) {
      const records = await readCsv(path.join(projectRoot, 'data', `${table}.csv`), ['id','name','is_agricultural']);
      const insert = db.prepare(`INSERT INTO ${table} VALUES (?, ?, ?)`);
      for (const row of records) insert.run(Number(row.id), row.name, row.is_agricultural === 'true' ? 1 : 0);
    }
    const storedColumns = [...columns, 'profession_details', 'profession_classification', 'company_industry_details', 'company_industry_classification'];
    const insert = db.prepare(`INSERT INTO applications (${storedColumns.join(',')}) VALUES (${storedColumns.map(()=>'?').join(',')})`);
    const numeric = new Set(['id','profession','income','company_industry','company_revenue','loan_amount','loan_term']);
    return {
      db,
      load(rows) {
        db.exec('DELETE FROM applications');
        for (const row of rows) insert.run(...storedColumns.map(key=>row[key] === '' || row[key] == null ? null : numeric.has(key) ? Number(row[key]) : row[key]));
      },
      close: () => db.close(),
    };
  } catch (error) { db.close(); throw error; }
}
export function parameters(filters = {}) {
  const f = { client_type:'individual', date_from:'2026-01-01', date_to:'2026-03-31', ...filters };
  return {'$1':f.date_from, '$2':f.date_to, '$3':f.region ?? null, '$4':f.client_type === 'individual' ? f.profession ?? null : f.company_industry ?? null};
}

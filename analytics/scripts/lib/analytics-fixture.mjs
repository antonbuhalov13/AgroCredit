// Тестовый заменитель pg. SQL исполняется в SQLite; изоляция PostgreSQL не эмулируется.
import { openTestDatabase } from './test-database.mjs';
import { sqliteCalendar } from './sqlite-calendar.mjs';
export async function fixturePool(rows, options={}) {
  const database = await openTestDatabase();
  database.load(rows);
  const calls=[], releases=[];
  let connects=0, selects=0;
  const pool = {
    async connect() {
      connects++;
      if (options.connectError) throw new Error('secret connection details');
      return {
        async query(text,values) {
          calls.push({text,values});
          if (text.startsWith('BEGIN')) { if (options.beginError) throw new Error('begin'); return {rows:[]}; }
          if (text === 'ROLLBACK') { if (options.rollbackError) throw new Error('rollback'); return {rows:[]}; }
          if (text === 'COMMIT') { if (options.commitError) throw new Error('commit'); return {rows:[]}; }
          selects++;
          if (options.failSelect === selects) throw new Error('secret query with private values');
          const sql = text.includes('WITH RECURSIVE months') ? sqliteCalendar(text) : text;
          const bound = Object.fromEntries(values.map((value,i)=>[`$${i+1}`,value]));
          const result = database.db.prepare(sql).all(bound).map(row=>Object.fromEntries(Object.entries(row).map(([key,value])=>[
            key, key === 'is_leading_purpose' ? (value === null ? null : Boolean(value)) : typeof value === 'number' ? String(value) : value,
          ])));
          if (options.mutate) options.mutate(result,selects);
          return {rows:result};
        },
        release(destroy) { releases.push(destroy); },
      };
    },
  };
  return {pool,calls,releases,get connects(){return connects;},close:()=>database.close()};
}

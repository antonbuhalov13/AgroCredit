// Только для локальных проверок. Производственный модуль этот файл не импортирует.
import assert from 'node:assert/strict';
export function sqliteCalendar(sql) {
  const substitutions = [
    ["date_trunc('month', CAST($1 AS DATE))::date", "date($1, 'start of month')"],
    ["date_trunc('month', CAST($2 AS DATE))::date", "date($2, 'start of month')"],
    ["date_trunc('month', a.created_at)::date", "date(a.created_at, 'start of month')"],
    ["(month_start + INTERVAL '1 month')::date", "date(month_start, '+1 month')"],
    ["to_char(month_start, 'YYYY-MM')", "substr(month_start, 1, 7)"],
    ['CAST($1 AS DATE)', '$1'], ['CAST($2 AS DATE)', '$2'],
  ];
  for (const [from,to] of substitutions) {
    assert.ok(sql.includes(from), `Ожидаемое календарное выражение исчезло: ${from}`);
    sql = sql.replaceAll(from,to);
  }
  assert.doesNotMatch(sql,/::date|date_trunc|INTERVAL|to_char|AS DATE/i);
  return sql;
}

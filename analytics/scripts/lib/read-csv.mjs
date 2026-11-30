import fs from 'node:fs/promises';

// Формат 0.1: UTF-8, разделитель ;, переносы внутри полей не допускаются.
// Кавычки и разделители внутри поля поддерживаются.
export async function readCsv(file, expectedHeaders) {
  const lines = (await fs.readFile(file, 'utf8')).replace(/^\uFEFF/, '').split(/\r?\n/);
  while (lines.at(-1) === '') lines.pop();
  function split(line) {
    const cells = [];
    let cell = '', quoted = false, closed = false;
    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      if (quoted) {
        if (char === '"' && line[i + 1] === '"') { cell += '"'; i++; }
        else if (char === '"') { quoted = false; closed = true; }
        else cell += char;
      } else if (char === ';') { cells.push(cell); cell = ''; closed = false; }
      else if (char === '"' && !cell && !closed) quoted = true;
      else {
        if (char === '"' || closed) throw new Error(`Некорректные кавычки: ${file}`);
        cell += char;
      }
    }
    if (quoted) throw new Error(`Незакрытые кавычки: ${file}`);
    cells.push(cell);
    return cells;
  }
  if (!lines.length) throw new Error(`Пустой файл: ${file}`);
  const header = split(lines.shift());
  if (JSON.stringify(header) !== JSON.stringify(expectedHeaders)) throw new Error(`Неверный заголовок: ${file}`);
  return lines.map((line, index) => {
    const values = split(line);
    if (!line || values.length !== header.length) throw new Error(`Неверная строка ${index + 2}: ${file}`);
    return Object.fromEntries(header.map((key, i) => [key, values[i]]));
  });
}

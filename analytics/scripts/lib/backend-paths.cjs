// Локальная копия хранит server/ внутри AgroCredit, общий репозиторий — в backend/.
const { existsSync } = require('node:fs');
const { createRequire } = require('node:module');
const path = require('node:path');

module.exports = function resolveBackendRequire() {
  const analytics = path.resolve(__dirname, '../..');
  const teamBackend = path.resolve(analytics, '../backend');
  const directories = [path.join(analytics, 'server'), path.join(teamBackend, 'server'), teamBackend];
  const server = directories.find(directory =>
    ['reference.js', 'importer.js'].every(file => existsSync(path.join(directory, file))));
  if (!server) throw new Error('Не найдены reference.js и importer.js в ../backend/server/, ../backend/ или server/.');
  // Путь файла позволяет найти и модули сервера, и его установленные зависимости.
  return createRequire(path.join(server, 'reference.js'));
};

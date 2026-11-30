// POST /api/analytics — подключение модуля аналитики (analytics/analytics/service.mjs в корне репозитория).
// POST /api/analytics/explain — пояснение по сохранённому снимку (контракт analytics-explanation-v2).
// Модули написаны как ES-модуль (.mjs), а сервер на CommonJS, поэтому подключаем через import().
// Снимок живёт в ограниченном серверном кэше: результат getAnalytics, владелец (cookie-сессия) и срок жизни.
const crypto = require('crypto');
const express = require('express');
const pool = require('../db');
const { wrap } = require('../http');

// --- Конфигурация пояснений: её задаёт backend, см. docs/local-ai.md ---
const DATASET_KIND = process.env.DATASET_KIND;                         // без явного synthetic пояснения отключены
const EXPLANATION_MODE = process.env.EXPLANATION_MODE || 'template';   // template — без Ollama; hybrid — локальный Qwen3.5
const SNAPSHOT_TTL_MS = Number(process.env.SNAPSHOT_TTL_MS) > 0 ? Number(process.env.SNAPSHOT_TTL_MS) : 5 * 60 * 1000;
const explanationsEnabled = DATASET_KIND === 'synthetic';
const useModel = EXPLANATION_MODE === 'hybrid';                        // любое иное значение — шаблон, Ollama не вызывается

const router = express.Router();
let service;
const load = () => (service ??= import('../../../analytics/analytics/service.mjs'));

// Единственный движок на процесс: реестр выпуска не переживает перезапуск и не создаётся на каждый запрос.
let enginePromise;
const loadEngine = () => (enginePromise ??= import('../../../analytics/analytics/explanation.mjs')
  .then(({ createExplanationEngine }) => createExplanationEngine({ datasetKind: DATASET_KIND, timeoutMs: 8000 })));

// Провайдер нужен только в гибридном режиме; создаётся лениво и однажды.
let providerPromise;
const loadProvider = () => (providerPromise ??= import('../../../analytics/analytics/ollama-provider.mjs')
  .then(({ createOllamaProvider }) => createOllamaProvider({ model: 'qwen3.5:4b-q4_K_M', port: 11437 })));

// --- Cookie-сессия: владелец снимка ---
// Сессия анонимная, выдаётся сервером; SameSite=Lax закрывает простейший CSRF при перекрёстных POST.
// Для раздельных origin нужны согласованный разрешённый origin и credentials — отдельное решение backend и frontend;
// при совместном развертывании на одном origin cookie уходят без дополнительной настройки.
const SESSION_COOKIE = 'agro_session';
const OPAQUE_ID = /^[A-Za-z0-9_-]{16,128}$/;

function sessionOf(req) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const eq = part.indexOf('=');
    if (eq >= 0 && part.slice(0, eq).trim() === SESSION_COOKIE) {
      const value = part.slice(eq + 1).trim();
      return OPAQUE_ID.test(value) ? value : null;
    }
  }
  return null;
}

// При выдаче ID сессия обязана быть: отсутствующую создаём, чужую не подменяем.
function ownerOf(req, res) {
  const existing = sessionOf(req);
  if (existing) return existing;
  const sid = crypto.randomBytes(18).toString('base64url');
  res.cookie(SESSION_COOKIE, sid, { httpOnly: true, sameSite: 'lax', path: '/' });
  return sid;
}

// --- Кэш серверных снимков ---
const SNAPSHOT_GRACE_MS = 60 * 1000;   // короткоживущая запись различает чужой (404) и истёкший свой (410) ID
const MAX_SNAPSHOTS = 100;             // жёсткий предел объёма кэша
const snapshots = new Map();           // id -> { snapshot, owner, expiresAt }

function rememberSnapshot(snapshot, owner) {
  const now = Date.now();
  for (const [id, entry] of snapshots) if (entry.expiresAt + SNAPSHOT_GRACE_MS <= now) snapshots.delete(id);
  while (snapshots.size >= MAX_SNAPSHOTS) snapshots.delete(snapshots.keys().next().value);
  const id = crypto.randomBytes(16).toString('base64url');
  snapshots.set(id, { snapshot, owner, expiresAt: now + SNAPSHOT_TTL_MS });
  return id;
}

// --- Публикуемый срез и предыдущий месяц ---
function lastDay(month) {
  const last = new Date(`${month}-01T00:00:00Z`);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  return last.toISOString().slice(0, 10);
}

// Лёгкая проверка формы фильтров (полный месяц без региона и категорий);
// истина выпуска остаётся за publicationCell внутри движка.
function monthCell(snapshot) {
  const f = snapshot && snapshot.filters;
  if (!f || !['individual', 'company'].includes(f.client_type)) return null;
  if (f.region !== null || f.profession !== null || f.company_industry !== null) return null;
  if (typeof f.date_from !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])-01$/.test(f.date_from)) return null;
  if (f.date_to !== lastDay(f.date_from.slice(0, 7))) return null;
  return `${f.client_type}/${f.date_from.slice(0, 7)}`;
}

// Разрешённый предыдущий месяц того же типа фиксируется в движке один раз на процесс
// до первого пояснения текущего месяца; запоздавшая фиксация не меняет выпущенный срез.
const fixedPrevious = new Map(); // 'individual/2026-09' -> Promise

function fixPreviousMonth(cell) {
  const [type, month] = cell.split('/');
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() - 1);
  const prevMonth = date.toISOString().slice(0, 7);
  if (fixedPrevious.has(`${type}/${prevMonth}`)) return fixedPrevious.get(`${type}/${prevMonth}`);
  const task = (async () => {
    const { getAnalytics } = await load();
    const previous = await getAnalytics(pool, { client_type: type, date_from: `${prevMonth}-01`, date_to: lastDay(prevMonth) });
    await (await loadEngine()).explain(previous);   // регистрация без провайдера
  })().catch(error => {
    fixedPrevious.delete(`${type}/${prevMonth}`);
    console.error('[explain] previous-month', error.name, error.code || ''); // в лог только технический статус
  });
  fixedPrevious.set(`${type}/${prevMonth}`, task);
  return task;
}

router.post('/analytics', wrap(async (req, res) => {
  const { getAnalytics, publicError } = await load();
  let snapshot;
  try { snapshot = await getAnalytics(pool, req.body); }
  catch (error) {
    // В лог — только технический код: сообщения БД могут содержать данные заявок.
    console.error('[analytics]', error.name, error.code || '');
    const r = publicError(error);
    return res.status(r.status).json(r.body);
  }
  if (!explanationsEnabled) return res.json({ ...snapshot, snapshot_id: null });
  res.set('Cache-Control', 'no-store');
  res.json({ ...snapshot, snapshot_id: rememberSnapshot(snapshot, ownerOf(req, res)) });
}));

// Пояснение по сохранённому снимку: наружу уходит только ответ движка — без снимка, фильтров и ID.
router.post('/analytics/explain', wrap(async (req, res) => {
  const started = Date.now();
  res.set('Cache-Control', 'no-store');
  const body = req.body;
  if (!body || Object.keys(body).length !== 1 || !Object.hasOwn(body, 'snapshot_id')
      || typeof body.snapshot_id !== 'string' || !OPAQUE_ID.test(body.snapshot_id))
    return res.status(400).json({ error: { code: 'INVALID_REQUEST', message: 'Некорректный запрос' } });
  const owner = sessionOf(req);
  if (!owner)
    return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Нет активной сессии' } });
  const entry = snapshots.get(body.snapshot_id);
  if (!entry || entry.owner !== owner)   // чужой ID неотличим от неизвестного
    return res.status(404).json({ error: { code: 'SNAPSHOT_NOT_FOUND', message: 'Снимок не найден' } });
  if (entry.expiresAt <= Date.now())
    return res.status(410).json({ error: { code: 'SNAPSHOT_EXPIRED', message: 'Снимок устарел' } });

  const cell = monthCell(entry.snapshot);
  if (cell) await fixPreviousMonth(cell);
  const engine = await loadEngine();
  // Движку уходит только проверенный снимок из кэша; в шаблонном режиме провайдер не загружается.
  const result = useModel
    ? await engine.explain(entry.snapshot, await loadProvider())
    : await engine.explain(entry.snapshot);
  // В лог — только технический статус и время; тело ответа, фильтры и тексты не пишем.
  console.log('[explain]', result.status, result.source || '-', result.reason || '-', `${Date.now() - started}ms`);
  res.json(result);
}));

module.exports = router;

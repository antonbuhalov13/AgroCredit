// Основа учебного пилота. Получает снимок аналитики и функцию выбора фактов.
// У модуля нет соединений с БД или языковой моделью.
import { readFileSync } from 'node:fs';
import { addSignals, orderTemplateFacts } from './explanation-signals.mjs';
import { buildObservations, parseObservation } from './explanation-observation.mjs';

export const EXPLANATION_VERSION = 'analytics-explanation-v2';
const SUPPORTED_ANALYTICS_VERSION = 'analytics-0.1-draft';
const MAX_FACTS = 3;
const MAX_REPLY_BYTES = 1024;
const MAX_PUBLISHED_CELLS = 240;
const purposes = JSON.parse(readFileSync(new URL('../data/reference-values.json', import.meta.url), 'utf8')).purposes;
const number = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
const format = value => number.format(value);
// Сравнение использует ту же точность, что и доступный к выпуску текст.
const publicValue = value => Number(format(value).replace(/[\u00a0\u202f ]/g, '').replace(',', '.'));
const isCount = value => Number.isSafeInteger(value) && value >= 0;
const isMeasure = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;

function publicationCell(snapshot) {
  if (snapshot?.contract_version !== SUPPORTED_ANALYTICS_VERSION || snapshot.meta?.unit_of_analysis !== 'application') return null;
  const filters = snapshot.filters;
  if (!filters || !['individual', 'company'].includes(filters.client_type)) return null;
  // Разрешаем только непересекающиеся месяцы по двум типам заявителей.
  // Произвольные диапазоны, регионы и категории позволили бы вычесть меньшую группу.
  if (filters.region !== null || filters.profession !== null || filters.company_industry !== null) return null;
  if (typeof filters.date_from !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])-01$/.test(filters.date_from)) return null;
  const date = new Date(`${filters.date_from}T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + 1, 0);
  if (filters.date_to !== date.toISOString().slice(0, 10)) return null;
  return `${filters.client_type}/${filters.date_from.slice(0, 7)}`;
}

function previousCell(cell) {
  const [type, month] = cell.split('/');
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() - 1);
  return `${type}/${date.toISOString().slice(0, 7)}`;
}

function purposeFact(distributions, type, total, threshold) {
  if (!Array.isArray(distributions)) return null;
  const rows = distributions.filter(row => row?.dimension === 'purpose');
  const names = purposes[type];
  if (rows.length < 2 || new Set(rows.map(row => row.category)).size !== rows.length) return null;
  // Подавляем весь факт о лидерах при неполном разбиении или хотя бы одной малой части.
  // Иначе из общего количества и разрешённых категорий можно восстановить остаток.
  if (rows.some(row => !Object.hasOwn(names, row.category) || !isCount(row.count)
    || row.count < threshold || total - row.count < threshold)) return null;
  if (rows.reduce((sum, row) => sum + row.count, 0) !== total) return null;
  const highest = Math.max(...rows.map(row => row.count));
  if (rows.some(row => row.is_leading_purpose !== (row.count === highest))) return null;
  const leaders = rows.filter(row => row.is_leading_purpose).map(row => names[row.category]).sort();
  const countText = leaders.length > 1 ? 'по ' + format(highest) : format(highest);
  return {
    id: 'leading_purpose', label: 'Наиболее частые цели кредита',
    leadership: leaders.length > 1 ? 'tied_leaders' : 'leading_category',
    paragraph: `Наиболее частые цели кредита: ${leaders.map(name => `«${name}»`).join(', ')} (${countText} заявок).`,
  };
}

function buildFacts(snapshot, threshold) {
  const { metrics, filters: { client_type: type }, distributions } = snapshot;
  if (!isCount(metrics?.count) || metrics.count < threshold) return [];
  const { count } = metrics;
  const individual = type === 'individual';
  const subject = individual ? 'физлиц' : 'компаний';
  const facts = [{
    id: 'count', label: 'Число аграрных заявок', value: count,
    paragraph: `В выборку вошло аграрных заявок ${subject}: ${format(count)}.`,
  }];

  const total = metrics.all_individual_count;
  if (individual && isCount(total) && total - count >= threshold &&
      isMeasure(metrics.agricultural_share_pct)) {
    // Сверяем согласованность готовой доли с группой и знаменателем.
    const expected = Number((1000n * BigInt(count) + BigInt(total) / 2n) / BigInt(total)) / 10;
    if (metrics.agricultural_share_pct === expected) facts.push({
      id: 'agricultural_share', label: 'Аграрная доля среди заявок физлиц', value: expected,
      paragraph: `Доля аграрных заявок среди заявок физлиц: ${format(metrics.agricultural_share_pct)} %.`,
    });
  }
  const measures = [
    ['amount_median', 'Медианная запрашиваемая сумма', '₽'],
    ['amount_mean', 'Средняя запрашиваемая сумма', '₽'],
    ['term_mean', 'Средний срок кредита', 'мес'],
    individual
      ? ['income_median', 'Медианный доход физлиц', '₽ в месяц']
      : ['revenue_median', 'Медианная выручка компаний', '₽ в год'],
  ];
  for (const [id, label, unit] of measures) {
    if (isMeasure(metrics[id])) facts.push({
      id, label, value: publicValue(metrics[id]), paragraph: `${label}: ${format(metrics[id])} ${unit}.`,
    });
  }
  const leading = purposeFact(distributions, type, count, threshold);
  if (leading) facts.push(leading);
  return facts;
}

function modelInput(facts, context, limit) {
  // Значения и текст остаются в движке. Старый формат нужен для контрольного сравнения.
  return {
    locale: 'ru-RU',
    ...(context === 'hybrid' && { purpose: 'supplement' }),
    facts: facts.map(({ id, label, signals }) => context === 'labels' ? { id, label } : { id, label, signals: [...signals] }),
    schema: {
      type: 'object', required: ['fact_ids'], additionalProperties: false,
      properties: { fact_ids: {
        type: 'array', minItems: 1, maxItems: limit, uniqueItems: true,
        items: { type: 'string', enum: facts.map(fact => fact.id) },
      } },
    },
  };
}

function parseSelection(raw, facts, limit) {
  // В разрешённой форме ровно один ключ. Так JSON с повторным ключом тоже отклоняется.
  if (!/^\s*\{\s*"fact_ids"\s*:\s*\[\s*"[a-z_]+"(?:\s*,\s*"[a-z_]+")*\s*\]\s*\}\s*$/.test(raw)) return null;
  let ids;
  try { ids = JSON.parse(raw).fact_ids; } catch { return null; }
  if (ids.length > limit || new Set(ids).size !== ids.length) return null;
  const selected = ids.map(id => facts.find(fact => fact.id === id));
  return selected.every(Boolean) ? selected : null;
}

function response(status, source, reason, facts = [], observation) {
  return { contract_version: observation === undefined ? 'analytics-explanation-v1' : EXPLANATION_VERSION,
    status, source, reason, paragraphs: facts.map(fact => fact.paragraph),
    ...(observation !== undefined && { observation }) };
}

async function resolveSelection(selectFacts, input, parse, timeoutMs) {
  const controller = new AbortController();
  let timer;
  const deadline = new Promise(resolve => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(null);
    }, timeoutMs);
  });
  try {
    const raw = await Promise.race([deadline, Promise.resolve().then(() =>
      selectFacts(input, { signal: controller.signal }))]);
    if (controller.signal.aborted) return { reason: 'MODEL_TIMEOUT' };
    const selection = typeof raw === 'string' && Buffer.byteLength(raw) <= MAX_REPLY_BYTES && parse(raw);
    return selection ? { selection } : { reason: 'INVALID_SELECTION' };
  } catch {
    return { reason: controller.signal.aborted ? 'MODEL_TIMEOUT' : 'MODEL_UNAVAILABLE' };
  } finally {
    clearTimeout(timer);
  }
}

export function createExplanationEngine({ datasetKind, minimumGroupSize = 20, timeoutMs = 8000, context = 'observation' } = {}) {
  if (!Number.isSafeInteger(minimumGroupSize) || minimumGroupSize < 2) throw new RangeError('Недопустимый порог группы');
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60000) throw new RangeError('Недопустимый таймаут');
  if (!['labels', 'signals', 'hybrid', 'observation'].includes(context)) throw new RangeError('Недопустимый контекст пояснения');
  const withObservation = context === 'observation';
  // Реестр общий для всех сессий этой копии набора. Повторная версия той же
  // ячейки не публикуется даже после изменения данных или размера группы.
  const published = new Map();
  const unavailable = () => response('not_available', null, 'NO_PUBLISHABLE_FACTS', [],
    withObservation ? null : undefined);

  return {
    async explain(snapshot, selectFacts) {
      const cell = datasetKind === 'synthetic' && publicationCell(snapshot);
      if (!cell) return unavailable();
      const baseFacts = buildFacts(snapshot, minimumGroupSize);
      const signature = JSON.stringify(baseFacts);
      let publication = published.get(cell);
      if (publication) {
        if (publication.signature !== signature) return unavailable();
      } else {
        if (published.size >= MAX_PUBLISHED_CELLS) return unavailable();
        // Берём ровно предыдущий уже зафиксированный месяц того же типа.
        // После первой публикации более поздний приход истории не меняет признаки.
        const previous = published.get(previousCell(cell))?.facts;
        const facts = context === 'labels' ? baseFacts : addSignals(baseFacts, previous);
        publication = { signature, facts, previous };
        published.set(cell, publication);
      }
      const { facts } = publication;
      if (!facts.length) return unavailable();
      const ordered = context === 'labels' ? facts : orderTemplateFacts(facts);
      // Краткий обзор может вырасти, если обязательных фактов больше трёх.
      // Проверки выпуска выполнены до отбора, поэтому скрытый факт обязательным не станет.
      const mandatory = context === 'hybrid' || withObservation ? ordered.filter(fact =>
        ['count', 'agricultural_share', 'revenue_median'].includes(fact.id) || fact.signals.length > 0) : [];
      const candidates = facts.filter(fact => !mandatory.includes(fact));
      const limit = Math.max(0, MAX_FACTS - mandatory.length);
      const defaults = [...mandatory, ...ordered.filter(fact => !mandatory.includes(fact)).slice(0, limit)];
      if (withObservation) {
        const observations = buildObservations(facts, defaults, publication.previous);
        const template = observations[0] ?? null;
        if (!selectFacts || observations.length < 2) return response('ok', 'template', null, defaults, template);

        const choices = observations.map(({ fact_id, reason_id }) => ({ fact_id, reason_id }));
        const { selection, reason } = await resolveSelection(selectFacts, { purpose: 'observation', choices },
          raw => parseObservation(raw, observations), timeoutMs);
        return selection ? response('ok', 'model', null, defaults, selection)
          : response('fallback', 'template', reason, defaults, template);
      }
      if (selectFacts === undefined || limit === 0 || candidates.length === 0) {
        return response('ok', 'template', null, defaults);
      }

      const input = modelInput(candidates, context, context === 'hybrid' ? Math.min(limit, candidates.length) : limit);
      const { selection, reason } = await resolveSelection(selectFacts, input,
        raw => parseSelection(raw, candidates, limit), timeoutMs);
      return selection ? response('ok', 'model', null, [...mandatory, ...selection])
        : response('fallback', 'template', reason, defaults);
    },
  };
}

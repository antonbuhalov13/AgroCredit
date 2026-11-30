import { request } from 'node:http';
import { SIGNAL_LABELS } from './explanation-signals.mjs';
import { OBSERVATION_REASONS } from './explanation-observation.mjs';

export const OLLAMA_MODELS = Object.freeze(['qwen3:4b-q4_K_M', 'qwen3.5:4b-q4_K_M']);
// Один профиль для загрузки модели и последующих запросов.
export const OLLAMA_MODEL_OPTIONS = Object.freeze({
  temperature: 0, seed: 42, num_ctx: 2048, num_batch: 128, num_predict: 96, num_gpu: 0, num_thread: 4,
});

const LABELS = Object.freeze({
  count: 'Число аграрных заявок',
  agricultural_share: 'Аграрная доля среди заявок физлиц',
  amount_median: 'Медианная запрашиваемая сумма',
  amount_mean: 'Средняя запрашиваемая сумма',
  term_mean: 'Средний срок кредита',
  income_median: 'Медианный доход физлиц',
  revenue_median: 'Медианная выручка компаний',
  leading_purpose: 'Наиболее частые цели кредита',
});
const MAX_ENVELOPE_BYTES = 64 * 1024;
const SYSTEM_PROMPT = 'Выбери от одного до трёх показателей для краткого обзора аграрных заявок. '
  + 'Расположи важные показатели первыми. Выбирай разные стороны выборки. '
  + 'Если доступны доля или наиболее частые цели, учти их. '
  + 'В кратком обзоре достаточно одного показателя запрашиваемой суммы, предпочти медиану. '
  + 'Верни только JSON с ключом fact_ids и уникальными кодами из списка.';
const SIGNAL_PROMPT = 'Выбери до трёх разных фактов для краткого обзора аграрных заявок. '
  + 'Коды из блока «Приоритетные» имеют преимущество. Включи их все, если они помещаются. '
  + 'Нулевые значения, равенство лидеров и крупные изменения ставь первыми. '
  + 'Оставшиеся места заполни из блока «Дополнительные»: число заявок, доля физлиц или выручка компаний, медианная сумма. '
  + 'Верни только JSON с ключом fact_ids и уникальными кодами из списка.';
const SUPPLEMENT_PROMPT = 'Выбери дополнительные показатели только из списка. '
  + 'Соблюдай число мест в схеме. Расположи наиболее полезный показатель первым. '
  + 'Для суммы предпочти медиану, а следом выбери факт о другой стороне выборки. '
  + 'Верни только JSON с ключом fact_ids и уникальными кодами из списка.';

function observationRequest(choices) {
  if (!Array.isArray(choices) || choices.length < 2) throw new TypeError('Недопустимый набор наблюдений для Ollama');
  const lines = choices.map(({ fact_id, reason_id }) => {
    if (!Object.hasOwn(OBSERVATION_REASONS, reason_id) || OBSERVATION_REASONS[reason_id].fact_id !== fact_id) {
      throw new TypeError('Недопустимое основание наблюдения для Ollama');
    }
    return fact_id + ' / ' + reason_id + ' — ' + LABELS[fact_id] + ': ' + OBSERVATION_REASONS[reason_id].label;
  });
  const allowed = key => ({ type: 'string', enum: [...new Set(choices.map(item => item[key]))].sort() });
  return {
    messages: [
      { role: 'system', content: 'Выбери одно полезное наблюдение из списка. '
        + 'Учитывай, что изменение к прошлому месяцу может быть информативнее общего уровня. '
        + 'Верни только JSON: fact_id и reason_id из одной строки, без текста и чисел.' },
      { role: 'user', content: lines.sort().join('\n') },
    ],
    format: { type: 'object', required: ['fact_id', 'reason_id'], additionalProperties: false,
      properties: { fact_id: allowed('fact_id'), reason_id: allowed('reason_id') } },
  };
}

function factsRequest(input) {
  // Берём только коды фактов и признаков. Подписи собираем сами по закрытым спискам.
  // Снимок аналитики, числа, параметры фильтра и произвольный текст сюда не попадают.
  const ids = input.facts.map(({ id }) => id);
  if (!ids.length || new Set(ids).size !== ids.length || ids.some(id => !Object.hasOwn(LABELS, id))) {
    throw new TypeError('Недопустимый набор фактов для Ollama');
  }
  const supplement = input.purpose === 'supplement';
  // Из входной схемы берём только числовое ограничение. Остальную схему собираем сами.
  const limit = input.schema?.properties?.fact_ids?.maxItems ?? 3;
  if (!Number.isInteger(limit) || limit < 1 || limit > 3) throw new TypeError('Недопустимое число фактов для Ollama');
  const withSignals = input.facts.some(fact => Array.isArray(fact.signals));
  const priority = [];
  const ordinary = [];
  for (const { id, signals } of input.facts) {
    const labels = Object.keys(SIGNAL_LABELS).filter(key => Array.isArray(signals) && signals.includes(key))
      .map(key => SIGNAL_LABELS[key]);
    const line = id + ' — ' + LABELS[id];
    if (labels.length) priority.push(line + ' [' + labels.join(', ') + ']');
    else ordinary.push(line);
  }
  // Указание в конце списка пропускалось на отладочном сценарии с лидирующей целью.
  const factsText = withSignals && !supplement
    ? ['Приоритетные:', ...priority, 'Дополнительные:', ...ordinary].join('\n') : ordinary.join('\n');
  return {
    messages: [
      { role: 'system', content: supplement ? SUPPLEMENT_PROMPT : withSignals ? SIGNAL_PROMPT : SYSTEM_PROMPT },
      { role: 'user', content: factsText },
    ],
    format: {
      type: 'object', required: ['fact_ids'], additionalProperties: false,
      properties: { fact_ids: {
        type: 'array', minItems: 1, maxItems: Math.min(limit, ids.length), uniqueItems: true,
        items: { type: 'string', enum: ids },
      } },
    },
  };
}

export function createOllamaProvider({ model, port = 11437 } = {}) {
  if (!OLLAMA_MODELS.includes(model)) throw new RangeError('Модель Ollama не входит в список локального пилота');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new RangeError('Недопустимый порт Ollama');

  return async function selectFacts(input, { signal } = {}) {
    const selection = input.purpose === 'observation' ? observationRequest(input.choices) : factsRequest(input);
    const body = JSON.stringify({ model, stream: false, think: false, keep_alive: '2m',
      options: OLLAMA_MODEL_OPTIONS, ...selection });

    // Числовой loopback, без DNS, перенаправлений и системного HTTP-прокси.
    return new Promise((resolve, reject) => {
      const unavailable = () => reject(new Error('Ollama недоступна'));
      const req = request({
        host: '127.0.0.1', port, path: '/api/chat', method: 'POST', signal, agent: false,
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
      }, res => {
        res.on('error', unavailable);
        if (res.statusCode !== 200) {
          unavailable();
          res.destroy();
          return;
        }
        const chunks = [];
        let size = 0;
        res.on('data', chunk => {
          size += chunk.length;
          if (size > MAX_ENVELOPE_BYTES) {
            resolve(null);
            res.destroy();
          } else chunks.push(chunk);
        });
        res.on('end', () => {
          try {
            const reply = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            if (reply?.done === true && reply.done_reason === 'stop' && typeof reply.message?.content === 'string') {
              // Окончательное решение принимает валидатор explanation.mjs.
              resolve(reply.message.content);
            } else resolve(null);
          } catch { resolve(null); }
        });
      });
      req.on('error', unavailable);
      req.end(body);
    });
  };
}

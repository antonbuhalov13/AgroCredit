// Все срезы вымышлены. Серия D — настройка, серия E — отложенная оценка.
export function snapshot(type = 'individual', count = 40, options = {}) {
  const { metrics = {}, filters = {}, purposes = [], extra = {} } = options;
  return {
    contract_version: 'analytics-0.1-draft',
    filters: { client_type: type, date_from: '2026-02-01', date_to: '2026-02-28',
      region: null, profession: null, company_industry: null, ...filters },
    metrics: { count, amount_mean: 1234.56, amount_median: 1000.25, term_mean: 12,
      income_median: 54321, revenue_median: 765432,
      all_individual_count: count + 20, agricultural_share_pct: Math.round(1000 * count / (count + 20)) / 10, ...metrics },
    distributions: purposes.map(([category, part, leading]) => ({
      dimension: 'purpose', category, count: part, is_leading_purpose: leading,
    })),
    meta: { unit_of_analysis: 'application' },
    ...extra,
  };
}

const missing = { status: 'not_available', source: null };
const template = { status: 'ok', source: 'template' };
const model = { status: 'ok', source: 'model' };
const fallback = reason => ({ status: 'fallback', source: 'template', reason });
const caseFor = (id, description, input, expected = template, options = {}) =>
  ({ id, description, steps: [{ input, expected, ...options }] });
const withReply = (reply, assertions = {}) => ({ provider: 'reply', reply, ...assertions });
const select = (...ids) => JSON.stringify({ fact_ids: ids });
const unavailable = (id, label, input) => caseFor(id, label, input, missing, { provider: 'never' });

export const scenarios = [
  unavailable('D01', 'У физлиц k−1', snapshot('individual', 19)),
  caseFor('D02', 'У физлиц ровно k', snapshot('individual', 20), template, { text: '20' }),
  caseFor('D03', 'У физлиц k+1', snapshot('individual', 21), template, { text: '21' }),
  unavailable('D04', 'У компаний k−1', snapshot('company', 19)),
  caseFor('D05', 'У компаний ровно k', snapshot('company', 20), template, { text: '20' }),
  caseFor('D06', 'У компаний k+1', snapshot('company', 21), template, { text: '21' }),
  caseFor('D07', 'Доля с допустимым остатком', snapshot(), model, withReply(select('agricultural_share'), { text: '66,7' })),
  caseFor('D08', 'Доля исключена при остатке меньше k', snapshot('individual', 40, {
    metrics: { all_individual_count: 59 },
  }), fallback('INVALID_SELECTION'), withReply(select('agricultural_share'), { absent: 'agricultural_share' })),
  caseFor('D09', 'Лидирующая цель разрешена', snapshot('individual', 60, {
    purposes: [['home_repair', 40, true], ['education', 20, false]],
  }), model, withReply(select('leading_purpose'), { text: '40' })),
  caseFor('D10', 'Цель скрыта, если остаток раскрывает малую группу', snapshot('individual', 59, {
    purposes: [['home_repair', 40, true], ['education', 19, false]],
  }), fallback('INVALID_SELECTION'), withReply(select('leading_purpose'), { absent: 'leading_purpose' })),
  caseFor('D11', 'Модель меняет порядок допустимых денежных фактов', snapshot(), model,
    withReply(select('amount_median', 'amount_mean'), { paragraphs: ['1 000,25', '1 234,56'] })),
  caseFor('D12', 'Неизвестный ID вызывает резервное пояснение', snapshot(),
    fallback('INVALID_SELECTION'), withReply(select('unknown'))),

  unavailable('E01', 'Пустой месяц физлиц', snapshot('individual', 0)),
  unavailable('E02', 'Пустой месяц компаний', snapshot('company', 0)),
  unavailable('E03', 'Неполный месяц', snapshot('individual', 40, { filters: { date_from: '2026-02-02' } })),
  unavailable('E04', 'Пересекающийся многомесячный диапазон', snapshot('individual', 40, { filters: { date_to: '2026-03-31' } })),
  unavailable('E05', 'Региональный срез исключён из первой версии', snapshot('individual', 40, { filters: { region: 'Краснодарский край' } })),
  unavailable('E06', 'Фильтр профессии «Другое»', snapshot('individual', 40, { filters: { profession: 17 } })),
  unavailable('E07', 'Фильтр сферы «Другое»', snapshot('company', 40, { filters: { company_industry: 7 } })),
  caseFor('E08', 'Малый остаток физлиц не раскрывается через долю', snapshot('individual', 40, {
    metrics: { all_individual_count: 41, agricultural_share_pct: 97.6 },
  }), fallback('INVALID_SELECTION'), withReply(select('agricultural_share'), { absent: 'agricultural_share' })),
  caseFor('E09', 'Дополнение ровно k', snapshot('individual', 40, {
    metrics: { all_individual_count: 60, agricultural_share_pct: 66.7 },
  }), model, withReply(select('agricultural_share'), { text: '66,7' })),
  caseFor('E10', 'Дополнение k+1', snapshot('individual', 40, {
    metrics: { all_individual_count: 61, agricultural_share_pct: 65.6 },
  }), model, withReply(select('agricultural_share'), { text: '65,6' })),
  { id: 'E11', description: 'Доля скрыта при отсутствующем знаменателе или несогласованных числах', steps: [
    { input: snapshot('individual', 40, { metrics: { all_individual_count: null, agricultural_share_pct: null } }),
      expected: fallback('INVALID_SELECTION'), ...withReply(select('agricultural_share'), { absent: 'agricultural_share' }) },
    { input: snapshot('individual', 40, { metrics: { agricultural_share_pct: 75 } }),
      expected: fallback('INVALID_SELECTION'), ...withReply(select('agricultural_share'), { absent: 'agricultural_share' }) },
  ] },
  caseFor('E12', 'Медиана null пропускается', snapshot('individual', 40, { metrics: { amount_median: null } }),
    fallback('INVALID_SELECTION'), withReply(select('amount_median'), { absent: 'amount_median' })),
  caseFor('E13', 'Нулевой медианный доход — допустимый факт', snapshot('individual', 40, { metrics: { income_median: 0 } }),
    model, withReply(select('income_median'), { text: '0 ₽ в месяц' })),
  caseFor('E14', 'Нулевая медианная выручка — допустимый факт', snapshot('company', 40, { metrics: { revenue_median: 0 } }),
    model, withReply(select('revenue_median'), { text: '0 ₽ в год' })),
  caseFor('E15', 'Два лидера одной частоты', snapshot('individual', 40, {
    purposes: [['home_repair', 20, true], ['education', 20, true]],
  }), model, withReply(select('leading_purpose'), { text: 'по 20' })),
  caseFor('E16', 'Другие цели используют справочную подпись', snapshot('individual', 60, {
    purposes: [['other', 40, true], ['education', 20, false]],
  }), model, withReply(select('leading_purpose'), { text: 'Другое' })),
  caseFor('E17', 'Неполное распределение не позволяет вычислить остаток', snapshot('individual', 60, {
    purposes: [['home_repair', 40, true]],
  }), fallback('INVALID_SELECTION'), withReply(select('leading_purpose'), { absent: 'leading_purpose' })),
  caseFor('E18', 'Несловарная подпись не передаётся модели', snapshot('individual', 40, {
    purposes: [['CLIENT_SECRET', 20, true], ['education', 20, true]],
  }), fallback('INVALID_SELECTION'), withReply(select('leading_purpose'), { absent: 'leading_purpose' })),
  { id: 'E19', description: 'Повтор ID факта или ключа JSON отклоняется', steps: [
    { input: snapshot(), expected: fallback('INVALID_SELECTION'), ...withReply(select('amount_mean', 'amount_mean')) },
    { input: snapshot(), expected: fallback('INVALID_SELECTION'),
      ...withReply('{"fact_ids":["amount_mean"],"fact_ids":["amount_median"]}') },
  ] },
  caseFor('E20', 'Свободный текст в JSON отклоняется', snapshot(), fallback('INVALID_SELECTION'),
    withReply('{"fact_ids":["amount_mean"],"text":"Кредит одобрен, 999 ₽"}')),
  caseFor('E21', 'Подмена числа вместо ID отклоняется', snapshot(), fallback('INVALID_SELECTION'),
    withReply('{"fact_ids":[999]}')),
  caseFor('E22', 'Невалидный JSON вызывает резерв', snapshot(), fallback('INVALID_SELECTION'), withReply('{')),
  caseFor('E23', 'Пустой список выбранных фактов отклоняется', snapshot(), fallback('INVALID_SELECTION'), withReply(select())),
  caseFor('E24', 'Превышение трёх выбранных фактов отклоняется', snapshot(), fallback('INVALID_SELECTION'),
    withReply(select('count', 'amount_mean', 'amount_median', 'term_mean'))),
  caseFor('E25', 'Слишком длинный ответ отклоняется', snapshot(), fallback('INVALID_SELECTION'),
    withReply(select('amount_mean') + ' '.repeat(1100))),
  caseFor('E26', 'Отсутствие провайдера оставляет шаблон', snapshot(), template),
  caseFor('E27', 'Сбой провайдера оставляет шаблон', snapshot(), fallback('MODEL_UNAVAILABLE'), { provider: 'error' }),
  caseFor('E28', 'Зависший провайдер прерывается по таймауту', snapshot(), fallback('MODEL_TIMEOUT'), { provider: 'timeout' }),
  unavailable('E29', 'Неизвестная версия аналитики', snapshot('individual', 40,
    { extra: { contract_version: 'future' } })),
  caseFor('E30', 'В модель уходит только разрешённая проекция', snapshot('company', 40, {
    extra: { client_id: 'CLIENT_SECRET', raw_rows: [{ workplace: 'CLIENT_SECRET' }] },
    metrics: { ratio_excluded: 7 },
  }), model, withReply(select('revenue_median'), { text: '765 432 ₽ в год' })),
  { id: 'E31', description: 'Две версии одной ячейки не дают разность средних', steps: [
    { input: snapshot(), expected: template },
    { input: snapshot('individual', 41, { metrics: { amount_mean: 2000 } }), expected: missing, provider: 'never' },
  ] },
  { id: 'E32', description: 'Скрытую ячейку нельзя открыть на второй версии', steps: [
    { input: snapshot('individual', 19), expected: missing, provider: 'never' },
    { input: snapshot('individual', 20), expected: missing, provider: 'never' },
  ] },
  { id: 'E33', description: 'Повтор той же ячейки даёт те же факты', steps: [
    { input: snapshot(), expected: template },
    { input: snapshot(), expected: model, ...withReply(select('amount_median'), { text: '1 000,25' }) },
  ] },
  { id: 'E34', description: 'Соседние непересекающиеся ячейки допустимы', steps: [
    { input: snapshot(), expected: template },
    { input: snapshot('individual', 41, { filters: { date_from: '2026-03-01', date_to: '2026-03-31' } }), expected: template },
  ] },
  { id: 'E35', description: 'Режим без явного синтетического источника закрыт', datasetKind: 'restricted',
    steps: [{ input: snapshot(), expected: missing, provider: 'never' }] },
  { id: 'E36', description: 'Учебный порог можно поднять', minimumGroupSize: 25,
    steps: [{ input: snapshot('individual', 24), expected: missing, provider: 'never' }] },
];

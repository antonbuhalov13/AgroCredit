// Основания и формулировки хранятся в программе. Модель выбирает только пару кодов.
export const OBSERVATION_REASONS = Object.freeze({
  term_increase: { fact_id: 'term_mean', rank: 3, label: 'заметный рост среднего срока',
    text: 'Средний срок вырос относительно предыдущего календарного месяца.' },
  term_decrease: { fact_id: 'term_mean', rank: 3, label: 'заметное снижение среднего срока',
    text: 'Средний срок снизился относительно предыдущего календарного месяца.' },
  income_increase: { fact_id: 'income_median', rank: 3, label: 'заметный рост медианного дохода',
    text: 'Медианный доход вырос относительно предыдущего календарного месяца.' },
  income_decrease: { fact_id: 'income_median', rank: 3, label: 'заметное снижение медианного дохода',
    text: 'Медианный доход снизился относительно предыдущего календарного месяца.' },
  term_long: { fact_id: 'term_mean', rank: 2, label: 'длительный средний срок',
    text: 'По правилу этого обзора средний срок относится к длительным.' },
  term_short: { fact_id: 'term_mean', rank: 2, label: 'короткий средний срок',
    text: 'По правилу этого обзора средний срок относится к коротким.' },
  income_context: { fact_id: 'income_median', rank: 1, label: 'отдельный ориентир по месячному доходу',
    text: 'Медиана даёт отдельный ориентир по месячному доходу физлиц в этом срезе.' },
});

function measuredChange(current, previous, relative) {
  const from = Math.round(previous * 100);
  const to = Math.round(current * 100);
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from <= 0) return '';
  const delta = BigInt(Math.abs(to - from));
  // Срок — от двух месяцев, доход — от 10% к положительной базе.
  if (relative ? 10n * delta < BigInt(from) : delta < 200n) return '';
  return to > from ? 'increase' : 'decrease';
}

export function buildObservations(facts, main, previous) {
  const published = new Set(main.map(fact => fact.id));
  const candidates = [];
  for (const fact of facts) {
    if (published.has(fact.id) || !(fact.value > 0)) continue;
    const before = previous?.find(item => item.id === fact.id)?.value;
    const reasons = [];
    if (fact.id === 'term_mean') {
      const direction = measuredChange(fact.value, before, false);
      if (direction) reasons.push('term_' + direction);
      if (fact.value >= 36) reasons.push('term_long');
      if (fact.value <= 12) reasons.push('term_short');
    }
    if (fact.id === 'income_median') {
      const direction = measuredChange(fact.value, before, true);
      if (direction) reasons.push('income_' + direction);
      else reasons.push('income_context');
    }
    for (const reason_id of reasons) {
      candidates.push({ fact_id: fact.id, reason_id,
        paragraph: fact.paragraph + ' ' + OBSERVATION_REASONS[reason_id].text });
    }
  }
  return candidates.sort((left, right) =>
    OBSERVATION_REASONS[right.reason_id].rank - OBSERVATION_REASONS[left.reason_id].rank);
}

export function parseObservation(raw, candidates) {
  // Строгая форма исключает произвольный текст, лишние и повторные поля.
  const pair = /^\s*\{\s*"(?:fact_id|reason_id)"\s*:\s*"[a-z_]+"\s*,\s*"(?:fact_id|reason_id)"\s*:\s*"[a-z_]+"\s*\}\s*$/;
  if (!pair.test(raw)) return null;
  const { fact_id, reason_id } = JSON.parse(raw);
  return candidates.find(item => item.fact_id === fact_id && item.reason_id === reason_id);
}

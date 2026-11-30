// Общий закрытый словарь. В запросе к модели используются только эти подписи.
export const SIGNAL_LABELS = Object.freeze({
  zero_value: 'нулевое значение',
  leading_category: 'единственная лидирующая цель',
  tied_leaders: 'цели делят первое место',
  wide_gap: 'заметное расхождение среднего и медианы',
  noticeable_increase: 'заметный рост к прошлому месяцу',
  noticeable_decrease: 'заметное снижение к прошлому месяцу',
  large_increase: 'крупный рост к прошлому месяцу',
  large_decrease: 'крупное снижение к прошлому месяцу',
});

const CHANGE_TEXT = {
  noticeable_increase: 'Заметно больше, чем в предыдущем календарном месяце.',
  noticeable_decrease: 'Заметно меньше, чем в предыдущем календарном месяце.',
  large_increase: 'Значительно больше, чем в предыдущем календарном месяце.',
  large_decrease: 'Значительно меньше, чем в предыдущем календарном месяце.',
};
const PRIORITY = {
  zero_value: 3, tied_leaders: 3, large_increase: 3, large_decrease: 3,
  leading_category: 2, wide_gap: 2, noticeable_increase: 2, noticeable_decrease: 2,
};
const TEMPLATE_ORDER = [
  'count', 'agricultural_share', 'amount_median', 'revenue_median',
  'amount_mean', 'term_mean', 'income_median', 'leading_purpose',
];
const absolute = value => value < 0n ? -value : value;
const units = (value, scale) => {
  const scaled = Math.round(value * scale);
  return Number.isSafeInteger(scaled) ? BigInt(scaled) : null;
};

function changeSignal(id, value, before) {
  const scale = { count: 1, amount_median: 100, agricultural_share: 10 }[id];
  if (!scale) return;
  const current = units(value, scale);
  const prior = units(before, scale);
  if (current === null || prior === null || prior <= 0n) return;
  const magnitude = absolute(current - prior);
  if (id === 'count' && magnitude < 10n) return;
  const direction = current > prior ? 'increase' : 'decrease';
  // Сравниваем целые копейки, заявки и десятые доли пункта. Порог включителен.
  const share = id === 'agricultural_share';
  const effect = share ? magnitude : 100n * magnitude;
  const noticeable = share ? 50n : 20n * prior;
  const large = share ? 100n : 40n * prior;
  if (effect >= noticeable) return (effect >= large ? 'large_' : 'noticeable_') + direction;
}

export function addSignals(facts, previous = []) {
  const historic = new Map(previous.map(fact => [fact.id, fact.value]));
  const meanCents = units(facts.find(fact => fact.id === 'amount_mean')?.value, 100);

  return facts.map(fact => {
    const { id, value, leadership } = fact;
    const signals = [];
    let paragraph = fact.paragraph;
    // Все признаки выводятся только из фактов, прошедших саму политику выпуска.
    if (value === 0) signals.push('zero_value');
    if (leadership) signals.push(leadership);
    if (id === 'amount_median') {
      const medianCents = units(value, 100);
      if (medianCents !== null && meanCents !== null && medianCents > 0n && meanCents > 0n &&
        2n * absolute(meanCents - medianCents) >= medianCents) {
        signals.push('wide_gap');
        paragraph += ' Среднее и медиана заметно различаются.';
      }
    }
    const change = changeSignal(id, value, historic.get(id));
    if (change) {
      signals.push(change);
      paragraph += ' ' + CHANGE_TEXT[change];
    }
    return { ...fact, signals, paragraph };
  });
}

export function orderTemplateFacts(facts) {
  const priority = fact => Math.max(0, ...fact.signals.map(signal => PRIORITY[signal]));
  return [...facts].sort((left, right) => priority(right) - priority(left) ||
    TEMPLATE_ORDER.indexOf(left.id) - TEMPLATE_ORDER.indexOf(right.id));
}

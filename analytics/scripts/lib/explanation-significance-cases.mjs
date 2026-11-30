import { snapshot } from './explanation-cases.mjs';

export const previousMonth = (type, count, options = {}) => snapshot(type, count, {
  ...options, filters: { date_from: '2026-01-01', date_to: '2026-01-31', ...options.filters },
});
const caseFor = (id, input, targets, previous, closed = false) => ({ id, steps: [
  ...(previous ? [{ input: previous, setup: true }] : []),
  { input, targets, closed },
] });

export const developmentCases = [
  caseFor('S01', snapshot('individual', 52, {
    purposes: [['car_purchase', 31, true], ['education', 21, false]],
  }), ['leading_purpose']),
  caseFor('S02', snapshot('company', 42, { metrics: { revenue_median: 0 } }), ['revenue_median']),
  caseFor('S03', snapshot('individual', 47, { metrics: { amount_median: 900, amount_mean: 1800 } }), ['amount_median']),
  caseFor('S04', snapshot('company', 64), ['count'], previousMonth('company', 44)),
  caseFor('S05', snapshot('company', 44, { metrics: { amount_median: 650 } }), ['amount_median'],
    previousMonth('company', 44, { metrics: { amount_median: 1150 } })),
  caseFor('S06', snapshot('individual', 49, { metrics: { income_median: 0 },
    purposes: [['education', 25, true], ['other', 24, false]] }), ['income_median', 'leading_purpose']),
];

// Итоговые сценарии фиксируются до настройки. Эталоны описывают то,
// что аналитик хотел бы увидеть в трёх абзацах, и не передаются провайдеру.
export const holdoutCases = [
  caseFor('H01', snapshot('individual', 76, {
    purposes: [['home_purchase', 51, true], ['home_construction', 25, false]],
  }), ['leading_purpose']),
  caseFor('H02', snapshot('company', 72, {
    purposes: [['equipment_purchase', 36, true], ['feed_purchase', 36, true]],
  }), ['leading_purpose']),
  caseFor('H03', snapshot('individual', 53, { metrics: { income_median: 0 } }), ['income_median']),
  caseFor('H04', snapshot('company', 58, { metrics: { revenue_median: 0 } }), ['revenue_median']),
  caseFor('H05', snapshot('company', 67, { metrics: { amount_median: 1200, amount_mean: 2110 } }), ['amount_median']),
  caseFor('H06', snapshot('individual', 57, { metrics: { amount_median: 2000, amount_mean: 920 } }), ['amount_median']),
  caseFor('H07', snapshot('company', 81), ['count'], previousMonth('company', 49)),
  caseFor('H08', snapshot('company', 48, { metrics: { amount_median: 710, amount_mean: 800 } }), ['amount_median'],
    previousMonth('company', 48, { metrics: { amount_median: 1100 } })),
  caseFor('H09', snapshot('individual', 56, { metrics: { all_individual_count: 100, agricultural_share_pct: 56 } }),
    ['agricultural_share'], previousMonth('individual', 56, {
      metrics: { all_individual_count: 80, agricultural_share_pct: 70 },
    })),
  caseFor('H10', snapshot('individual', 57, { metrics: { all_individual_count: 85, agricultural_share_pct: 67.1 } }),
    ['agricultural_share'], previousMonth('individual', 57, {
      metrics: { all_individual_count: 94, agricultural_share_pct: 60.6 },
    })),
  caseFor('H11', snapshot('company', 68, {
    purposes: [['sowing', 34, true], ['harvesting', 34, true]],
  }), ['count', 'leading_purpose'], previousMonth('company', 40)),
  caseFor('H12', snapshot('company', 65, { metrics: { revenue_median: 0, amount_median: 700, amount_mean: 735 } }),
    ['amount_median', 'revenue_median'], previousMonth('company', 65, { metrics: { amount_median: 1400 } })),
  caseFor('H13', snapshot('individual', 70, { metrics: { amount_median: 1140 } }),
    ['agricultural_share', 'amount_median'], previousMonth('individual', 69)),
  caseFor('H14', snapshot('individual', 83, { metrics: { amount_median: 2300, amount_mean: 2100 },
    purposes: [['livestock_purchase', 55, true], ['farm_supplies', 28, false]],
  }), ['amount_median', 'leading_purpose'], previousMonth('individual', 83, { metrics: { amount_median: 1400 } })),
  caseFor('H15', snapshot('company', 54, {
    purposes: [['sowing', 37, true], ['harvesting', 17, false]],
  }), ['amount_median', 'revenue_median']),
  caseFor('H16', snapshot('individual', 45), ['agricultural_share', 'amount_median'],
    previousMonth('individual', 16, { metrics: { amount_median: 1, income_median: 0 } })),
  caseFor('H17', snapshot('company', 55, { filters: { region: 'синтетический регион' } }), [], undefined, true),
  caseFor('H18', snapshot('company', 14, { metrics: { amount_median: 0 } }), [], previousMonth('company', 49), true),
];

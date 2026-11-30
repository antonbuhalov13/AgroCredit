// Генератор отдельных синтетических заявок. Не подключается к базе.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const requireBackend = require('./lib/backend-paths.cjs')();
const { reference, readDictFile } = requireBackend('./reference');

const seed = 20261125;
const firstId = 20001;
const monthCounts = [300, 320, 340, 400, 450, 480, 430, 360, 460, 540, 500, 420];
const columns = [...reference.columns, 'purpose_details', 'profession_details',
  'profession_classification', 'company_industry_details', 'company_industry_classification'];
const outputFile = path.resolve(__dirname, '../data/demo_applications_5000.csv');

const products = {
  individual: {
    consumer: [1, 16, [12, 24, 36, 48, 60]],
    auto: [8, 36, [24, 36, 48, 60, 84]],
    mortgage: [40, 160, [120, 180, 240, 300]],
    education: [2, 12, [36, 60, 84, 120]],
    refinancing: [3, 22, [24, 36, 48, 60]],
    personal_farming: [2, 20, [12, 24, 36, 48, 60]],
  },
  company: {
    investment: [10, 35, [36, 48, 60, 84, 120]],
    working_capital: [3, 12, [6, 12, 18, 24]],
    equipment: [8, 25, [24, 36, 48, 60, 84]],
    seasonal: [3, 10, [6, 9, 12, 18]],
    commercial_mortgage: [20, 50, [60, 84, 120, 180]],
    refinancing: [5, 20, [24, 36, 48, 60]],
  },
};
const companyRevenueMillions = { micro: [2, 15], small: [15, 80], medium: [80, 350], large: [350, 900] };
const customNames = {
  profession: {
    yes: 'оператор системы полива сельхозкультур',
    no: 'монтажник городских лифтов',
    unsure: 'лаборант организации смешанного профиля',
  },
  company_industry: {
    yes: 'выращивание рассады овощных культур',
    no: 'ремонт городских лифтов',
    unsure: 'услуги организациям разных отраслей',
  },
};

function generate() {
  // Целочисленное обновление состояния даёт ту же последовательность при каждом запуске.
  let state = seed;
  const integer = (min, max) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return min + Math.floor(state / 2 ** 32 * (max - min + 1));
  };
  const pick = values => values[integer(0, values.length - 1)];
  function shuffle(values) {
    for (let i = values.length - 1; i > 0; i--) {
      const j = integer(0, i);
      [values[i], values[j]] = [values[j], values[i]];
    }
    return values;
  }

  const types = ['individual', 'company'];
  const otherIds = { individual: reference.other_profession_id, company: reference.other_company_industry_id };
  const dictionaries = {
    individual: readDictFile('professions.csv'),
    company: readDictFile('company_industries.csv'),
  };
  const pairs = {};
  const categories = {};
  for (const type of types) {
    pairs[type] = shuffle(Object.entries(reference.product_purposes[type])
      .flatMap(([product, purposes]) => purposes.map(purpose => [product, purpose])));
    categories[type] = shuffle(dictionaries[type].flatMap(({ id, is_agricultural: agricultural }) => {
      const weight = id === otherIds[type] ? 6 : agricultural ? 4 : 1;
      return Array(weight).fill(id);
    }));
  }

  const rows = [];
  const nextType = { individual: 0, company: 0 };
  const nextCustom = { individual: 0, company: 0 };
  for (const [monthIndex, count] of monthCounts.entries()) {
    const start = new Date(Date.UTC(2025, 10 + monthIndex, 1));
    const year = start.getUTCFullYear();
    const month = start.getUTCMonth() + 1;
    const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const monthName = start.toISOString().slice(0, 7);
    const individuals = count * 7 / 10; // Целые числа, 70% физлиц в каждом месяце.
    const monthTypes = shuffle([...Array(individuals).fill('individual'), ...Array(count - individuals).fill('company')]);
    for (const [i, type] of monthTypes.entries()) {
      const index = nextType[type]++;
      const [product, purpose] = pairs[type][index % pairs[type].length];
      const category = categories[type][index % categories[type].length];
      const [low, high, terms] = products[type][product];
      const day = i === 0 ? 1 : i === count - 1 ? days : integer(1, days);
      const row = {
        id: firstId + rows.length, client_type: type, product_type: product, purpose,
        region: pick(reference.regions), loan_term: pick(terms),
        created_at: `${monthName}-${String(day).padStart(2, '0')}`,
      };
      if (purpose === 'other') {
        row.purpose_details = `СИНТЕТИКА: дополнительная цель для продукта «${reference.products[type][product]}»`;
      }

      let rubles;
      const categoryField = type === 'individual' ? 'profession' : 'company_industry';
      row[categoryField] = category;
      if (type === 'individual') {
        const income = integer(35, 160) * 1000;
        row.workplace = `СИНТЕТИКА: организация ${row.id}`;
        row.income = index % 97 === 0 ? 0 : income;
        rubles = income * integer(low, high);
      } else {
        row.company_size = pick(Object.keys(reference.company_sizes));
        const revenue = integer(...companyRevenueMillions[row.company_size]) * 1000000;
        row.company_revenue = index % 101 === 0 ? 0 : revenue;
        rubles = revenue * integer(low, high) / 100;
      }
      // Рубли и копейки формируются отдельно. Нули дохода и выручки — учебные граничные случаи.
      row.loan_amount = `${rubles}.${String(integer(0, 99)).padStart(2, '0')}`;
      if (category === otherIds[type]) {
        const answer = ['yes', 'yes', 'no', 'unsure'][nextCustom[type]++ % 4];
        row[`${categoryField}_classification`] = answer;
        row[`${categoryField}_details`] = `СИНТЕТИКА: ${customNames[categoryField][answer]}`;
      }
      rows.push(row);
    }
  }
  return rows;
}

function toCsv(rows) {
  const escape = value => {
    const text = String(value ?? '');
    return /[;"\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
  };
  return '\uFEFF' + [columns.join(';'), ...rows.map(row => columns.map(key => escape(row[key])).join(';'))]
    .join('\r\n') + '\r\n';
}

if (require.main === module) {
  const rows = generate();
  const csv = toCsv(rows);
  fs.writeFileSync(outputFile, csv, 'utf8');
  const hash = createHash('sha256').update(csv).digest('hex');
  console.log(`Создано ${rows.length} заявок, seed ${seed}, ${Buffer.byteLength(csv)} байт.`);
  console.log('SHA-256: ' + hash);
}

module.exports = { generate, toCsv, columns, outputFile };

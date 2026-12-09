const months = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const numbers = new Intl.NumberFormat('ru-RU');
const rubles = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', minimumFractionDigits: 0, maximumFractionDigits: 2 });
const percentages = new Intl.NumberFormat('ru-RU', { style: 'percent', maximumFractionDigits: 1 });
const decimals = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
const points = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1, signDisplay: 'exceptZero' });
const metrics = document.querySelector('#metrics');
const trend = document.querySelector('#trend');
const regions = document.querySelector('#regions');
const filters = document.querySelector('#filters');
const fields = filters.elements;
const filterError = document.querySelector('#filter-error');
const categoryLabel = document.querySelector('#category-label');
const detailButtons = document.querySelectorAll('.detail-modes button');
const details = document.querySelector('#details');
const detailsGuide = document.querySelector('#details-guide');
const detailsNote = document.querySelector('#details-note');
const structureButton = document.querySelector('[data-view="structure"]');
const summary = document.querySelector('#selection-summary');
const charts = document.querySelector('#charts');
const detailsPanel = document.querySelector('#details-panel');
const emptyResults = document.querySelector('#empty-results');
const announcement = document.querySelector('#announcement');
const explanation = document.querySelector('#explanation');
const explanationStatus = document.querySelector('#explanation-status');
const explanationSummary = document.querySelector('#explanation-summary');
const explanationObservation = document.querySelector('#explanation-observation');
const observationText = document.querySelector('#observation-text');
const observationSource = document.querySelector('#observation-source');
const explanationActions = document.querySelector('#explanation-actions');
const copyExplanation = document.querySelector('#copy-explanation');
const copyStatus = document.querySelector('#explanation-copy-status');
const refreshExplanation = document.querySelector('#refresh-explanation');
const exportsPanel = document.querySelector('#analytics-exports');
let groups = overviewDemo.groups;
let defaultPeriod = ['0', '5'];
let pendingRequest;
let appliedFilters;
let currentData;
let reportSnapshot;
let detailView = 'monthly';

const detailGuides = {
   monthly: 'Сравните, сколько заявок поступило в каждом месяце. Если в одни и те же месяцы заявок обычно больше, на это время можно выделить больше сотрудников для их обработки.',
   category: {
      individual: 'Посмотрите, от людей каких профессий поступило больше всего заявок. Например, выберите в фильтре «Агроном» и откройте «Цели», чтобы узнать, на что агрономы просят кредит.',
      company: 'Посмотрите, из каких отраслей сельского хозяйства поступило больше заявок. Выберите интересующую сферу в фильтре и откройте «Цели», чтобы узнать, на что этим предприятиям нужны деньги.',
   },
   purpose: 'Посмотрите, на что клиенты чаще всего просят деньги. По самым частым целям можно подготовить примеры расчёта кредита для консультаций.',
   product: 'Посмотрите, на какие виды кредитов подают больше всего заявок. Это поможет решить, условия каких кредитов сотрудникам стоит подробнее разбирать на консультациях.',
   structure: 'Сравните долю одной и той же группы в разные месяцы. Например, рост с 20 % до 30 % означает, что раньше на эту группу приходилось две заявки из десяти, а теперь три.',
};

const formatValue = (formatter, value, unit = '') => Number.isFinite(value) ? formatter.format(value) + unit : 'Нет данных';
const shareFraction = (percent) => Number.isFinite(percent) ? percent / 100 : null;
const escapeText = (text) => String(text).replace(/[&<>"']/g, (character) => ({
   '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);

function monthLabel(month, short = false) {
   if (typeof month === 'number') return short ? months[month].slice(0, 3) : months[month];
   const [year, index] = month.split('-');
   const name = months[Number(index) - 1];
   return short ? `${name.slice(0, 3)} ${year.slice(2)}` : `${name} ${year}`;
}

function renderTrend(monthly) {
   const step = Math.max(1, Math.ceil(Math.max(...monthly.map(({ count }) => count)) / 4));
   const baseline = 228;
   const points = monthly.map(({ month, count }, index) => ({
      x: monthly.length === 1 ? 292 : 52 + index * 480 / (monthly.length - 1),
      y: baseline - count * 200 / (step * 4),
      label: monthLabel(month, true),
      count,
   }));
   const grid = Array.from({ length: 5 }, (_, index) => {
      const y = baseline - index * 50;
      return `<line class="gridline" x1="49" x2="548" y1="${y}" y2="${y}"/>
         <text class="axis-label" x="39" y="${y + 5}" text-anchor="end">${index * step}</text>`;
   }).join('');
   const labelStep = Math.ceil(points.length / 6);
   const labels = points.filter((_, index) => index % labelStep === 0).map(({ x, label }) =>
      `<text class="axis-label" x="${x}" y="261" text-anchor="middle">${label}</text>`).join('');
   const line = points.map(({ x, y }) => `${x},${y}`).join(' ');
   const dots = points.map(({ x, y, label, count }) =>
      `<circle class="chart-point" cx="${x}" cy="${y}" r="3.5"><title>${label}: ${escapeText(count)}</title></circle>`
   ).join('');
   const description = monthly.map(({ month, count }) => `${monthLabel(month)}: ${count}`).join(', ');
   trend.innerHTML = `<svg viewBox="0 0 560 274" role="img" aria-label="Количество заявок по месяцам. ${escapeText(description)}">
      ${grid}
      <polyline class="chart-line" points="${line}"/>
      ${dots}${labels}
   </svg>`;
}

function monthlyDetails() {
   const server = agroApi.enabled;
   const individual = appliedFilters.type === 'individual';
   const financialLabel = individual ? 'Средний доход, ₽/мес.' : 'Средняя выручка, ₽/год';
   const headers = ['Месяц', 'Заявки', 'Изменение числа заявок', server ? 'Средняя сумма' : 'Медианная сумма'];
   if (server) headers.push('Изменение суммы', financialLabel, individual ? 'Изменение дохода' : 'Изменение выручки');
   const rows = currentData.monthly.map((row, index) => {
      const previous = currentData.monthly[index - 1]?.count;
      const change = server ? row.countChange : previous ? (row.count - previous) / previous : null;
      const cells = [monthLabel(row.month), numbers.format(row.count), formatValue(percentages, change),
         formatValue(rubles, server ? row.amountMean : row.amountMedian)];
      if (server) cells.push(formatValue(percentages, row.amountChange), formatValue(rubles, row.financialMean),
         formatValue(percentages, row.financialChange));
      return cells;
   });
   return { title: 'Итоги по месяцам', headers, rows };
}

function structureDetails() {
   const individual = appliedFilters.type === 'individual';
   return {
      title: 'Помесячная структура заявок',
      headers: ['Месяц', individual ? 'Профессия' : 'Сфера деятельности', 'Заявки', 'Доля в месяце', 'Изменение доли'],
      rows: currentData.structure.map((row) => [
         monthLabel(row.month), row.label, numbers.format(row.count), formatValue(percentages, row.share),
         formatValue(points, row.shareChange, ' п. п.'),
      ]),
   };
}

function distributionDetails() {
   const titles = {
      category: appliedFilters.type === 'individual' ? 'Распределение по профессиям' : 'Распределение по сферам',
      purpose: 'Распределение по целям кредита',
      product: 'Распределение по кредитным продуктам',
   };
   return {
      title: titles[detailView],
      headers: ['Категория', 'Заявки', 'Доля в выборке'],
      rows: currentData[detailView].map(({ label, count, share, leadingPurpose }) => [
         leadingPurpose ? label + ' (лидирующая цель)' : label, numbers.format(count), formatValue(percentages, share),
      ]),
   };
}

function renderDetails() {
   if (!currentData) return;
   detailsGuide.textContent = detailView === 'category' ? detailGuides.category[appliedFilters.type] : detailGuides[detailView];
   const monthly = detailView === 'monthly';
   const structure = detailView === 'structure';
   details.classList.toggle('distribution-table', !monthly && !structure);
   const partial = currentData.partialMonths || [];
   const notes = [];
   if (structure) notes.push('Изменение доли рассчитано к предыдущему календарному месяцу и указано в процентных пунктах.');
   if ((monthly || structure) && partial.length) notes.push(`Неполные месяцы сравнивайте с осторожностью: ${partial.map((month) => monthLabel(month)).join(', ')}.`);
   detailsNote.textContent = notes.join(' ');
   detailsNote.hidden = !notes.length;
   const { title, headers, rows } = monthly ? monthlyDetails() : structure ? structureDetails() : distributionDetails();
   const body = rows.map(([label, ...cells]) =>
      `<tr><th scope="row">${escapeText(label)}</th>${cells.map((cell) => `<td>${escapeText(cell)}</td>`).join('')}</tr>`
   ).join('');
   details.innerHTML = `<caption>${title}</caption>
      <thead><tr>${headers.map((header) => `<th scope="col">${header}</th>`).join('')}</tr></thead>
      <tbody>${body || `<tr><td colspan="${headers.length}">Нет данных</td></tr>`}</tbody>`;
}

function render(selection, data) {
   currentData = data;
   const { count } = data;
   const isIndividual = selection.type === 'individual';
   const countCard = [isIndividual ? 'Аграрные заявки' : 'Заявки сельхозпредприятий', numbers.format(count), 'За выбранный период'];
   const amountCard = ['Медианная сумма кредита', formatValue(rubles, data.amountMedian), 'Запрашиваемая сумма'];
   const cards = isIndividual
      ? [countCard, ['Доля аграрных заявок', formatValue(percentages, data.agriculturalShare), 'Среди всех заявок физлиц за тот же период и регион'], amountCard]
      : [countCard, amountCard, ['Медианная выручка', formatValue(rubles, data.revenueMedian), 'Годовая выручка предприятий']];
   if (agroApi.enabled) {
      cards.push(['Средняя сумма кредита', formatValue(rubles, data.amountMean), 'За выбранный период'],
         ['Средний срок кредита', formatValue(decimals, data.termMean, ' мес.'), 'За выбранный период']);
      if (isIndividual) {
         cards.push(
            ['Все заявки физлиц', formatValue(numbers, data.allIndividualCount), 'За тот же период и регион'],
            ['Средний доход', formatValue(rubles, data.financialMean, '/мес.'), 'Месячный доход аграрных физлиц'],
            ['Медианный доход', formatValue(rubles, data.financialMedian, '/мес.'), 'Месячный доход аграрных физлиц'],
            ['Среднее отношение суммы к доходу', formatValue(decimals, data.amountIncomeRatio, '×'),
               `Заявок с нулевым доходом, исключённых из расчёта: ${formatValue(numbers, data.ratioExcluded)}`],
         );
      } else {
         cards.push(['Средняя выручка', formatValue(rubles, data.financialMean, '/год'), 'Годовая выручка предприятий']);
      }
   }

   metrics.innerHTML = cards.map(([title, value, hint]) =>
      `<article class="metric"><h2>${title}</h2><strong>${value}</strong><p class="caption">${hint}</p></article>`
   ).join('');

   charts.hidden = !count;
   emptyResults.hidden = Boolean(count);
   detailsPanel.hidden = false;
   structureButton.hidden = !agroApi.enabled;
   if (count) {
      renderTrend(data.monthly);
      regions.innerHTML = data.region.map(({ label, count, share }) =>
         `<li><div class="rank-label"><span>${escapeText(label)}</span>
            <strong>${numbers.format(count)} · ${percentages.format(share)}</strong></div>
            <div class="bar" aria-hidden="true"><span style="width: ${share * 100}%"></span></div></li>`
      ).join('');
   }
   const start = monthLabel(selection.from);
   const period = selection.from === selection.to ? start : `${start} — ${monthLabel(selection.to)}`;
   const group = groups[selection.type];
   summary.textContent = [
      isIndividual ? 'Физлица' : 'Предприятия',
      agroApi.enabled ? period : `${period} 2026`,
      selection.region || 'Все регионы',
      group.categories[selection.category] || 'Все категории',
   ].join(' · ');
   announcement.textContent = `Показатели обновлены. Заявок: ${count}.`;
   renderDetails();
}

function setCategories(type) {
   const individual = type === 'individual';
   categoryLabel.textContent = individual ? 'Профессия' : 'Сфера деятельности';
   document.querySelector('[data-view="category"]').textContent = individual ? 'Профессии' : 'Сферы';
   fields.category.replaceChildren(
      new Option('Все категории', ''),
      ...Object.entries(groups[type].categories).map(([id, label]) => new Option(label, id)),
   );
}

function readFilters() {
   return {
      type: fields.client_type.value,
      from: agroApi.enabled ? fields.from.value : Number(fields.from.value),
      to: agroApi.enabled ? fields.to.value : Number(fields.to.value),
      region: fields.region.value,
      category: fields.category.value,
   };
}

function dimensionLabels(type, dimension) {
   const group = groups[type];
   if (dimension === 'profession' || dimension === 'company_industry') return group.categories;
   if (dimension === 'purpose') return group.purposes;
   if (dimension === 'product_type') return group.products;
   return {};
}

function rowLabel(type, dimension, category) {
   const labels = dimensionLabels(type, dimension);
   return Object.hasOwn(labels, category) ? labels[category] : category;
}

function mapAnalytics(response, type) {
   const { metrics, monthly, distributions } = response;
   const financial = type === 'individual' ? 'income' : 'revenue';
   const mapDimension = (dimension) => distributions.filter((row) => row.dimension === dimension)
      .map(({ category, count, share_pct, is_leading_purpose }) => ({
         label: rowLabel(type, dimension, category), count, share: shareFraction(share_pct), leadingPurpose: is_leading_purpose,
      }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'ru'));
   return {
      count: metrics.count,
      agriculturalShare: shareFraction(metrics.agricultural_share_pct),
      allIndividualCount: metrics.all_individual_count,
      amountMedian: metrics.amount_median,
      amountMean: metrics.amount_mean,
      termMean: metrics.term_mean,
      revenueMedian: metrics.revenue_median,
      financialMean: metrics[financial + '_mean'],
      financialMedian: metrics[financial + '_median'],
      amountIncomeRatio: metrics.amount_income_ratio_mean,
      ratioExcluded: metrics.ratio_excluded,
      partialMonths: response.meta?.partial_months || [],
      monthly: monthly.map((row) => ({
         month: row.month, count: row.count, countChange: shareFraction(row.count_change_pct), amountMean: row.amount_mean,
         amountChange: shareFraction(row.amount_change_pct), financialMean: row[financial + '_mean'],
         financialChange: shareFraction(row[financial + '_change_pct']),
      })),
      structure: (response.monthly_structure || []).map((row) => ({
         month: row.month, label: rowLabel(type, row.dimension, row.category),
         count: row.count, share: shareFraction(row.share_pct), shareChange: row.share_change_pp,
      })),
      region: mapDimension('region'),
      category: mapDimension(type === 'individual' ? 'profession' : 'company_industry'),
      purpose: mapDimension('purpose'),
      product: mapDimension('product_type'),
   };
}

function resetExplanation(hidden = true) {
   explanation.hidden = hidden;
   explanationStatus.textContent = '';
   explanationStatus.dataset.error = 'false';
   explanationSummary.replaceChildren();
   explanationObservation.hidden = explanationActions.hidden = true;
   copyExplanation.hidden = refreshExplanation.hidden = true;
   copyStatus.textContent = '';
   observationText.textContent = observationSource.textContent = '';
}

async function loadExplanation(snapshotId, controller) {
   resetExplanation(false);
   if (typeof snapshotId !== 'string' || !snapshotId) {
      explanationStatus.textContent = 'Сервер не предоставил пояснение для выбранной выборки.';
      return;
   }
   explanationStatus.textContent = 'Загружаем пояснение…';
   try {
      const result = await agroApi.getExplanation(snapshotId, controller.signal);
      if (controller.signal.aborted || controller !== pendingRequest) return;
      if (result.contract_version !== 'analytics-explanation-v2') {
         throw new Error('Сервер вернул неподдерживаемую версию пояснения.');
      }
      if (result.status === 'not_available') {
         explanationStatus.textContent = 'Пояснение недоступно для выбранной выборки.';
         return;
      }
      if (!['ok', 'fallback'].includes(result.status) || !Array.isArray(result.paragraphs)
         || !result.paragraphs.length || !result.paragraphs.every((paragraph) => typeof paragraph === 'string')) {
         throw new Error('Сервер вернул пояснение в неожиданном формате.');
      }
      explanationSummary.replaceChildren(...result.paragraphs.map((text) => {
         const paragraph = document.createElement('p');
         paragraph.textContent = text;
         return paragraph;
      }));
      explanationStatus.textContent = result.status === 'fallback' ? 'Показано шаблонное пояснение.' : '';
      copyExplanation.hidden = explanationActions.hidden = false;
      if (typeof result.observation?.paragraph === 'string' && result.observation.paragraph) {
         observationText.textContent = result.observation.paragraph;
         observationSource.textContent = result.source === 'model' ? 'С участием ИИ' : 'Шаблонное наблюдение';
         explanationObservation.hidden = false;
      }
   } catch (error) {
      if (controller.signal.aborted || controller !== pendingRequest) return;
      if (error.status === 410) {
         explanationStatus.textContent = 'Срок действия выборки истёк. Обновите аналитику, чтобы получить пояснение.';
         refreshExplanation.hidden = explanationActions.hidden = false;
      } else {
         explanationStatus.textContent = error.message;
      }
      explanationStatus.dataset.error = 'true';
   }
}

async function loadOverview(selection) {
   appliedFilters = selection;
   if (!agroApi.enabled) {
      render(selection, overviewDemo.summarize(selection));
      return;
   }
   pendingRequest?.abort();
   const controller = new AbortController();
   pendingRequest = controller;
   resetExplanation();
   exportsPanel.hidden = true;
   reportSnapshot = null;
   currentData = null;
   metrics.replaceChildren();
   charts.hidden = detailsPanel.hidden = emptyResults.hidden = true;
   summary.textContent = announcement.textContent = 'Загружаем аналитику…';
   const end = new Date(selection.to + '-01T00:00:00Z');
   end.setUTCMonth(end.getUTCMonth() + 1, 0);
   try {
      const result = await agroApi.getAnalytics({
         client_type: selection.type,
         date_from: selection.from + '-01',
         date_to: end.toISOString().slice(0, 10),
         region: selection.region || null,
         profession: selection.type === 'individual' && selection.category ? Number(selection.category) : null,
         company_industry: selection.type === 'company' && selection.category ? Number(selection.category) : null,
      }, controller.signal);
      if (controller.signal.aborted) return;
      render(selection, mapAnalytics(result, selection.type));
      // Отчёт использует тот же снимок, что и показатели на экране.
      if (result.filters) {
         reportSnapshot = result;
         exportsPanel.hidden = false;
      }
      void loadExplanation(result.snapshot_id, controller);
   } catch (error) {
      if (controller.signal.aborted) return;
      summary.textContent = announcement.textContent = '';
      filterError.textContent = error.message;
   }
}

async function initialize() {
   let regionNames = overviewDemo.regions;
   if (agroApi.enabled) {
      agroApi.setupNavigation();
      document.querySelector('#source-caption').textContent = 'Данные командного сервера · Для профессий и сфер из группы «Другое» связь с сельским хозяйством указывает сотрудник при вводе заявки.';
      const controls = Array.from(filters.elements);
      controls.forEach((control) => { control.disabled = true; });
      summary.textContent = 'Загружаем справочники…';
      try {
         const dictionaries = await agroApi.getDictionaries();
         const agricultural = (items, otherId, otherLabel) => Object.fromEntries(items.filter((item) => item.is_agricultural || item.id === otherId)
            .map(({ id, name }) => [id, id === otherId ? otherLabel : name]));
         groups = Object.fromEntries([
            ['individual', dictionaries.professions, dictionaries.other_profession_id, 'Другое (аграрные профессии)'],
            ['company', dictionaries.company_industries, dictionaries.other_company_industry_id, 'Другое (аграрные сферы)'],
         ].map(([type, items, otherId, otherLabel]) => [type, {
            categories: agricultural(items, otherId, otherLabel), products: dictionaries.products[type], purposes: dictionaries.purposes[type],
         }]));
         regionNames = dictionaries.regions;
         const today = new Date();
         const year = today.getFullYear();
         defaultPeriod = [`${year}-01`, `${year}-${String(today.getMonth() + 1).padStart(2, '0')}`];
         for (const select of [fields.from, fields.to]) {
            const years = [];
            for (let optionYear = year + 1; optionYear >= year - 9; optionYear--) {
               const group = document.createElement('optgroup');
               group.label = String(optionYear);
               group.append(...months.map((month, index) =>
                  new Option(`${month} ${optionYear}`, `${optionYear}-${String(index + 1).padStart(2, '0')}`)));
               years.push(group);
            }
            select.replaceChildren(...years);
         }
         controls.forEach((control) => { control.disabled = false; });
      } catch (error) {
         summary.textContent = '';
         filterError.textContent = `Не удалось загрузить справочники. ${error.message} Обновите страницу, чтобы повторить.`;
         return;
      }
   } else {
      for (const select of [fields.from, fields.to]) {
         select.replaceChildren(...months.map((month, index) => new Option(month, index)));
      }
   }
   fields.region.replaceChildren(new Option('Все регионы', ''), ...regionNames.map((name) => new Option(name, name)));
   [fields.from.value, fields.to.value] = defaultPeriod;
   setCategories(fields.client_type.value);
   loadOverview(readFilters());
}

filters.addEventListener('submit', (event) => {
   event.preventDefault();
   const selection = readFilters();
   if (selection.from > selection.to) {
      filterError.textContent = 'Начало периода должно быть не позже конца.';
      fields.to.focus();
      return;
   }
   filterError.textContent = '';
   loadOverview(selection);
});

filters.addEventListener('change', (event) => {
   if (event.target.name !== 'client_type') return;
   const type = fields.client_type.value;
   setCategories(type);
   fields.from.value = appliedFilters.from;
   fields.to.value = appliedFilters.to;
   fields.region.value = appliedFilters.region;
   filterError.textContent = '';
   loadOverview(readFilters());
});

document.querySelector('#reset-filters').addEventListener('click', () => {
   [fields.from.value, fields.to.value] = defaultPeriod;
   fields.region.value = '';
   fields.category.value = '';
   filterError.textContent = '';
   loadOverview(readFilters());
});

for (const button of detailButtons) {
   button.addEventListener('click', () => {
      detailView = button.dataset.view;
      for (const item of detailButtons) item.setAttribute('aria-pressed', String(item === button));
      renderDetails();
   });
}

refreshExplanation.addEventListener('click', () => filters.requestSubmit());
copyExplanation.addEventListener('click', async () => {
   const request = pendingRequest;
   const paragraphs = Array.from(explanationSummary.children, (paragraph) => paragraph.textContent);
   if (!explanationObservation.hidden) paragraphs.push(observationText.textContent, observationSource.textContent);
   try {
      await navigator.clipboard.writeText(paragraphs.join('\n\n'));
      if (request === pendingRequest) copyStatus.textContent = 'Пояснение скопировано.';
   } catch {
      if (request === pendingRequest) copyStatus.textContent = 'Выделите текст пояснения и скопируйте вручную.';
   }
});
for (const button of exportsPanel.querySelectorAll('[data-report]')) {
   button.addEventListener('click', () => {
      if (reportSnapshot) analyticsReports.download(button.dataset.report, reportSnapshot, rowLabel);
   });
}

initialize();

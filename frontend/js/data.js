// Небольшой демосправочник. Коды совпадают с контрактом API.
let catalog = {
   regions: ['Краснодарский край', 'Республика Татарстан', 'Ростовская область', 'Алтайский край'],
   products: {
      "individual": {
         "consumer": "Потребительский кредит",
         "auto": "Автокредит",
         "mortgage": "Ипотечный кредит",
         "education": "Образовательный кредит",
         "refinancing": "Рефинансирование кредитов",
         "personal_farming": "Кредит на личное подсобное хозяйство"
      },
      "company": {
         "investment": "Инвестиционный кредит",
         "working_capital": "Кредит на оборотные средства",
         "equipment": "Кредит на сельхозтехнику и оборудование",
         "seasonal": "Кредит на сезонные работы",
         "commercial_mortgage": "Кредит на коммерческую недвижимость",
         "refinancing": "Рефинансирование бизнес-кредитов"
      }
   },
   purposes: {
      "individual": {
         "home_repair": "Ремонт жилья",
         "car_purchase": "Покупка автомобиля",
         "education": "Образование",
         "home_purchase": "Покупка жилья",
         "home_construction": "Строительство жилого дома",
         "loan_refinancing": "Погашение действующих кредитов",
         "livestock_purchase": "Покупка сельскохозяйственных животных",
         "farm_supplies": "Покупка кормов, семян и инвентаря",
         "other": "Другое"
      },
      "company": {
         "equipment_purchase": "Покупка сельскохозяйственной техники",
         "sowing": "Подготовка к посевной",
         "working_capital": "Пополнение оборотных средств",
         "equipment_modernization": "Модернизация оборудования",
         "farm_construction": "Строительство сельскохозяйственных объектов",
         "seed_fertilizer_purchase": "Покупка семян и удобрений",
         "harvesting": "Проведение уборочных работ",
         "feed_purchase": "Закупка кормов",
         "business_property_purchase": "Покупка коммерческой недвижимости",
         "loan_refinancing": "Погашение действующих кредитов",
         "other": "Другое"
      }
   },
   product_purposes: {
      "individual": {
         "consumer": [
            "home_repair",
            "car_purchase",
            "education",
            "other"
         ],
         "auto": [
            "car_purchase",
            "other"
         ],
         "mortgage": [
            "home_purchase",
            "home_construction",
            "other"
         ],
         "education": [
            "education",
            "other"
         ],
         "refinancing": [
            "loan_refinancing",
            "other"
         ],
         "personal_farming": [
            "livestock_purchase",
            "farm_supplies",
            "other"
         ]
      },
      "company": {
         "investment": [
            "equipment_purchase",
            "equipment_modernization",
            "farm_construction",
            "other"
         ],
         "working_capital": [
            "sowing",
            "working_capital",
            "seed_fertilizer_purchase",
            "feed_purchase",
            "other"
         ],
         "equipment": [
            "equipment_purchase",
            "equipment_modernization",
            "other"
         ],
         "seasonal": [
            "sowing",
            "seed_fertilizer_purchase",
            "harvesting",
            "other"
         ],
         "commercial_mortgage": [
            "business_property_purchase",
            "other"
         ],
         "refinancing": [
            "loan_refinancing",
            "other"
         ]
      }
   },
   professions: {
      1: 'Агроном', 2: 'Механизатор сельскохозяйственной техники', 3: 'Животновод', 4: 'Фермер',
      5: 'Учитель', 6: 'Программист', 7: 'Врач', 8: 'Парикмахер', 9: 'Ветеринарный врач сельскохозяйственных животных',
      10: 'Зоотехник', 11: 'Птицевод', 12: 'Пчеловод', 13: 'Ветеринарный врач домашних животных',
      14: 'Автомеханик легковых автомобилей', 15: 'Бухгалтер', 16: 'Водитель легкового такси', 17: 'Другое',
   },
   other_profession_id: 17,
   industries: {
      1: 'Растениеводство', 2: 'Животноводство', 3: 'Смешанное сельское хозяйство',
      4: 'Переработка сельскохозяйственного сырья', 5: 'Торговля сельскохозяйственной продукцией',
      6: 'Производство сельскохозяйственной техники', 7: 'Другое',
   },
   other_company_industry_id: 7,
   sizes: { micro: 'Микро', small: 'Малое', medium: 'Среднее', large: 'Крупное' },
};

const columns = [
   'id', 'client_type', 'product_type', 'region', 'profession', 'workplace', 'income',
   'company_industry', 'company_size', 'company_revenue', 'loan_amount', 'loan_term', 'purpose', 'created_at',
];
const extendedColumns = [...columns, 'purpose_details', 'profession_details', 'profession_classification',
   'company_industry_details', 'company_industry_classification'];
const individualFields = ['profession', 'profession_details', 'profession_classification', 'workplace', 'income'];
const companyFields = ['company_industry', 'company_industry_details', 'company_industry_classification', 'company_size', 'company_revenue'];
const categories = { individual: 'profession', company: 'company_industry' };
const money = /^\d+(\.\d{1,2})?$/;
const positiveInteger = (value) => /^\d+$/.test(value) && Number(value) > 0 && Number(value) <= 2147483647;
const purposeKey = (text) => text.normalize('NFKC').toLowerCase().replaceAll('ё', 'е').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const issue = (field, message) => ({ field, message });

function validateCustomCategory(record, field, otherId, label) {
   const details = record[`${field}_details`];
   const classification = record[`${field}_classification`];
   if (Number(record[field]) !== otherId) {
      return details || classification ? issue(field, 'Дополнительные поля заполняются только при выборе «Другое».') : null;
   }
   const text = typeof details === 'string' ? details.trim() : '';
   const length = [...text].length;
   if (length < 2 || length > 200 || /[\p{Cc}\p{Cf}]/u.test(text)) {
      return issue(`${field}_details`, `Укажите ${label}: от 2 до 200 символов, без переносов строк и управляющих символов.`);
   }
   if (!['yes', 'no', 'unsure'].includes(classification)) {
      return issue(`${field}_classification`, 'Укажите связь с сельским хозяйством: Да, Нет или Не уверен.');
   }
   return null;
}

function validate(record) {
   return validateApplicationFields(record)?.message || '';
}

function validateApplicationFields(record) {
   const type = record.client_type;
   if (!Object.hasOwn(catalog.products, type)) return issue('client_type', 'Укажите тип заявителя individual или company.');
   if (!catalog.regions.includes(record.region)) return issue('region', 'Выберите регион из справочника.');
   if (!Object.hasOwn(catalog.products[type], record.product_type)) return issue('product_type', 'Проверьте кредитный продукт для выбранного типа.');
   if (!Object.hasOwn(catalog.purposes[type], record.purpose)) return issue('purpose', 'Проверьте цель кредита для выбранного типа.');
   const allowed = catalog.product_purposes[type][record.product_type] || [];
   if (!allowed.includes(record.purpose)) return issue('purpose', 'Цель не соответствует выбранному кредитному продукту.');
   if (record.purpose === 'other') {
      const text = typeof record.purpose_details === 'string' ? record.purpose_details.trim() : '';
      const length = [...text].length;
      if (length < 3 || length > 200 || /[\p{Cc}\p{Cf}]/u.test(text)) {
         return issue('purpose_details', 'Укажите свою цель: от 3 до 200 символов, без переносов строк и управляющих символов.');
      }
      const known = Object.values(catalog.purposes).flatMap((items) => Object.entries(items))
         .find(([code, label]) => code !== 'other' && [code, label].some((value) => purposeKey(value) === purposeKey(text)));
      if (known && !allowed.includes(known[0])) return issue('purpose_details', 'Указанная цель не соответствует выбранному кредитному продукту.');
   } else if (record.purpose_details) {
      return issue('purpose_details', 'Своя цель заполняется только при выборе «Другое».');
   }
   if (!money.test(record.loan_amount) || !Number.isFinite(Number(record.loan_amount)) || Number(record.loan_amount) <= 0) {
      return issue('loan_amount', 'Сумма кредита должна быть больше нуля. Допускается до двух знаков после разделителя.');
   }
   if (!positiveInteger(record.loan_term)) return issue('loan_term', 'Укажите положительный целый срок в месяцах.');
   const otherFields = type === 'individual' ? companyFields : individualFields;
   const unexpected = otherFields.find((field) => record[field]);
   if (unexpected) return issue(unexpected, 'Оставьте поля другого типа заявителя пустыми.');
   if (type === 'individual') {
      if (!Object.hasOwn(catalog.professions, record.profession)) return issue('profession', 'Проверьте ID профессии в справочнике.');
      const problem = validateCustomCategory(record, 'profession', catalog.other_profession_id, 'профессию');
      if (problem) return problem;
      if (!record.workplace || record.workplace !== record.workplace.trim()) return issue('workplace', 'Укажите место работы без пробелов по краям.');
      if (!money.test(record.income) || !Number.isFinite(Number(record.income))) {
         return issue('income', 'Укажите месячный доход. Допускается ноль и до двух знаков после разделителя.');
      }
   } else {
      if (!Object.hasOwn(catalog.industries, record.company_industry)) return issue('company_industry', 'Проверьте ID сферы в справочнике.');
      const problem = validateCustomCategory(record, 'company_industry', catalog.other_company_industry_id, 'сферу деятельности');
      if (problem) return problem;
      if (!Object.hasOwn(catalog.sizes, record.company_size)) return issue('company_size', 'Выберите размер предприятия.');
      if (!money.test(record.company_revenue) || !Number.isFinite(Number(record.company_revenue))) {
         return issue('company_revenue', 'Укажите годовую выручку. Допускается ноль и до двух знаков после разделителя.');
      }
   }
   return null;
}

function parseLine(line, row) {
   // Поддерживаем разделитель в кавычках и удвоенные кавычки внутри поля.
   if (!/^(?:"(?:[^"]|"")*"|[^;"]*)(?:;(?:"(?:[^"]|"")*"|[^;"]*))*$/.test(line)) {
      throw new Error(`Строка ${row}: некорректные кавычки.`);
   }
   return Array.from((';' + line).matchAll(/;("(?:[^"]|"")*"|[^;"]*)/g), ([, cell]) =>
      cell.startsWith('"') ? cell.slice(1, -1).replaceAll('""', '"') : cell);
}

function parseCsvRows(text) {
   const lines = text.split(/\r?\n/);
   while (lines.at(-1) === '') lines.pop();
   if (!lines.length) throw new Error('CSV-файл пуст. Скачайте шаблон и добавьте заявки.');
   const header = parseLine(lines[0], 1);
   if (header.length < columns.length || header.length > extendedColumns.length
      || !header.every((name, index) => name === extendedColumns[index])) {
      throw new Error('Заголовок CSV не совпадает с шаблоном. Проверьте порядок столбцов и разделитель «;».');
   }
   if (lines.length === 1) throw new Error('В CSV есть только заголовок. Добавьте хотя бы одну заявку.');
   return lines.slice(1).map((line, index) => {
      const row = index + 2;
      if (!line) throw new Error(`Строка ${row}: пустая строка внутри файла.`);
      const cells = parseLine(line, row);
      if (cells.length !== header.length) throw new Error(`Строка ${row}: ожидается ${header.length} столбцов, найдено ${cells.length}.`);
      return { row, record: Object.fromEntries(header.map((name, position) => [name, cells[position]])) };
   });
}

function checkCsv(rows) {
   const acceptedRows = [];
   const seen = new Set();
   const errors = [];
   for (const { row, record } of rows) {
      const date = new Date(record.created_at + 'T00:00:00Z');
      const validDate = /^\d{4}-\d{2}-\d{2}$/.test(record.created_at) && !record.created_at.startsWith('0000')
         && Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === record.created_at;
      const reason = !positiveInteger(record.id) || record.id.startsWith('0') ? 'Проверьте ID заявки.'
         : !validDate ? 'Проверьте дату в формате ГГГГ-ММ-ДД.'
         : validate(record) || (seen.has(record.id) ? 'Повтор ID внутри файла.' : '');
      if (reason) errors.push({ row, reason });
      else {
         acceptedRows.push({ row, id: record.id });
         seen.add(record.id);
      }
   }
   return { accepted: acceptedRows.length, rejected: errors.length, errors, acceptedRows };
}

function importedRows(rows, result) {
   const { accepted, rejected, errors, errors_truncated } = result;
   if (!accepted) return [];
   // Этот ответ API перечисляет только отклонения. Дополнение достоверно при полном списке.
   if (errors_truncated || errors.length !== rejected || accepted + rejected !== rows.length) return null;
   const rejectedRows = new Set(errors.map(({ row }) => row));
   const imported = rows.filter(({ row }) => !rejectedRows.has(row)).map(({ row, record }) => ({ row, id: record.id }));
   return imported.length === accepted ? imported : null;
}

const application = document.querySelector('#application');
const upload = document.querySelector('#upload');
const fileInput = document.querySelector('#csv-file');
const browseFile = document.querySelector('#browse-csv-file');
const fileName = document.querySelector('#csv-file-name');
const clearFile = document.querySelector('#clear-csv-file');
const applicationResult = document.querySelector('#application-result');
const applicationSubmit = document.querySelector('#application-submit');
const uploadSubmit = document.querySelector('#upload-submit');
const uploadResult = document.querySelector('#upload-result');
const errorTable = document.querySelector('#upload-errors');
const errorRows = errorTable.querySelector('tbody');
const acceptedPanel = document.querySelector('#upload-accepted');
const acceptedTitle = document.querySelector('#accepted-title');
const acceptedTableRows = acceptedPanel.querySelector('tbody');
const acceptedPages = document.querySelector('#accepted-pages');
const acceptedPrevious = document.querySelector('#accepted-prev');
const acceptedNext = document.querySelector('#accepted-next');
const acceptedRange = document.querySelector('#accepted-range');
const uploadFollowup = document.querySelector('#upload-followup');
const pageSize = 50;
let acceptedRows = [];
let acceptedPage = 0;
const applicationIssues = new Map();
let applicationRevision = 0;
application.noValidate = true;

function showResult(target, message, error = false) {
   target.textContent = message;
   target.dataset.error = String(error);
}

function clearApplicationIssue(control) {
   const current = applicationIssues.get(control);
   if (!current) return;
   current.element.remove();
   control.removeAttribute('aria-invalid');
   if (current.describedBy) control.setAttribute('aria-describedby', current.describedBy);
   else control.removeAttribute('aria-describedby');
   applicationIssues.delete(control);
}

function showApplicationIssues(issues) {
   const unmapped = [];
   for (const { field, message } of issues) {
      if (!message) continue;
      const key = /^(profession|company_industry)(?:_details)?$/.test(field)
         ? field.replace(/_details$/, '') + '_name' : field;
      const control = application.elements.namedItem(key);
      const label = control?.closest?.('label.field');
      if (!label || control.matches(':disabled')) {
         unmapped.push(message);
         continue;
      }
      if (applicationIssues.has(control)) continue;
      const element = document.createElement('small');
      element.id = 'application-error-' + control.name;
      element.className = 'field-error';
      element.textContent = message;
      const describedBy = control.getAttribute('aria-describedby');
      control.setAttribute('aria-invalid', 'true');
      control.setAttribute('aria-describedby', [describedBy, element.id].filter(Boolean).join(' '));
      label.append(element);
      applicationIssues.set(control, { element, describedBy });
   }
   const first = applicationIssues.keys().next().value;
   const summary = first ? 'Проверьте выделенные поля.' : 'Не удалось проверить заявку.';
   showResult(applicationResult, [summary, ...unmapped].join(' '), true);
   first?.focus();
}

function fillSelect(field, entries) {
   application.elements[field].replaceChildren(new Option('Выберите значение', ''), ...entries.map(([value, label]) => new Option(label, value)));
}

const categoryKey = (text) => text.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase().replaceAll('ё', 'е');

function categoryOptions(field) {
   const source = field === 'profession' ? catalog.professions : catalog.industries;
   return Object.entries(source).filter(([id]) => Number(id) !== catalog[`other_${field}_id`]);
}

function findCategory(field, text) {
   const key = categoryKey(text);
   return categoryOptions(field).find(([, label]) => categoryKey(label) === key);
}

function setCategoryClassification(type, field) {
   const text = application.elements[`${field}_name`].value;
   const key = categoryKey(text);
   const custom = application.elements.client_type.value === type && [...key].length >= 2 && !findCategory(field, text);
   const classification = application.elements[`${field}_classification`];
   document.querySelector(`#${field.replaceAll('_', '-')}-extra`).hidden = !custom;
   classification.disabled = !custom;
   classification.required = custom;
   if (!custom || classification.dataset.category !== key) classification.value = '';
   classification.dataset.category = custom ? key : '';
}

function applyCategoryToRecord(record) {
   const field = categories[record.client_type];
   const inputName = `${field}_name`;
   const text = (record[inputName] || '').trim();
   delete record[inputName];
   const known = findCategory(field, text);
   if (known) {
      record[field] = known[0];
      delete record[`${field}_classification`];
   } else {
      record[field] = catalog[`other_${field}_id`];
      record[`${field}_details`] = text;
   }
}

function setApplicant() {
   const type = application.elements.client_type.value;
   for (const group of ['individual', 'company']) {
      const fieldset = document.querySelector('#' + group + '-fields');
      fieldset.hidden = fieldset.disabled = group !== type;
   }
   fillSelect('product_type', Object.entries(catalog.products[type]));
   for (const [group, field] of Object.entries(categories)) {
      application.elements[`${field}_name`].value = '';
      setCategoryClassification(group, field);
   }
   setProduct();
}

function setPurpose() {
   const custom = application.elements.purpose.value === 'other';
   const input = application.elements.purpose_details;
   document.querySelector('#purpose-details-field').hidden = !custom;
   input.disabled = !custom;
   input.required = custom;
   if (!custom) input.value = '';
}

function setProduct() {
   const type = application.elements.client_type.value;
   const product = application.elements.product_type.value;
   const allowed = catalog.product_purposes[type][product] || [];
   fillSelect('purpose', allowed.map((code) => [code, catalog.purposes[type][code]]));
   application.elements.purpose.disabled = !product;
   setPurpose();
   document.querySelector('#purpose-help').textContent = product
      ? `Укажите цель, связанную с продуктом «${catalog.products[type][product]}».`
      : 'Сначала выберите кредитный продукт.';
}

async function initializeApplication() {
   if (agroApi.enabled) {
      agroApi.setupNavigation();
      document.querySelector('#data-intro').textContent = 'Добавьте заявку или импортируйте CSV.';
      applicationSubmit.textContent = 'Сохранить заявку';
      uploadSubmit.textContent = 'Загрузить CSV';
      const typeSelect = application.elements.client_type;
      applicationSubmit.disabled = typeSelect.disabled = true;
      showResult(applicationResult, 'Загружаем справочники…');
      try {
         const result = await agroApi.getDictionaries();
         if (!result.product_purposes) throw new Error('Обновите сервер: отсутствуют правила соответствия целей продуктам.');
         if (!Number.isInteger(result.other_profession_id) || !result.professions.some(item => item.id === result.other_profession_id)) {
            throw new Error('Обновите сервер и выполните миграции для варианта профессии «Другое».');
         }
         if (!Number.isInteger(result.other_company_industry_id) || !result.company_industries.some(item => item.id === result.other_company_industry_id)) {
            throw new Error('Обновите сервер и выполните миграции для варианта сферы деятельности «Другое».');
         }
         const names = (items) => Object.fromEntries(items.map(({ id, name }) => [id, name]));
         catalog = {
            regions: result.regions,
            products: result.products,
            purposes: result.purposes,
            product_purposes: result.product_purposes,
            professions: names(result.professions),
            other_profession_id: result.other_profession_id,
            industries: names(result.company_industries),
            other_company_industry_id: result.other_company_industry_id,
            sizes: result.company_sizes,
         };
      } catch (error) {
         showResult(applicationResult, `Не удалось загрузить справочники. ${error.message} Обновите страницу, чтобы повторить.`, true);
         return;
      }
      applicationSubmit.disabled = typeSelect.disabled = false;
      showResult(applicationResult, '');
   }
   fillSelect('region', catalog.regions.map((region) => [region, region]));
   for (const field of Object.values(categories)) {
      const suggestions = document.querySelector(`#${field.replaceAll('_', '-')}-options`);
      suggestions.replaceChildren(...categoryOptions(field).map(([, label]) => new Option(label, label)));
   }
   fillSelect('company_size', Object.entries(catalog.sizes));
   setApplicant();
}

application.elements.client_type.addEventListener('change', setApplicant);
application.elements.product_type.addEventListener('change', setProduct);
application.elements.purpose.addEventListener('change', setPurpose);
for (const [type, field] of Object.entries(categories)) {
   const input = application.elements[`${field}_name`];
   const updateClassification = () => setCategoryClassification(type, field);
   input.addEventListener('input', updateClassification);
   input.addEventListener('change', updateClassification);
}
application.addEventListener('input', (event) => {
   applicationRevision++;
   clearApplicationIssue(event.target);
   if (!applicationSubmit.disabled) showResult(applicationResult, '');
});
application.addEventListener('change', (event) => {
   applicationRevision++;
   for (const control of applicationIssues.keys()) {
      if (control === event.target || control.matches(':disabled') || event.target.name === 'client_type'
         || (event.target.name === 'product_type' && ['purpose', 'purpose_details'].includes(control.name))) {
         clearApplicationIssue(control);
      }
   }
   if (!applicationSubmit.disabled) showResult(applicationResult, '');
});
application.addEventListener('submit', async (event) => {
   event.preventDefault();
   if (applicationSubmit.disabled) return;
   for (const control of applicationIssues.keys()) clearApplicationIssue(control);
   const required = Array.from(application.elements).filter((control) => control.willValidate && control.validity.valueMissing)
      .map((control) => issue(control.name, control.tagName === 'SELECT' ? 'Выберите значение.' : 'Заполните поле.'));
   if (required.length) {
      showApplicationIssues(required);
      return;
   }
   const record = Object.fromEntries(new FormData(application));
   for (const field of ['loan_amount', 'income', 'company_revenue']) {
      if (Object.hasOwn(record, field)) record[field] = record[field].trim().replace(',', '.');
   }
   applyCategoryToRecord(record);
   const problem = validateApplicationFields(record);
   if (problem) {
      showApplicationIssues([problem]);
      return;
   }
   if (!agroApi.enabled) {
      showResult(applicationResult, 'Заявка прошла проверку в деморежиме.');
      return;
   }
   for (const field of ['loan_term', 'profession', 'company_industry']) {
      if (Object.hasOwn(record, field)) record[field] = Number(record[field]);
   }
   applicationSubmit.disabled = true;
   const revision = applicationRevision;
   showResult(applicationResult, 'Сохраняем заявку…');
   try {
      const { id } = await agroApi.submitApplication(record);
      showResult(applicationResult, `Заявка сохранена. Номер: ${id}.`);
   } catch (error) {
      if (revision === applicationRevision && error.issues?.length) showApplicationIssues(error.issues);
      else showResult(applicationResult, error.message, true);
   } finally {
      applicationSubmit.disabled = false;
   }
});

const modeButtons = document.querySelectorAll('.modes button');
for (const button of modeButtons) {
   button.addEventListener('click', () => {
      for (const item of modeButtons) {
         item.setAttribute('aria-pressed', String(item === button));
         document.getElementById(item.getAttribute('aria-controls')).hidden = item !== button;
      }
   });
}

function clearUploadDetails() {
   errorTable.hidden = true;
   errorRows.replaceChildren();
   acceptedPanel.hidden = true;
   uploadFollowup.hidden = true;
   acceptedPanel.open = false;
   acceptedRows = [];
   acceptedPage = 0;
   acceptedTableRows.replaceChildren();
   browseFile.removeAttribute('aria-invalid');
}

function renderAcceptedPage() {
   const start = acceptedPage * pageSize;
   const end = Math.min(start + pageSize, acceptedRows.length);
   acceptedTableRows.replaceChildren();
   for (const { row, id } of acceptedRows.slice(start, end)) {
      const entry = acceptedTableRows.insertRow();
      entry.insertCell().textContent = row;
      entry.insertCell().textContent = id;
   }
   acceptedPrevious.disabled = start === 0;
   acceptedNext.disabled = end === acceptedRows.length;
   acceptedPages.hidden = acceptedRows.length <= pageSize;
   acceptedRange.textContent = `${start + 1}–${end} из ${acceptedRows.length}`;
}

acceptedPrevious.addEventListener('click', () => {
   acceptedPage--;
   renderAcceptedPage();
});
acceptedNext.addEventListener('click', () => {
   acceptedPage++;
   renderAcceptedPage();
});

function resetUploadResult() {
   const file = fileInput.files[0];
   fileName.textContent = file?.name ?? 'Файл не выбран';
   fileName.title = file?.name ?? '';
   clearFile.hidden = !file;
   clearUploadDetails();
   showResult(uploadResult, '');
}

browseFile.addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', resetUploadResult);
clearFile.addEventListener('click', () => {
   fileInput.value = '';
   resetUploadResult();
   browseFile.focus();
});
upload.noValidate = true;
upload.addEventListener('submit', async (event) => {
   event.preventDefault();
   if (uploadSubmit.disabled) return;
   clearUploadDetails();
   const file = fileInput.files[0];
   if (!file || !/\.csv$/i.test(file.name) || file.size > 5 * 1024 * 1024) {
      showResult(uploadResult, file ? 'Выберите CSV-файл размером до 5 МБ.' : 'Выберите CSV-файл для проверки.', true);
      browseFile.setAttribute('aria-invalid', 'true');
      browseFile.focus();
      return;
   }
   uploadSubmit.disabled = browseFile.disabled = clearFile.disabled = true;
   showResult(uploadResult, agroApi.enabled ? 'Загружаем файл…' : 'Проверяем файл…');
   try {
      const bytes = await file.arrayBuffer();
      let text;
      try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
      catch { throw new Error('Сохраните CSV в кодировке UTF-8.'); }
      const rows = parseCsvRows(text);
      const result = agroApi.enabled ? await agroApi.uploadCsv(file) : checkCsv(rows);
      if (!Number.isSafeInteger(result?.accepted) || result.accepted < 0 || !Array.isArray(result.errors)) {
         throw new Error('Сервер не вернул результат импорта в ожидаемом формате.');
      }
      const { accepted, errors, rejected = errors.length } = result;
      const limit = 200;
      const note = rejected > Math.min(errors.length, limit) ? ' Показана часть ошибок.' : '';
      const action = agroApi.enabled ? 'Загружены' : 'Прошли проверку';
      const confirmed = agroApi.enabled ? importedRows(rows, { ...result, rejected }) : result.acceptedRows;
      const acceptedNote = confirmed === null ? ' Номера загруженных строк недоступны в ответе сервера.' : '';
      showResult(uploadResult, `${action}: ${accepted}. Отклонены: ${rejected}.${note}${acceptedNote}`, !accepted && rejected > 0);
      for (const { row, reason, message } of errors.slice(0, limit)) {
         const entry = errorRows.insertRow();
         entry.insertCell().textContent = row;
         entry.insertCell().textContent = reason || message;
      }
      errorTable.hidden = errors.length === 0;
      uploadFollowup.hidden = !agroApi.enabled || !accepted;
      if (confirmed?.length) {
         acceptedRows = confirmed;
         acceptedTitle.textContent = `${agroApi.enabled ? 'Загруженные строки' : 'Строки, прошедшие проверку'} (${acceptedRows.length})`;
         acceptedPanel.hidden = false;
         renderAcceptedPage();
      }
   } catch (error) {
      showResult(uploadResult, error.message, true);
      browseFile.setAttribute('aria-invalid', 'true');
   } finally {
      uploadSubmit.disabled = browseFile.disabled = clearFile.disabled = false;
   }
});

initializeApplication();

document.querySelector('#download-template').addEventListener('click', () => {
   const example = [
      extendedColumns.join(';'),
      '1;individual;consumer;Краснодарский край;17;Демо-ферма;65000;;;;480000;24;home_repair;2026-03-01;;Оператор доильной установки;yes;;',
      '2;company;investment;Алтайский край;;;;7;small;19600000;4200000;36;other;2026-03-02;Строительство зернохранилища;;;Выращивание грибов;yes',
   ].join('\r\n');
   const url = URL.createObjectURL(new Blob(['\uFEFF', example, '\r\n'], { type: 'text/csv;charset=utf-8' }));
   const link = document.createElement('a');
   link.href = url;
   link.download = 'agrocredit-template.csv';
   link.click();
   setTimeout(() => URL.revokeObjectURL(url), 1000);
});

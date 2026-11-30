const analyticsReports = (() => {
   const decimals = new Intl.NumberFormat('ru-RU', { useGrouping: false, maximumFractionDigits: 20 });
   const dimensions = {
      region: 'Регион', profession: 'Профессия', company_industry: 'Сфера деятельности',
      purpose: 'Цель кредита', product_type: 'Кредитный продукт',
   };

   function csvCell(value) {
      if (value == null) return '';
      if (typeof value === 'number') return decimals.format(value);
      const text = String(value);
      const safe = /^[\s\uFEFF]*[=+\-@]/u.test(text) || /^[\t\r\n]/u.test(text) ? "'" + text : text;
      return /[;"\r\n]/.test(safe) ? '"' + safe.replaceAll('"', '""') + '"' : safe;
   }

   function metadata(snapshot, labelForRow, report, generatedAt) {
      const { filters, meta = {} } = snapshot;
      const type = filters.client_type;
      return [
         ['Отчёт', report],
         ['Тип заявителя', type === 'individual' ? 'Физлица' : 'Предприятия'],
         ['Период с', filters.date_from],
         ['Период по', filters.date_to],
         ['Регион', filters.region ?? 'Все регионы'],
         ['Профессия', filters.profession == null ? 'Все профессии' : labelForRow(type, 'profession', String(filters.profession))],
         ['Сфера деятельности', filters.company_industry == null ? 'Все сферы' : labelForRow(type, 'company_industry', String(filters.company_industry))],
         ['Дата формирования (UTC)', generatedAt.toISOString()],
         ['Источник', 'Агрегаты API AgroCredit'],
         ['Версия методики', snapshot.contract_version],
         ['Тип набора', meta.dataset_kind === 'synthetic' ? 'Синтетический' : 'Тип не указан API. Демонаборы проекта синтетические.'],
         ['Неполные месяцы', meta.partial_months?.join(', ')],
         ['Пустая ячейка', 'Нет данных'],
         [],
      ];
   }

   function summaryRows(snapshot, labelForRow) {
      const { metrics, distributions, filters } = snapshot;
      const type = filters.client_type;
      const individual = type === 'individual';
      const fields = [
         ['count', 'Аграрные заявки', 'шт.'], ['amount_mean', 'Средняя сумма кредита', '₽'],
         ['amount_median', 'Медианная сумма кредита', '₽'], ['term_mean', 'Средний срок кредита', 'мес.'],
      ];
      if (individual) {
         fields.push(
            ['all_individual_count', 'Все заявки физлиц', 'шт.'], ['agricultural_share_pct', 'Доля аграрных заявок', '%'],
            ['income_mean', 'Средний доход', '₽/мес.'], ['income_median', 'Медианный доход', '₽/мес.'],
            ['amount_income_ratio_mean', 'Среднее отношение суммы к месячному доходу', 'кратность'],
            ['ratio_excluded', 'Исключено из отношения из-за нулевого дохода', 'шт.'],
         );
      } else {
         fields.push(['revenue_mean', 'Средняя выручка', '₽/год'], ['revenue_median', 'Медианная выручка', '₽/год']);
      }
      return [
         ['Показатель', 'Значение', 'Единица'],
         ...fields.map(([key, title, unit]) => [title, metrics[key], unit]),
         [],
         ['Измерение', 'Категория', 'Заявки', 'Доля, %', 'Лидирующая цель'],
         ...distributions.map((row) => [
            dimensions[row.dimension], labelForRow(type, row.dimension, row.category), row.count, row.share_pct,
            row.is_leading_purpose == null ? '' : row.is_leading_purpose ? 'Да' : 'Нет',
         ]),
      ];
   }

   function monthlyRows(snapshot, labelForRow) {
      const type = snapshot.filters.client_type;
      const individual = type === 'individual';
      const financial = individual ? 'income' : 'revenue';
      return [
         ['Месяц', 'Заявки', 'Изменение числа заявок, %', 'Средняя сумма, ₽', 'Изменение суммы, %',
            individual ? 'Средний доход, ₽/мес.' : 'Средняя выручка, ₽/год',
            individual ? 'Изменение дохода, %' : 'Изменение выручки, %'],
         ...snapshot.monthly.map((row) => [
            row.month, row.count, row.count_change_pct, row.amount_mean, row.amount_change_pct,
            row[financial + '_mean'], row[financial + '_change_pct'],
         ]),
         [],
         ['Месяц', 'Измерение', 'Категория', 'Заявки', 'Доля, %', 'Изменение доли, п. п.'],
         ...(snapshot.monthly_structure || []).map((row) => [
            row.month, dimensions[row.dimension], labelForRow(type, row.dimension, row.category),
            row.count, row.share_pct, row.share_change_pp,
         ]),
      ];
   }

   function build(kind, snapshot, labelForRow, generatedAt = new Date()) {
      const monthly = kind === 'monthly';
      const report = monthly ? 'Динамика по месяцам' : 'Сводка';
      const rows = monthly ? monthlyRows(snapshot, labelForRow) : summaryRows(snapshot, labelForRow);
      return '\uFEFF' + [...metadata(snapshot, labelForRow, report, generatedAt), ...rows]
         .map((row) => row.map(csvCell).join(';')).join('\r\n') + '\r\n';
   }

   function download(kind, snapshot, labelForRow) {
      const { date_from, date_to } = snapshot.filters;
      const url = URL.createObjectURL(new Blob([build(kind, snapshot, labelForRow)], { type: 'text/csv;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `agrocredit-${kind}-${date_from}-${date_to}.csv`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
   }

   return { download };
})();

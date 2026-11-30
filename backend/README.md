# Запуск AgroCredit

Для локального запуска нужны Node.js 22 или новее, npm и PostgreSQL. Команды ниже выполняются в PowerShell из папки `backend/`.

1. Создайте новую учебную базу, например `agrocredit_demo5000`, и примените схему.

   ```powershell
   createdb -h 127.0.0.1 -U postgres agrocredit_demo5000
   psql -h 127.0.0.1 -U postgres -d agrocredit_demo5000 -v ON_ERROR_STOP=1 -f .\db\schema.sql
   ```

2. Если локального файла `.env` ещё нет, скопируйте настройки из примера. Укажите пользователя, пароль и имя своей базы.

   ```powershell
   if (-not (Test-Path .env)) { Copy-Item .env.example .env }
   ```

3. Для демонстрации пояснений с синтетическими заявками задайте в `.env` значения `DATASET_KIND=synthetic` и `EXPLANATION_MODE=template`. Шаблонный режим работает без Ollama.
4. Установите зависимости, загрузите справочники и один раз импортируйте демонабор в новую базу.

   ```powershell
   npm.cmd ci
   npm.cmd run db:reference
   npm.cmd run load -- ../analytics/data/demo_applications_5000.csv
   npm.cmd start
   ```

5. Откройте [«Обзор» в режиме API](http://localhost:3000/index.html?mode=api). Страницы и API раздаёт Express с одного адреса. Пояснения в браузере появятся после публикации соответствующего фронтенда.

## Пояснения на демонаборе

Выберите физлиц, октябрь 2026 года, все регионы и профессии. `POST /api/analytics` возвращает агрегаты и `snapshot_id`. Браузер отправляет `POST /api/analytics/explain` с телом `{"snapshot_id":"…"}` и сессионной cookie. Снимок действует пять минут по умолчанию. На многомесячных и других неподходящих срезах сервер может вернуть `not_available`; обычная аналитика при этом работает.

Анонимная сессия предназначена для локальной демонстрации на синтетических данных. Контракт и настройки гибридного режима описаны в [документации Богдана](../analytics/docs/local-ai.md).

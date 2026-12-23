# API.md — Документация API SPOT CHAT (v1)

Все API эндпоинты версии 1 начинаются с префикса `/api/v1`.
Формат обмена данными: **JSON**.

## 1. Общие форматы ответов

### Success (Успешный ответ)
```json
{
  "data": {
    "id": 1,
    "displayName": "Alex"
  }
}
```

### Paginated (С пагинацией)
```json
{
  "data": [],
  "meta": {
    "nextCursor": "eyJpZCI6MTAwfQ=="
  }
}
```

### Error (Ошибка)
```json
{
  "error": {
    "code": "AUTH_INVALID",
    "message": "Telegram initData signature verification failed"
  }
}
```

---

## 2. Основные Эндпоинты

### 2.1. Авторизация (`/api/v1/auth`)
* `POST /auth/telegram` — авторизация через Telegram. Принимает `initData` в теле запроса. Возвращает JWT и информацию о пользователе.

### 2.2. Профили и настройки (`/api/v1/profiles` и `/api/v1/me`)
* `GET /profiles/languages` — получение списка поддерживаемых языков.
* `GET /profiles/interests` — получение списка интересов.
* `GET /profiles/goals` — получение списка целей.
* `PATCH /profiles/me` — обновление личной анкеты (имя, био, языки, интересы, цели).
* `POST /me/location` — отправка текущих координат (широта, долгота) с автоматическим расчетом PostGIS-геометрии.
* `PATCH /me/location-settings` — обновление параметров трекинга приватности (`locationVisibility`, `trackingEnabled`).
* `DELETE /me/location/history` — полная очистка истории перемещений.
* `POST /me/presence` — отметка «в сети». Приложение вызывает её каждые 2 минуты, пока открыто; без отметки пользователь считается офлайн через 5 минут.

### 2.3. Поиск людей (`/api/v1/discovery`)
* `GET /discovery/users` — поиск пользователей в границах viewport карты.
  - **Query-параметры:** `minLat`, `maxLat`, `minLng`, `maxLng`, `onlineOnly`, `languageId`, `goalId`, `interestId`.
* `GET /discovery/nearby` — список людей поблизости (с расчетом расстояний и Match Score).
  - **Query-параметры:** `radius` (в км), `onlineOnly`, `languageId`, `goalId`, `interestId`.

### 2.4. Социальные действия (`/api/v1/social`)
* `GET /social/favorites` — получение списка избранных контактов.
* `POST /social/favorites/{target_user_id}` — добавить в избранное.
* `DELETE /social/favorites/{target_user_id}` — удалить из избранного.
* `POST /social/blocks/{blocked_user_id}` — заблокировать пользователя (автоматически стирает контакты из избранного в обоих направлениях).
* `DELETE /social/blocks/{blocked_user_id}` — разблокировать.
* `POST /social/reports` — отправить жалобу на пользователя (`targetUserId`, `reason`, `description`).

### 2.5. Чаты (`/api/v1/chats`)
* `GET /chats` — диалоги с последним сообщением, числом непрочитанных и «печатает…».
* `GET /chats/unread` — всего непрочитанных сообщений и диалогов (значок на вкладке).
* `POST /chats` — создать диалог с пользователем (`targetUserId`) или вернуть существующий.
* `POST /chats/wave` — реакция человеку с карты (`targetUserId`, `emoji` из 👋 ❤️ 🔥 😊 👍 ✨): одна в час одному человеку, не больше 30 в сутки, скрытым профилям недоступна.
* `GET /chats/{id}` — собеседник, его статус и блокировка.
* `GET /chats/{id}/messages?before=&after=&limit=` — страница истории (по умолчанию последние 50) и `cursor`.
* `GET /chats/{id}/updates?since=<cursor>` — изменённые с курсора сообщения (новые, правки, удаления, прочтение, реакции), «печатает…» и онлайн собеседника. Клиент опрашивает раз в 2,5 с.
* `POST /chats/{id}/messages` — текст до 4096 символов, `replyToId` для ответа.
* `POST /chats/{id}/attachments?kind=image|file|voice` — тело запроса — сам файл; `name`, `mime`, `duration`, `caption`, `replyToId` в строке запроса. Фото пережимаются в JPEG без EXIF (до 1600 px) с превью, файлы до 10 МБ хранятся как `.bin`, голосовые (webm/ogg/m4a) до 3 МБ. Не больше 60 МБ загрузок в сутки на пользователя.
* `POST /chats/{id}/uploads/{uploadId}?offset=` — часть большого файла (до 768 КБ), затем `attachments` с `uploadId`.
* `PATCH /chats/{id}/messages/{messageId}` — изменить своё сообщение (48 часов).
* `DELETE /chats/{id}/messages/{messageId}` — удалить своё сообщение у обоих, файлы удаляются с диска.
* `PUT /chats/{id}/messages/{messageId}/reaction` — поставить, сменить или снять (то же эмодзи) реакцию.
* `POST /chats/{id}/read` — прочитано до `upToId`.
* `POST /chats/{id}/typing` — сигнал «печатает…» на 6 секунд.

Разметка текста хранится как есть и рисуется клиентом: `**жирный**`, `__курсив__`, `~~зачёркнутый~~`, `||скрытый||`, `` `код` ``, блок ```` ``` ````.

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
* `GET /chats` — список активных диалогов (сортировка по дате последнего сообщения).
* `POST /chats` — создать новый диалог с пользователем (`targetUserId`).
* `GET /chats/{id}` — получить информацию о диалоге.
* `GET /chats/{id}/messages` — получить историю сообщений диалога.
* `POST /chats/{id}/messages` — отправить сообщение в диалог.

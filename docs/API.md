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
* `POST /auth/telegram` — авторизация через Telegram. Принимает `initData` в теле запроса. Возвращает JWT/сессию.

### 2.2. Личный кабинет (`/api/v1/me`)
* `GET /me` — получение данных текущего авторизованного пользователя.
* `PATCH /me/profile` — обновление анкеты (имя, био, языки, интересы, цели).
* `PATCH /me/location-settings` — обновление приватности геоданных (`locationVisibility`).
* `POST /me/location` — отправка текущих координат на бэкенд (для трекинга / обновления положения).

### 2.3. Поиск людей (`/api/v1/discovery`)
* `GET /discovery/users` — поиск пользователей по viewport карты.
  - **Query-параметры:** `north`, `south`, `east`, `west` (границы viewport), `zoom`, `languages[]`, `interests[]`, `goals[]`, `onlineOnly`.
* `GET /discovery/nearby` — список людей поблизости (карточки).
  - **Query-параметры:** `radius` (км), `limit`, `cursor`.

### 2.4. Социальные эндпоинты (`/api/v1/users`)
* `GET /users/:id` — просмотр чужого публичного профиля (координаты скрыты/approximate, расстояние рассчитывается на сервере).
* `POST /favorites/:userId` — добавить в избранное.
* `DELETE /favorites/:userId` — удалить из избранного.
* `POST /blocks/:userId` — заблокировать пользователя.
* `DELETE /blocks/:userId` — разблокировать.
* `POST /reports` — подать жалобу (`targetUserId`, `reason`, `comment`).

### 2.5. Чаты (`/api/v1/conversations`)
* `GET /conversations` — список диалогов пользователя.
* `POST /conversations` — создать диалог с пользователем (`targetUserId`).
* `GET /conversations/:id/messages` — получить сообщения диалога (с курсорной пагинацией).
* `POST /conversations/:id/messages` — отправить сообщение в диалог.

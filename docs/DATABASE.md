# DATABASE.md — Проектирование Базы Данных SPOT CHAT

Для хранения геосоциальных данных используется **PostgreSQL** с расширением **PostGIS**.
Работа с БД осуществляется через ORM **SQLAlchemy + GeoAlchemy2** (Python асинхронный драйвер `asyncpg` на бэкенде) и **Prisma** (для создания схем, миграций и сидирования на этапе разработки).

## 1. Схема сущностей и связей (Prisma Schema Model)

### 1.1. Модель `User`
Представляет аккаунт Telegram:
* `id`: Int / String (PK)
* `telegramId`: BigInt (Unique, Index)
* `username`: String?
* `firstName`: String
* `lastName`: String?
* `avatarUrl`: String?
* `status`: UserStatus (Enum: ACTIVE, INACTIVE, DELETED)
* `createdAt`, `updatedAt`, `lastSeenAt`

### 1.2. Модель `Profile`
Содержит публичную информацию анкеты:
* `id` (PK)
* `userId` (FK, Unique, Index)
* `displayName`: String
* `bio`: String?
* `birthDate`: DateTime?
* `country`: String?
* `city`: String?
* `locationVisibility`: LocationVisibility (Enum: HIDDEN, APPROXIMATE, EXACT)
* `isVisible`: Boolean (по умолчанию true)

### 1.3. Справочники и связи Many-to-Many
Для оптимизации поиска языки, интересы и цели общения хранятся нормализованно:
* `Language` (`id`, `code`, `name`) ↔ `ProfileLanguage` ↔ `Profile`
* `Interest` (`id`, `name`, `category`) ↔ `ProfileInterest` ↔ `Profile`
* `Goal` (`id`, `code`, `name`) ↔ `ProfileGoal` ↔ `Profile`

### 1.4. Модель `Location`
История / текущие координаты:
* `id` (PK)
* `userId` (FK, Index)
* `latitude`: Double
* `longitude`: Double
* `accuracy`: Double?
* `source`: String? (GPS, IP, MANUAL)
* `recordedAt`: DateTime

На уровне БД с помощью SQL-миграций создается гео-колонка типа `GEOMETRY(Point, 4326)` со spatial-индексом (GIST).

### 1.5. Модель `Favorite`
Избранные пользователи:
* `userId`, `targetUserId` (Unique Constraint)

### 1.6. Модель `Block`
Блокировка пользователей:
* `userId`, `blockedUserId` (Unique Constraint)

### 1.7. Модель `Report`
Жалобы пользователей:
* `reporterId`, `targetUserId`, `reason` (Enum), `comment`, `status` (Enum: PENDING, RESOLVED)

### 1.8. Модели Чат-системы
* `Conversation` (`id`, `createdAt`, `updatedAt`)
* `ConversationParticipant` (`conversationId`, `userId`, PK: composite)
* `Message` (`id`, `conversationId`, `senderId`, `content`, `createdAt`, `readAt`, `type`, `replyToId`, `editedAt`, `deletedAt`, `deliveredAt`, `updatedAt`, `attachment` JSONB)
* `MessageReaction` (`messageId`, `userId`, `emoji`, `createdAt`) — одна реакция человека на сообщение

Новые столбцы и таблицы добавляет API при запуске (`app/database/migrations.py`): только `IF NOT EXISTS`, под advisory-блокировкой, с `lock_timeout`. Если обновление схемы не удалось, API не запускается и серверный скрипт возвращает прежний образ.

---

## 2. Гео-запросы (PostGIS)
Поиск пользователей в радиусе осуществляется через функцию `ST_DWithin` с использованием пространственного индекса (GIST):
```sql
SELECT * FROM "Location"
WHERE ST_DWithin(
  geom,
  ST_SetSRID(ST_MakePoint(:longitude, :latitude), 4326)::geography,
  :radius_in_meters
);
```
Расчет точного расстояния между точками на сфере выполняется с помощью `ST_Distance`.

# ARCHITECTURE.md — Архитектурный стиль SPOT CHAT

Проект спроектирован как **Monorepo (монорепозиторий)** с разделением на Frontend, Backend и общие переиспользуемые пакеты (Packages).

## 1. Структура директорий

```text
spot-chat/
├── apps/
│   ├── web/        # Frontend: React, Vite, TS, Tailwind, Zustand, TanStack Query
│   └── api/        # Backend: Python, FastAPI, SQLAlchemy, GeoAlchemy2, Uvicorn
├── packages/
│   └── config/     # Общие конфиги (TS)
├── prisma/         # Prisma ORM (для миграций БД и сидирования)
└── docs/           # Документация проекта
```

## 2. Слой Frontend (`apps/web`)
Frontend реализуется по модульному принципу:
* **`src/app/`**: Инициализация приложения, роутинг (React Router v6), провайдеры контекстов (TanStack Query, Zustand).
* **`src/pages/`**: Страницы приложения (`Map`, `Discover`, `Profile`, `Chat`, `Favorites`, `Settings`).
* **`src/components/`**: UI и навигационные элементы.
* **`src/store/`**: Сторы состояния авторизации (Zustand).

Дизайн ориентирован на мобильные устройства (**Mobile-First**) и нативные стили Telegram (использует переменные темы Telegram CSS `var(--tg-theme-...)`).

## 3. Слой Backend (`apps/api`)
FastAPI бэкенд структурирован следующим образом:
* **`app/core/`**: Защита токенов, Telegram HMAC валидация, JWTBearer зависимости.
* **`app/database/`**: Подключение к Postgres с автоматическим маппингом асинхронного драйвера.
* **`app/models/`**: SQLAlchemy декларативные модели данных.
* **`app/schemas/`**: Pydantic v2 входные схемы валидации данных.
* **`app/services/`**: Тяжелая бизнес-логика (Match Score, сдвиг координат, проверка взаимных блокировок).
* **`app/routers/`**: Контроллеры роутов (auth, profiles, locations, discovery, social, chats).

## 4. Абстракция Карт (`MapProvider`)
Бизнес-логика карт изолирована. Frontend взаимодействует с интерфейсом:
```typescript
interface MapProvider {
  initialize(containerId: string, options: MapOptions): void;
  setCenter(lat: number, lng: number): void;
  updateMarkers(users: DiscoveryUser[]): void;
  onViewportChange(callback: (bounds: ViewportBounds) => void): void;
  destroy(): void;
}
```
Это позволяет заменить Leaflet на Mapbox или Яндекс.Карты без изменений в коде UI страниц.

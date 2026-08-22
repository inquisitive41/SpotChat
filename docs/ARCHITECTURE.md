# ARCHITECTURE.md — Архитектурный стиль SPOT CHAT

Проект спроектирован как **Monorepo (монорепозиторий)** с разделением на Frontend, Backend и общие переиспользуемые пакеты (Packages).

## 1. Структура директорий

```text
spot-chat/
├── apps/
│   ├── web/        # Frontend: React, Vite, TS, Tailwind, Zustand, TanStack Query
│   └── api/        # Backend: NestJS, TypeScript, Prisma
├── packages/
│   ├── shared/     # Общие TypeScript интерфейсы и константы
│   ├── validation/ # Схемы валидации (Zod/class-validator) для API и Frontend
│   └── config/     # Общие конфиги (TS, ESLint, Prettier)
├── prisma/         # Prisma ORM конфигурация базы данных
└── docs/           # Документация проекта
```

## 2. Слой Frontend (`apps/web`)
Frontend реализуется по модульному принципу:
* **`src/app/`**: Инициализация приложения, роутинг (React Router v6), провайдеры контекстов (TanStack Query, Zustand).
* **`src/pages/`**: Страницы приложения (`Map`, `Discover`, `Profile`, `Chat`, `Favorites`, `Settings`).
* **`src/features/`**: Изолированная бизнес-логика (например, `authentication`, `location`, `discovery`, `chat`).
* **`src/components/ui/`**: Глупые (Stateless) презентационные компоненты.
* **`src/api/`**: API-клиент (настроенный Axios / Fetch) для общения с бэкендом.

Дизайн ориентирован на мобильные устройства (**Mobile-First**) и нативные стили Telegram (использует переменные темы Telegram CSS `var(--tg-theme-...)`).

## 3. Слой Backend (`apps/api`)
NestJS бэкенд структурирован по модулям:
* **`AuthModule`**: Авторизация через Telegram.
* **`UsersModule` & `ProfilesModule`**: Управление пользователями и анкетами.
* **`LocationsModule`**: Работа с геолокацией, валидация координат, логика PostGIS.
* **`DiscoveryModule`**: Поиск людей в области видимости с учетом фильтров и конфигурируемого скоринга.
* **`ChatsModule`**: Переписки и сообщения.
* **`FavoritesModule` / `ModerationModule`**: Избранное, черные списки, жалобы.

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

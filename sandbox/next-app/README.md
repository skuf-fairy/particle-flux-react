# Next.js App Router consumer

Настоящее приложение-потребитель: Next.js **16.5.1**, React/React DOM **19.3.1**, TypeScript. `layout.tsx`, `page.tsx`, `/ssr` и `/ref/page.tsx` — Server Components. Файл `/ref/ref-cases.tsx` имеет `'use client'` и проверяет управление через ref.

## Запуск проверки

Из корня библиотеки:

```sh
npm run test:next
```

Runner собирает библиотеку, делает `npm pack --ignore-scripts`, копирует это приложение в `.artifacts/next-consumer` и устанавливает туда архив и зависимости Next.js. Импорты идут из установленного пакета, без aliases, `transpilePackages` или отключения SSR. Корневые зависимости библиотеки не меняются. Имя архива содержит hash содержимого, чтобы повторный запуск использовал актуальный пакет.

Требуется доступ к npm registry. Для браузерных проверок используются Playwright и установленный Microsoft Edge. Установка Playwright и переменные `PLAYWRIGHT_MODULE` / `BROWSER_CHANNEL` описаны в [основном sandbox](../README.md#headless-проверка).

После production build Turbopack runner запускает `next start`, затем отдельно `next dev` со StrictMode. Порты выбираются автоматически; запущенные runner процессы завершаются после проверки. Копия приложения и `node_modules` остаются в `.artifacts` для диагностики и повторного запуска.

## Проверки и результат

**20/20 PASS**: по десять сценариев в production и development/StrictMode, Edge 159.0.4402.55, Node 24.14.1 на Windows.

| Сценарий | Проверка |
| --- | --- |
| Прямой импорт в Server Component | Production build и HTML с Canvas при отключённом JavaScript |
| Dynamic SSR | `/ssr` возвращает новый серверный request ID на каждом запросе |
| SSR сцены с ref | Три Canvas и нулевые счётчики до загрузки JavaScript |
| Гидратация прямого импорта | Реальный буфер Canvas 320×180 и непрозрачные пиксели после запуска |
| `useEffect([])` → ref | Первоначальный burst из 12 частиц, без ожидания таймера |
| Callback ref | Burst из 12 частиц при получении handle |
| Обработчик клика → ref | 0 → 12 → 24 частицы |
| Unmount | Нет Canvas и оставшихся RAF; сохранённый handle безопасен |
| Клиентская навигация | Переход на другую страницу и обратно без перезагрузки документа; новый burst и последующая очистка |
| Ошибки браузера | Нет hydration warnings, console errors и необработанных ошибок |

Отчёт: `.artifacts/next-review/results.json`. Там же находятся build/server/install логи, исходный HTML (`*-ssr.html`) и screenshots (`*-hydrated.png`). Код выхода runner — 0 только при успешном завершении обеих матриц.

Проверка обнаружила отсутствие клиентской границы в опубликованной сборке: до исправления прямой импорт в `app/page.tsx` приводил к `useImperativeHandle is not a function` при prerender. В `tsup.config.ts` добавлен banner `'use client'` для ESM и CJS; `test:package` проверяет, что директива сохранена первым выражением в обоих runtime-файлах.

Управление ref и подписками требует Client Component. Server Component может передавать сериализуемые настройки и рендерить `ParticleEmitter` напрямую; refs и обычные callback-функции создаются на клиентской стороне границы. Пример интеграции есть в основном [README](../../README.md#nextjs-app-router).

Эта проверка не сертифицирует другие версии Next.js, webpack, Edge Runtime, статический export или другие браузеры.

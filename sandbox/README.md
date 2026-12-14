# Consumer sandbox

Проверки используют публичный импорт `particle-flux-react`, который Vite направляет в собранный `dist/index.js`. Внутренние модули не импортируются. React, Canvas 2D, ResizeObserver и загрузка изображений настоящие; моки не используются. Это отдельный набор проверок потребительских сценариев, а не замена unit-тестов.

## Запуск

Из корня репозитория:

```sh
npm run build
npx tsc -p sandbox/tsconfig.json
npm exec -- vite --config sandbox/vite.config.ts
```

Открыть <http://127.0.0.1:5174/> и нажать «Запустить проверки». Параметр `?autorun` запускает их автоматически. Внизу есть ручная сцена с паузой, burst, очисткой и изменением ширины.

Production build sandbox:

```sh
npm exec -- vite build --config sandbox/vite.config.ts
```

## Headless-проверка

При работающем Vite, в другом терминале:

```sh
node scripts/check-consumer-sandbox.mjs
```

Runner использует установленный `playwright` либо существующую копию в `.artifacts/benchmark-tools/node_modules/playwright`. При отсутствии можно установить его отдельно, не меняя зависимости библиотеки:

```sh
npm install --prefix .artifacts/benchmark-tools --no-save --package-lock=false playwright
```

По умолчанию запускается установленный Microsoft Edge в headless-режиме. Переменная `BROWSER_CHANNEL` позволяет выбрать другой Chromium channel; `PLAYWRIGHT_MODULE` — абсолютный путь к другой установке Playwright. Можно передать URL сервера первым аргументом runner.

Результаты сохраняются в `.artifacts/client-review/results.json`, screenshot — в `.artifacts/client-review/sandbox.png`. Код выхода 1 означает FAIL или необработанную ошибку браузера; обнаруженные дефекты намеренно не превращаются в успешные тесты.

## Сценарии

| Сценарий | Что проверяется |
| --- | --- |
| Burst по клику | Число частиц и реальные пиксели Canvas |
| Burst при mount | Родительский `useEffect([])`, StrictMode и callback ref |
| SSR → hydration | Нет recoverable hydration errors, после hydration работает burst |
| Геометрия примера README | С явным Point все 500 частиц рождаются в заданной позиции |
| Непрерывная эмиссия | Пауза удерживает состояние, resume и stopEmission завершают частицы |
| Обновление props | Сохраняются handle и уже живущие частицы |
| Responsive Canvas | `%`, `calc()`, DPR=2, resize родителя, скрытие и восстановление |
| Изображения | Intrinsic SVG 40×20, tint mask по пикселю, fallback при 404 |
| Seed | После restart совпадают 10 координат рождения |
| Callbacks | После смены функции события получает новый callback без сброса частиц |
| Свой адаптер | Хук работает из useEffect в StrictMode, views удаляются при unmount |
| Cleanup | Canvas очищается; сохранённый handle безопасен после unmount |

## Результат после исправлений

Проверено в headless Microsoft Edge с React 19: **14 из 14 проверок пройдены**, необработанных ошибок браузера нет.

Ref компонента публикуется при commit. Команды из родительского `useEffect([])` и callback ref сохраняются до готовности ядра, затем выполняются по порядку. Повторный setup StrictMode применяет первоначальные команды к новой симуляции; смена seed их не повторяет. После unmount команды игнорируются, очередь очищается.

В README и основной демосцене явно задан `spawnShape: { shape: { type: 'Point', x: 0, y: 0 } }`. В проверке для Canvas 600×384 и позиции (200,250) все **500 из 500** частиц родились в заданной точке внутри Canvas. Семантика области по умолчанию остаётся прежней: без явного spawnShape добавляется Rectangle размером с поверхность, а spawnPosition смещает его целиком.

Основные проверки репозитория: `npm run check` — 90/90 тестов, типы и сборка проходят. Пять новых regression-проверок покрывают первоначальные команды, StrictMode, порядок команд, смену seed и очистку при ошибке callback. `npm run test:package` — архив, ESM/CJS, SSR и типы NodeNext/Bundler проходят с React 18 и 19. Browser sandbox проверяет React 19; React 18 в браузере и визуальное качество в Safari/Firefox не проверялись.

Next.js App Router проверяется отдельно командой `npm run test:next`: [sandbox и результаты](next-app/README.md).

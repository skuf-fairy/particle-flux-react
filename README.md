# particle-flux-react

React-библиотека для эмиттера частиц [particle-flux](https://www.npmjs.com/package/particle-flux). Встроенный компонент рисует через Canvas 2D. Универсальный `useParticleEmitter` управляет эмиттером с вашим адаптером отображения.

## Установка

```sh
npm install particle-flux-react
```

Требуется React 18 или 19. Ядро `particle-flux@3.0.0` устанавливается автоматически. Для TypeScript установите `@types/react`, соответствующий вашей версии React. Ядро собрано для ES2022; среда выполнения должна поддерживать его JavaScript и `AggregateError`.

Исторические результаты сравнения производительности ядра и Canvas-демо: [2.0.0 → 2.1.0](benchmarks/README.md). Эти замеры не описывают производительность 3.0.0.

[Сравнение 2.1.0 → 3.0.0 на 10 000–20 000 частиц](benchmarks/2.1.0-vs-3.0.0.md): новые парные замеры ядра и FPS с текущим Canvas-рендерером.

[Оптимизация Canvas-рендерера](benchmarks/canvas-optimization.md): замеры FPS на 10 000–20 000 частиц, профилирование и проверка совпадения изображения.

## Компонент

```tsx
import { useRef } from 'react';
import { ParticleEmitter } from 'particle-flux-react';
import type { ParticleEmitterHandle } from 'particle-flux-react';

export function Effect() {
  const emitter = useRef<ParticleEmitterHandle>(null);
  return <>
    <ParticleEmitter
      ref={emitter}
      width="100%"
      height="24rem"
      seed={42}
      particle={{ image: ['/star.png', '/heart.png'] }}
      config={{
        emitterConfig: { spawnInterval: 40, particlesPerWave: 3, maxParticles: 600 },
        particleConfig: {
          lifeTime: { value: 1800 },
          spawnPosition: { x: 200, y: 250 },
          spawnShape: { shape: { type: 'Point', x: 0, y: 0 } },
          direction: { minAngle: -120, maxAngle: -60 },
          speed: { keys: [{ lifePercent: 0, value: 120 }] },
        },
      }}
    />
    <button onClick={() => emitter.current?.pause()}>Пауза</button>
    <button onClick={() => emitter.current?.resume()}>Продолжить</button>
    <button onClick={() => emitter.current?.clean()}>Очистить</button>
  </>;
}
```

Компонент создаёт контейнер `div` и один `canvas`. Отдельных элементов для частиц нет. Фон прозрачный, поверхность декоративная (`aria-hidden`). Координаты частиц задают их центр в CSS-пикселях.

Если `config.particleConfig.spawnShape` не задан, компонент добавляет `{ shape: { type: 'Rectangle', x: 0, y: 0, width, height } }` с фактическими размерами Canvas в CSS-пикселях. Область спавна обновляется при изменении размеров; явно заданная форма имеет приоритет. `spawnPosition` задаёт смещение области. Для спавна в одной точке задайте `spawnShape: { shape: { type: 'Point', x: 0, y: 0 } }`. Универсальный хук `useParticleEmitter` использует переданную конфигурацию без этого дополнения.

| Prop | Значение |
| --- | --- |
| `config` | Обязательная конфигурация `ParticleEmitterConfig` из `particle-flux` |
| `width`, `height` | Число в CSS-пикселях или CSS-строка. По умолчанию 600 × 400 |
| `pixelRatio` | Положительное число; по умолчанию DPR окна поверхности |
| `particle` | Изображение, размеры и окраска частицы |
| `paused` | Приостанавливает эмиттер при монтировании и при изменении значения |
| `seed`, `random`, `maxCatchUpWaves`, `maxCatchUpParticles`, `maxPoolSize` | Параметры ядра; их изменение пересоздаёт симуляцию |
| `onStartEmit`, `onStopEmit` | Актуальные callbacks запуска и остановки |
| `onParticleBirth`, `onParticleDeath` | События с неизменяемыми снимками рождения и удаления частиц |
| `className`, `style` | CSS-класс и стили внешнего контейнера |

### Изображения

Без `particle.image` используется встроенная картинка белого круга `DEFAULT_PARTICLE_IMAGE` — data URL, без внешнего запроса. По умолчанию круг окрашивается через `particle.tint` или цвет из конфигурации ядра.

`particle.image` принимает один URL или `readonly string[]`. Из массива изображение выбирается при каждом рождении частицы, в том числе при повторном использовании объектов из пула. Выбор учитывает `seed`; одинаковый seed воспроизводит последовательность. Пустые и пробельные URL игнорируются, пустой список возвращает круг по умолчанию. Одинаковые URL в массиве увеличивают вероятность их выбора.

Пользовательские картинки сохраняют исходные цвета. `imageMode: 'mask'` окрашивает их силуэт; `imageMode: 'image'` сохраняет цвета. Без `particle.width` и `particle.height` каждая картинка рисуется в своих исходных размерах (`naturalWidth × naturalHeight`) в CSS-пикселях после загрузки. Если задан только один размер, второй вычисляется с сохранением пропорций. Если заданы оба, картинка вписывается в этот прямоугольник с сохранением пропорций. Размеры остаются числовыми; встроенный круг, геометрические фигуры и круг при ошибке загрузки по умолчанию имеют размер 8 × 8.

```tsx
<ParticleEmitter config={config} particle={{
  image: '/spark.png', imageMode: 'mask', tint: '#9effcb', width: 24, height: 24,
}} />
```

PNG, WebP, SVG и другие форматы изображений поддерживаются, если браузер умеет их декодировать. SVG-файл здесь используется как картинка на Canvas. Ошибка загрузки заменяет источник кругом; остальные источники продолжают работать. Завершение загрузки перерисовывает даже приостановленную сцену, не запуская дополнительный RAF. Декодированные изображения разделяются между компонентами и освобождаются после удаления последнего использующего их объекта, включая пул.

Сохранён геометрический режим `shape: 'circle' | 'square'` при отсутствии `image`.

### CSS-размеры

```tsx
<div style={{ width: '100%', height: '24rem' }}>
  <ParticleEmitter config={config} width="calc(100% - 2rem)" height="100%" />
</div>
```

Можно задавать `%`, `vh`, `rem`, `calc()`, `min()`, `clamp()`, CSS-переменные и другие допустимые CSS-размеры. Для процентной высоты родителю нужен определённый размер. `auto` следует правилам CSS: без высоты родителя или содержимого высота контейнера может быть нулевой, поскольку Canvas позиционируется абсолютно.

`ResizeObserver` отслеживает фактическую область отображения. Буфер Canvas равен округлённому размеру области, умноженному на DPR. Изменения размеров, нулевые размеры и повторное появление поверхности сохраняют частицы, ref и состояние паузы. Масштабирование через CSS-transform не изменяет координатную систему симуляции. В окружениях без `ResizeObserver` доступны начальное измерение и повторное измерение при изменении props и размера окна; для отслеживания изменений родителя нужен polyfill.

### Управление и обновления

Стабильный `ParticleEmitterHandle` доступен через ref компонента или как результат хука:

Ref компонента доступен при commit, до первоначальных effects родителя. Команды из `useEffect(() => ref.current?.emitOnce(12), [])` и callback ref сохраняются в очереди до готовности Canvas и ядра, затем выполняются по порядку. В StrictMode первоначальные команды применяются и к повторно созданной симуляции; изменение seed или других props не повторяет их. До инициализации `getParticlesCount()` возвращает `0`, а `isPlaying()` — `false`. При размонтировании очередь удаляется, сохранённый handle становится безопасным no-op. Хук `useParticleEmitter` инициализирует ядро в собственном effect; команды из последующих `useEffect` этого компонента выполняются сразу.

| Метод | Действие |
| --- | --- |
| `play()` | Запустить симуляцию; продолжить, если она приостановлена |
| `pause()`, `resume()` | Приостановить и продолжить симуляцию |
| `stop()` | Остановить симуляцию и удалить активные частицы |
| `stopEmission()` | Прекратить плановую эмиссию, дать существующим частицам завершиться |
| `restart()` | Перезапустить эмиттер и последовательность seed |
| `emitOnce(count?)`, `emitWave()` | Выпустить частицы вручную |
| `clean()` | Убрать активные частицы, сохранив пул для повторного использования |
| `getParticlesCount()` | Число активных частиц |
| `isPlaying()` | Работает ли симуляция, в том числе после `stopEmission()` до завершения частиц |

Изменения конфигурации и внешнего вида применяются без пересоздания эмиттера. Уже выпущенные частицы завершают свой жизненный цикл с прежними параметрами; новые получают актуальные настройки. Эквивалентные inline-массивы URL сохраняют пул. Изменение `seed`, `random`, `maxCatchUpWaves`, `maxCatchUpParticles`, `maxPoolSize` пересоздаёт симуляцию; handle остаётся стабильным.

`start()` и `isEmitActive()` сохранены как устаревшие псевдонимы `play()` и `isPlaying()`. `resume()` продолжает только приостановленную симуляцию; для запуска остановленной используйте `play()`.

Замена функции `onParticleBirth` или `onParticleDeath` использует актуальный callback без перезапуска. Включение или отключение подписки (переход между функцией и `undefined`) пересоздаёт симуляцию. Без подписчиков ядро не создаёт снимки для этих событий. `maxPoolSize` ограничивает число скрытых объектов в пуле (по умолчанию 10 000), `maxCatchUpParticles` — попытки планового рождения за одно обновление (по умолчанию 10 000).

`paused` применяется при инициализации и изменении значения; императивные команды могут его переопределять до следующего изменения prop. `config.emitterConfig.autoStart: false` отключает первоначальный запуск. Изменение `autoStart` после монтирования не является командой запуска.

При размонтировании останавливается RAF, отключаются observers и listeners, уничтожаются активные и pooled views, освобождаются изображения и очищается Canvas. В StrictMode повторный setup/cleanup не оставляет лишних циклов. Сохранённый handle безопасен после размонтирования. При SSR создаётся пустая разметка контейнера и Canvas; ядро и браузерные ресурсы инициализируются только в effect.

## Next.js App Router

ESM- и CJS-сборки пакета содержат директиву `'use client'`. `ParticleEmitter` можно импортировать прямо в Server Component и передавать ему сериализуемые props: конфигурацию, размеры, seed и внешний вид. При SSR возвращается пустой контейнер с Canvas; симуляция и отрисовка запускаются после гидратации. Отключать SSR через `dynamic(..., { ssr: false })` не требуется.

Для `ref`, событий и React effects создайте Client Component. Ref и обычные callback-функции не передаются через границу Server → Client:

```tsx
// app/effect.tsx
'use client';

import { useEffect, useRef } from 'react';
import { ParticleEmitter } from 'particle-flux-react';
import type { ParticleEmitterHandle } from 'particle-flux-react';

export default function Effect() {
  const ref = useRef<ParticleEmitterHandle>(null);
  useEffect(() => { ref.current?.emitOnce(12); }, []);

  return <ParticleEmitter ref={ref} width={400} height={240} seed={42}
    config={{
      emitterConfig: { autoStart: false },
      particleConfig: {
        lifeTime: { value: 1000 },
        spawnShape: { shape: { type: 'Point', x: 200, y: 180 } },
        direction: { minAngle: -120, maxAngle: -60 },
        speed: { keys: [{ lifePercent: 0, value: 120 }] },
      },
    }} />;
}
```

```tsx
// app/page.tsx — Server Component
import Effect from './effect';

export default function Page() {
  return <Effect />;
}
```

Команды из первоначального `useEffect` или callback ref сохраняются до готовности ядра. При уходе со страницы App Router освобождает ресурсы компонента; при возвращении новый экземпляр запускает первоначальный эффект заново.

`npm run test:next` устанавливает настоящий npm-архив библиотеки в отдельное приложение Next.js 16.5.1 с React 19.3.1 в `.artifacts/next-consumer`. Проверка выполняет production build (Turbopack) и по 10 браузерных сценариев в production и dev/StrictMode: Server Component import, статический HTML без JavaScript, динамический SSR, гидратация, три способа запуска через ref, unmount и клиентская навигация. Логи, HTML, скриншоты и JSON-отчёт находятся в `.artifacts/next-review`. Инструкции: [Next.js sandbox](sandbox/next-app/README.md).

## Свой адаптер: useParticleEmitter

Хук сохраняет универсальный контракт `ViewContainer<View>` и `ViewFactory<View>` из ядра и не зависит от Canvas. Ваши views могут реализовывать DOM, SVG, WebGL или другой движок. Встроенный компонент не принимает `viewContainer` и `viewFactory`.

```tsx
import { useMemo } from 'react';
import type { ViewParticle } from 'particle-flux';
import { useParticleEmitter } from 'particle-flux-react';

// Адаптер хранит изменяемые views. Ваш движок читает их при отрисовке.
export function CustomEffect() {
  const adapter = useMemo(() => {
    const views = new Set<ViewParticle>();
    return {
      views,
      viewContainer: {
        addChild(view: ViewParticle) { views.add(view); },
        removeChild(view: ViewParticle) { views.delete(view); /* Освободите ресурсы view. */ },
      },
      viewFactory: (): ViewParticle => ({
        x: 0, y: 0, scale: { x: 1, y: 1 }, alpha: 1, tint: '#fff', angle: 0,
        destroyed: false, visible: false, width: 8, height: 8,
      }),
    };
  }, []);
  const emitter = useParticleEmitter({
    viewContainer: adapter.viewContainer,
    viewFactory: adapter.viewFactory,
    config: {
      emitterConfig: { spawnInterval: 100 },
      particleConfig: { lifeTime: { value: 1000 } },
    },
  });
  return <button onClick={() => emitter.emitOnce()}>Выпустить частицу</button>;
}
```

Этот пример показывает контракт хранения, а не готовый визуальный адаптер. Ядро изменяет свойства `ViewParticle` и использует собственный ticker. Ваш адаптер отображает эти значения через setters или цикл своего движка, учитывая `visible` и `destroyed`. При смерти частица может оставаться скрытой в пуле; `removeChild` вызывается при окончательном удалении. Хук уничтожает эмиттер; за собственные observers, циклы отрисовки и ресурсы вне views отвечает ваш адаптер. Сохраняйте ссылки на container/factory стабильными, чтобы не сбрасывать симуляцию и пул при каждом рендере. Смена container пересоздаёт эмиттер, смена factory обновляет фабрику без сброса живых частиц.

Типы: `ParticleEmitterProps`, `ParticleEmitterHandle`, `UseParticleEmitterOptions<View>`, `ParticleAppearance`, `ParticleImageMode`. Типы ядра импортируются из `particle-flux`.

## Демо и проверки

```sh
npm install
npm run demo
npm run check
npm run test:package
npm run demo:build
npm run demo:preview
npm pack --dry-run
```

Демо показывает изображения и смешанный набор, редактирование параметров, запуск, паузу, очистку и размонтирование. Есть отдельный пример CSS-размеров и FPS-счётчик. Canvas benchmark запускает фиксированную популяцию 1 000–20 000 частиц с секундой прогрева и сохраняет последние 8 замеров. Можно сравнить разные нагрузки; таблица содержит размер сцены, DPR, FPS, средний интервал кадра, p95 и число DOM-узлов. FPS относится ко всей странице и ограничен экраном. При скрытии сцены/вкладки или изменении окна замер прерывается, завершённые результаты сохраняются. По завершении возвращаются обычные настройки. Для измерений используйте production preview.

`npm run check` проверяет TypeScript библиотеки, тестов и демо, затем запускает тесты и собирает ESM, CJS и объявления типов. Тесты покрывают универсальный хук, Canvas, обновления props, ref, StrictMode, SSR, изображения, CSS-размеры и benchmark. React 18 и 19 указаны как peer dependencies.

Ядро устанавливается из npm с фиксированной версией: `"particle-flux": "3.0.0"`. Соседний локальный проект для установки и сборки не требуется. Лицензия сохранена как `UNLICENSED`; открытая лицензия проекту не назначена.

## Переход на particle-flux 3.0.0

Конфигурация передаётся ядру в новом формате без преобразования старых полей:

| Раньше | Теперь |
| --- | --- |
| `spawnParticlesPerWave` | `particlesPerWave` |
| `spawnChance` | `particleSpawnChance` |
| `spawnTime` | `emissionDuration` |
| `spawnTimeout` | `startDelay` |
| `timelapses: [{ time, value }]` | `keys: [{ lifePercent, value }]` |
| `randomMultiplier` | Две предварительно масштабированные кривые: `keys` и `randomBetween.keys` |

`lifePercent` задаётся от 0 до 100. Скорость измеряется в пикселях в секунду, гравитация — в пикселях в секунду за секунду. Для сохранения прежней скорости умножьте значения на 60. При постоянной прежней скорости эквивалентная гравитация равна `oldGravity * oldSpeed * 36`; для меняющейся скорости общего точного преобразования нет. Демо использует новые единицы и случайную скорость между двумя кривыми. Для проверки конфигурационных литералов используйте `satisfies ParticleEmitterConfig`.

У пользовательского `ITicker` callback теперь принимает только `deltaMS`. Встроенный Canvas-ticker обновляет симуляцию и рисует в одном RAF. `seed` воспроизводит результат в пределах версии ядра; прежние последовательности 2.x не гарантируются.

## Проверка и публикация пакета

`npm run test:package` собирает библиотеку и создаёт настоящий npm-архив. Проверка допускает только 8 файлов: `package.json`, `README.md`, ESM/CJS-сборки, два файла объявлений типов и две source map. Исходное содержимое модулей включено в source map для отладки. Демо, тесты, служебные скрипты, зависимости, локальные артефакты и `.env` в архив не входят.

Архив устанавливается в отдельный временный проект последовательно с React 18 и 19. Проверяются ESM `import`, CommonJS `require`, SSR без браузерных globals, публичные runtime-экспорты, доступ к `particle-flux-react/package.json` и все публичные типы при TypeScript `NodeNext` и `Bundler`. Успешные временные проекты удаляются; при ошибке проект остаётся в `.artifacts` для диагностики. Проверке нужен доступ к npm registry.

При `npm pack` и `npm publish` скрипт `prepack` запускает TypeScript, тесты, сборку и проверку архива. Команда ниже готовит локальный архив без публикации:

```sh
npm pack --pack-destination .artifacts
```

Публичный API экспортируется из корня пакета. Для ESM используются `dist/index.js` и `dist/index.d.ts`, для CommonJS — `dist/index.cjs` и `dist/index.d.cts`. React и ядро остаются внешними зависимостями сборки. Импорт внутренних файлов через subpath не поддерживается.

Для публикации подготовленной версии выполните отдельно, из учётной записи с правом на имя пакета:

```sh
npm publish --access public
```

Для следующего выпуска сначала обновите `version` в `package.json` и lock-файле, например `npm version patch --no-git-tag-version`. Локальные проверки не публикуют пакет и не меняют авторизацию npm.

## Переход с нескольких встроенных рендереров

Удалите `render` из JSX: `<ParticleEmitter config={config} />` всегда использует Canvas. Встроенные DOM/SVG-адаптеры, `DOMParticle`, `createDOMAdapter`, их типы, `ParticleRender` и `RenderedParticleEmitterProps` удалены. Для props компонента используйте `ParticleEmitterProps` без generic-параметра. Пользовательские адаптеры подключаются через `useParticleEmitter<View>` и `UseParticleEmitterOptions<View>`. `particle.className` удалён; `className` самого компонента применяется к контейнеру. URL SVG-изображений по-прежнему поддерживаются Canvas.

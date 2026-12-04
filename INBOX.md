# INBOX

Проблеми, незручності й уроки, знайдені під час роботи над плеєблами. Пише `/kit-note`, розбирає `/kit-review`.

## Open

- [2026-10-28] playable-kit · vfx — адаптери всіх 16 ефектів лаби генеровані (`defineMapVfx` + авто-контроли). Діапазони слайдерів вгадані — для ефектів, які часто тюнять, додати `schema` або рукописну панель. Basketball-специфічні (sun glare, lava geyser, whale breach, амбієнт-планувальники splash/ripples/impact) не перенесені.
- [2026-10-28] playable-kit · demo — демо і новий UI едітора ще не перевірені в браузері: кадрування превью-плиток, sky у нічній сцені, вигляд авто-панелей.
- [2026-10-28] playable-kit · editor — Basketball і Sniper Choice-Driven ще на своїх старих едіторах; перевести їх на кіт (INTEGRATION.md, крок 7), коли буде час, — це і перевірка кіту.
- [2026-10-28] playable-kit · editor — пригнічення перезавантаження після Save не перевірене в реальному плеєблі.
- [2026-11-03] Cricket League POV · editor — `dev/kit` потребує типів Vite (`import.meta.glob`, side-effect `*.css`), а старі плеєбли їх не мають → tsc падає. Обхід у плеєблі: `src/types/vite-env.d.ts` з `/// <reference types="vite/client" />`. Додати крок у INTEGRATION.md (крок 2) і, можливо, скафолдити файл. Там само: `resolveJsonModule` потрібен для `placements.json`.
- [2026-11-16] Basketball Stars Pixel Chase · editor — (1) той самий брак Vite-типів, але `/// <reference types="vite/client" />` не підходить: плеєбл сам оголошує `ImportMeta.env` у `global.d.ts`, і vite/client з ним конфліктує. Обхід: `glob(...)` дописано в існуючий `ImportMeta`, `declare module "*.css";` в `assets.d.ts`. (2) У `EditorConfig` немає способу вимкнути ігровий інпут, коли інстанс `PointerInput` локальний у bootstrap і недосяжний; обхід у `dev/editor.config.ts`: `onEnable/onDisable` глушать `mousedown`/`touchstart` на window в capture-фазі (едітор слухає лише pointer-події). Варто зробити це хелпером у `dev/kit/helpers.ts`.

## Done

- [2026-10-28] playable-kit · scripts — три окремі репозиторії (kit, vfx-lab, three-js-path-editor) об'єднано в один.
- [2026-11-23] Miniclip-Playable-Pure-Sniper-Hostage-Shot-Window · editor — INTEGRATION.md (крок 3) не згадує `optimizeDeps.include` для `three/examples/jsm/controls/OrbitControls.js` і `TransformControls.js`: без них перше натискання V падає з 504 "Outdated Optimize Dep" (той самий обхід уже є в Cricket). Варто віддавати це з `kitEditorPlugin` (`config()` hook), а не копіювати у vite.config.js. Обхід: `vite.config.js`.
- [2026-11-23] Miniclip-Playable-Pure-Sniper-Hostage-Shot-Window · editor — таблиця кроку 5 для Sniper припускає `TimeC.paused` і `CameraC.setEditorControl`, яких у цьому снайпері немає; а `detachCamera` не рятує, бо `CameraC.tick` щокадру обнуляє локальну позицію камери. Додано `TimeC.paused` (нульові дельти) і ранній вихід з `DemoGameplayC.tick` на паузі; `PlayerC.isInputEnabled`, щоб відновити інпут як був. Варто описати в INTEGRATION.md мінімальний патерн паузи для проектів без неї. Обхід: `src/controllers/time/TimeC.ts`, `src/controllers/DemoGameplayC.ts`, `dev/editor.config.ts`.

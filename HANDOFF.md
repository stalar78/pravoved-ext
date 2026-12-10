# HANDOFF

## Завершённый этап

`v0.1-B1 — Structured Pravoved question extraction`

## Архитектурное решение

Primary source:

`#__NEXT_DATA__ -> props.pageProps.reduxState.page.question`

DOM остаётся fallback.

Structured data используется только после проверки, что `question.id` совпадает с ID
из текущего `location.pathname`.

Весь `__NEXT_DATA__` / Redux state не копируется, не логируется и не сохраняется.

## Что реализовано

- `src/extractor/next-data.js` как primary extractor.
- Извлечение question ID из URL.
- Безопасный `JSON.parse` для `#__NEXT_DATA__`.
- Whitelist normalization вопроса.
- HTML -> plain text для вопроса и ответов.
- Нормализация:
  - ID;
  - URL;
  - title;
  - questionText;
  - publishedAt;
  - city;
  - category;
  - answersCount;
  - answers;
  - attachments;
  - raw platform state.
- Проверка `NEXT_DATA_ID_MATCH`.
- Диагностика `NEXT_DATA_STALE`.
- Lifecycle watcher для client-side navigation.
- Повторная extraction, пока `__NEXT_DATA__` остаётся stale.
- Сохранение существующих `SKIP / ANSWER / LEAD`.
- Formatter `=== PRAVOVED CASE ===`.
- Панель перенесена из нижнего правого угла в верхний правый.

## Attachments

Используются два уровня:

1. whitelist normalization `question.files.items` из `__NEXT_DATA__`;
2. fallback по видимым attachment links внутри DOM question root.

Результаты объединяются с дедупликацией по URL/имени.

## Live browser acceptance

Проверен вопрос `5043426`.

Подтверждено:

- ID/title/date/city/category;
- answersCount = 3;
- три полных ответа;
- one-based numbering;
- три PDF-вложения;
- attachment URLs вида `/upload/<id>/`;
- copy formatter output;
- статусы сохраняются после F5/reload;
- переход на другой вопрос без reload обновляет кейс;
- stale data предыдущего вопроса не остаётся;
- верхнее правое положение панели не мешает чату.

Дополнительно ранее использовался контрольный вопрос `5043324` без вложений.

## Следующий этап

`v0.1-B2 — Regression coverage and DOM fallback hardening`

Приоритет:

1. создать обезличенные минимальные fixtures без сырых данных авторизованного кабинета;
2. добавить regression tests для structured extraction;
3. закрепить кейсы: без файлов / несколько ответов / несколько файлов / stale ID;
4. усилить DOM fallback для основных полей;
5. не менять working contract formatter/status storage без необходимости.

## Scope вне проекта на текущем этапе

Не добавлены:

- Pravoved API;
- backend;
- OpenAI API;
- Telegram;
- pravovedLM integration;
- auto-posting;
- React/npm/build-chain.


## v0.1-C1 — Attachment Download UX

Новая feature-ветка добавляет ручную загрузку вложений текущего вопроса.

### Реализовано

- `downloads` permission в Manifest V3;
- service worker `src/background.js`;
- кнопка `Скачать вложения (N)` в Shadow DOM-панели;
- кнопка скрыта, если `attachments.length === 0`;
- content script отправляет service worker только `name/url/type` текущих вложений;
- service worker принимает только HTTP(S) URL на `pravoved.ru`/поддомены;
- имена файлов очищаются только от символов, запрещённых файловой системой;
- загрузки запускаются последовательно;
- файлы группируются в `Downloads/Pravoved/<question_id>/`;
- конфликт имён решается через `uniquify`;
- при частичной ошибке остальные загрузки продолжаются;
- статусные кнопки выбираются явно и не конфликтуют с download action.

### Browser acceptance

Проверено на живом Pravoved.

Подтверждено:

- кнопка показывает фактическое число вложений;
- одно нажатие запускает загрузку всех файлов;
- файлы сохраняются с ожидаемыми именами;
- создаётся папка `Downloads/Pravoved/<question_id>/`;
- лишних Save As диалогов нет;
- Copy / SKIP / ANSWER / LEAD не сломаны;
- на вопросах без файлов download-кнопка скрыта.

Этап `v0.1-C1` завершён.


## v0.1-C2 — Adaptive ZIP Download

Новая ветка заменяет одинаковое поведение download-кнопки на адаптивное.

### Правило

- 0 файлов -> кнопки нет;
- 1 файл -> обычная загрузка;
- 2+ файлов -> один ZIP.

### Multi-file ZIP

Добавлен `src/download/zip.js`.

Модуль:

- загружает только attachment URLs текущего кейса;
- проверяет, что исходный URL относится к Pravoved;
- сохраняет cookies текущей авторизованной сессии через same-origin fetch;
- нормализует имена файлов;
- предотвращает совпадающие имена внутри архива;
- рассчитывает CRC32;
- формирует ZIP STORE без сторонних зависимостей;
- использует UTF-8 flag для русских имён;
- создаёт `Pravoved-<question_id>.zip`;
- инициирует одну browser download через Blob URL.

### Ограничения

ZIP64 пока не поддерживается. Это означает ограничение классического ZIP:
отдельный файл/архив не должен превышать 4 GiB. Для документов Pravoved это считается
достаточным рабочим пределом.

### Требуется browser acceptance

Проверить реальную авторизованную загрузку файлов через `/upload/<id>/`, открытие ZIP
в Windows и корректность русских имён.


### Automated validation

Добавлены:

- `tests/zip-smoke.mjs` — синтетическая сборка ZIP с тремя файлами и русскими именами;
- `.github/workflows/ci.yml` — `node --check` всех JS и проверка тестового архива через
  системный `unzip -t`.

CI настроен на `main` и `feat/**`.


## v0.1-D1 — Chat New Attachments

### Реальный DOM chat page

Подтверждены селекторы:

- `.dialog__items-inner` — message stream;
- `.dialog-message--align-right` — сообщение юриста/текущего пользователя;
- `a.files__link[href*="/upload/"]` — attachment в message stream;
- `.dialog-files__link` — duplicate representation во вкладке «Файлы»;
- `.dialog__input-buttons-right` — свободная точка для UI.

Extractor намеренно читает только message stream и исключает align-right messages.

### Storage

Ключ:

`pravoved.chat.<chat_id>.downloadedUploads`

Payload:

`{ ids: string[], updatedAt: ISO-8601 }`

Не сохраняются тексты сообщений, клиентские имена или содержимое файлов.

### Previous-download detection

Для неизвестных upload IDs service worker вызывает
`chrome.downloads.search()` и ищет completed download по исходному
`https://pravoved.ru/upload/<id>/...`.

Это best-effort bootstrap для файлов, которые пользователь скачал в Chrome до появления
D1. После первого использования главным источником становится локальный storage.

### Runtime

`src/chat/content.js` раз в секунду:

- проверяет текущий chat ID;
- сканирует attachments;
- reconciliation с local/download history;
- обновляет compact UI при изменении списка.

### Download behavior

- 1 new file -> обычный Chrome download в `Pravoved/chat-<id>/`;
- 2+ new files -> локальный ZIP с timestamp;
- после успешного запуска batch IDs помечаются downloaded.

### Dependency

D1 основан на D1-parent branch:
`feat/v0.1-c2-adaptive-zip-download`.

Сливать D1 только после acceptance/merge C2.


### Recovery control

Chat UI includes a small `сбросить` action when local downloaded history is non-empty.

It clears only `pravoved.chat.<chat_id>.downloadedUploads` for the current chat.
After reset, Chrome download history reconciliation runs again, so previously completed
direct downloads are re-detected automatically.


## v0.1-E1 — Chat Typing Pulse

### Goal

Manual typing-presence pulse for Pravoved private chat while the real reply is prepared
outside the site editor.

### UI

Mounted into the same free lower-right chat controls area used by D1.

States:

- `Имитировать набор`
- `● Печатаю M:SS · Стоп`

Default session: 120 seconds.

### Architecture

`src/chat/typing-page.js` runs in MV3 MAIN world only on
`/private/chat/*`.

It owns the interaction with Pravoved's Draft.js/contenteditable editor.
The isolated extension world never writes directly into the editor.

`src/chat/typing.js` provides a strict same-origin postMessage command bridge.

`src/ui/chat-typing-control.js` renders the button in Shadow DOM.

`src/chat/typing-content.js` keeps the control alive across chat DOM rerenders and
route changes.

### Stop conditions

The pulse stops on:

- trusted keydown inside the editor;
- trusted paste/drop;
- non-empty editor content;
- send-button click;
- chat route change;
- explicit Stop;
- 2-minute timeout.

### Native typing protocol

A live DevTools capture on chat `2071123` confirmed that real keyboard input triggers:

`PUT /rest/chatdialog/?method=typing`

with form-urlencoded body containing:

- current Socket.IO `sid` as `socket`;
- empty `method`;
- current `data[dialogId]`;
- `data[chatVersion]=full`.

The old Draft.js mutation experiment did not emit this request and also caused React/Draft
errors, so it was removed.

The MAIN-world engine now leaves the editor untouched and only reproduces the native typing
request with the current session cookies and current Socket.IO sid.

### Pulse safety

No DOM text mutation, no key simulation and no auto-posting path remain.
It never clicks Send and stops immediately on real user input/paste/drop or route change.


## v0.1-F5 — Question file re-download

The question panel must not lose download access after a previous successful download or a delayed/nonmatching file extraction. `src/storage/question-files.js` keeps a whitelist of client attachment names/Pravoved upload URLs per question, plus a separate `lastDownloadedAt` marker.

Question-file reset clears only the marker, *not* the attachment list or physical downloads. The question panel always allows re-downloading the known files. Chat file state (`src/storage/chat-files.js`) and status buttons are unchanged. Browser acceptance: question `4780060` with client clarification images.

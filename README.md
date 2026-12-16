# VERVE — The Art of Discovery

Адаптивна двомовна вебсистема для пошуку культурних об’єктів та формування персоналізованих пішохідних маршрутів із використанням зважених графів і евристичних алгоритмів.

- Репозиторій: https://github.com/rubyivs/verve (гілка `main`)
- Вебзастосунок: https://verve-uppl.onrender.com

## Загальна інформація

Тип проєкту — клієнт-серверний вебзастосунок. Використано HTML5, CSS3, JavaScript (ES modules), Node.js (рекомендовано 24), вбудований модуль `node:sqlite`, Leaflet 1.9.4, REST API та LocalStorage. Зовнішні сервіси: OpenStreetMap, Wikipedia/Wikimedia Commons, опційно OpenRouteService. Сервер не потребує сторонніх npm-пакетів. Хостинг — Render.

## Функціональні можливості

- Каталог 60 культурних об’єктів у Римі, Флоренції, Парижі, Відні, Амстердамі та Львові.
- Пошук українською й англійською, фільтри країни, міста, типу об’єкта та стилю.
- Рекомендації міст за кількістю об’єктів, які відповідають інтересам.
- Планування маршруту з початковою точкою, часовим обмеженням, інтересами та пріоритетними місцями.
- Зважений граф, жадібний добір, метод найближчого сусіда та локальна оптимізація 2-opt.
- Додавання, видалення, зміна порядку зупинок; повторна оптимізація; збереження в браузері.
- Карта, статистика маршруту, тематичні добірки, обране, двомовний адаптивний інтерфейс.
- Додатковий модуль SUS; для публічної демонстрації збір відповідей вимкнено (`FEEDBACK_MODE=off`).

За відсутності ключа ORS система оцінює час за географічними координатами та малює пунктир між точками. Це не фактичний шлях вулицями. Години роботи, ціни квитків і доступність не враховуються. Пріоритетні місця можуть бути пропущені за недостатнього часу; система повідомляє про них.

## Структура проєкту

| Файл / каталог | Призначення |
| --- | --- |
| `public/index.html` | HTML-оболонка, підключення Leaflet |
| `public/styles.css` | Оформлення й адаптивність |
| `public/app.js` | Інтерфейс, локалізація, фільтри, карта, збереження стану |
| `server/index.js` | HTTP-сервер, API, валідація і видача статичних файлів |
| `server/algorithms.js` | Матриці ваг, оцінка релевантності, добір і оптимізація |
| `server/db.js` | SQLite, ініціалізація каталогу й кеш |
| `server/external.js` | Фото, зовнішня маршрутизація, резервні оцінки |
| `server/feedback.js` | Опційне сховище анкет і контроль доступу |
| `server/export-feedback.js` | Приватний експорт анкет |
| `data/catalog.json` | Початкові записи міст і культурних об’єктів |
| `data/photos.json` | Метадані фотографій усіх 60 місць і шести міських обкладинок, авторство, ліцензії та оригінальні посилання |
| `public/photos/` | Локальні копії фотографій Wikimedia Commons, оптимізовані для вебу |
| `deployment/supabase.sql` | Опційна схема зовнішнього сховища анкет |
| `tests/` | Автоматичні тести |
| `package.json`, `package-lock.json` | Метадані, команди, фіксація залежностей |
| `.env.example`, `.gitignore`, `.node-version` | Приклад конфігурації, виключення приватних файлів, версія Node |
| `render.yaml` | Конфігурація розгортання |

## Запуск з нуля

Після клонування перевірте версію у package.json, адже в main може бути попередній випуск. Встановити Git і Node.js 24 LTS (мінімум 22.13.0 згідно з `package.json`).

```bash
git clone https://github.com/rubyivs/verve.git
cd verve
npm ci
npm start
```

Відкрити http://127.0.0.1:4173. Для перевірки сервера — http://127.0.0.1:4173/health. Для зупинки — `Ctrl+C`. За відсутності Git можна розпакувати архів і виконати `npm start` з кореня проєкту. SQLite створюється автоматично з `data/catalog.json`.

### Змінні середовища

Без .env на локальній адресі за замовчуванням діє режим sqlite для анкет. Для демонстрації без збору відповідей використайте наведений нижче .env. За потреби створити `.env` у корені проєкту за прикладом `.env.example`:

```dotenv
PORT=4173
HOST=127.0.0.1
FEEDBACK_MODE=off
ORS_API_KEY=
FEEDBACK_EXPORT_TOKEN=
SUPABASE_URL=
SUPABASE_SECRET_KEY=
```

Реальний ключ зберігається тільки на сервері; `.env` не комітиться. Для публічного розгортання налаштувати Render Web Service, `HOST=0.0.0.0`, `NODE_VERSION=24`, `FEEDBACK_MODE=off`, команду запуску `npm start`, перевірку `/health`. Render встановлює `PORT` самостійно. Безкоштовний хостинг має тимчасову файлову систему; каталог відтворюється при запуску, а дані обраного залишаються у браузері.

### Тестування

```bash
npm test
```

Очікується 36 успішних тестів. Тести перевіряють алгоритми, часові обмеження, серверні відповіді, захист експорту та обмеження запитів. Зовнішня маршрутизація з реальним API-ключем потребує окремої перевірки.

## Приклади API

| Метод і шлях | Призначення |
| --- | --- |
| `GET /health` | Стан і версія сервера |
| `GET /api/catalog` | Міста, об’єкти, ознаки налаштування ORS і анкет |
| `GET /api/photo?title=Colosseum` | Метадані фото або `photo: null` |
| `POST /api/plan` | Розрахунок маршруту |
| `POST /api/feedback` | Опційне приймання відповідей SUS за згодою |
| `GET /api/feedback` | Приватний експорт із Bearer-токеном |

Приклад запиту до `POST /api/plan` (`Content-Type: application/json`):

```json
{
  "city": "rome",
  "start": "center",
  "budget": 240,
  "styles": ["antiquity"],
  "types": [],
  "required": [],
  "excluded": []
}
```

Скорочена відповідь без ключа ORS (залишено вибрані поля):
    
```json
{
  "mode": "estimate", "reason": "no-key",
  "walkMinutes": 44, "viewMinutes": 195,
  "totalMinutes": 239, "km": 3.2,
  "budget": 240, "overBudget": false,
  "geometry": null, "unfulfilled": []
}
```

Порядок у полі stops — Пантеон, Площа Навона, Римський форум, Колізей. Запит GET /health для цього випуску повертає `{"status":"ok","version":"1.4.1"}`.

Відповідь містить `stops`, `walkMinutes`, `viewMinutes`, `totalMinutes`, `km`, `mode`, `geometry`, `start`, `budget`, `unfulfilled`, `overBudget`. `mode: "estimate"` позначає приблизні ваги; `mode: "street"` — ваги з ORS. Геометрія може бути `null` навіть у режимі `street`, якщо запит геометрії не вдався. Для ручного порядку передати масив `order` із ID об’єктів одного міста; `optimize: true` запускає повторну оптимізацію.

## Інструкція користувача

1. У розділі «Досліджувати» обрати місто та фільтри; переглянути картку об’єкта.
2. У «Планувальнику» вказати місто, початок маршруту, час (30–720 хвилин), інтереси та бажані місця.
3. Натиснути «Побудувати маршрут»; переглянути карту, час, відстань і список зупинок.
4. За потреби додати або видалити місце, змінити порядок, повторно оптимізувати та зберегти маршрут.
5. Скористатися розділами «Надихни мене», «Тематичні маршрути» та «Обране». Перемикач UA/EN змінює мову.

## Приклади інтерфейсу

[Відкрити демонстраційну версію VERVE](https://verve-uppl.onrender.com).

Знімки з Render від 13.12.2026 відображають опубліковану версію 1.4.0. Для перевірки 1.4.1 локально повторіть приклад із Римом. На фото Колізею — автор DAVID ILIFF, [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/), [оригінал](https://commons.wikimedia.org/wiki/File:Colosseum_in_Rome,_Italy_-_April_2007.jpg). Картографічні дані © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).

![Головна сторінка](screenshots/home.jpg)
![Каталог](screenshots/catalog.jpg)
![Планувальник](screenshots/plan.jpg)
![Карта маршруту](screenshots/map.jpg)


## Використані джерела

- [Node.js — SQLite](https://nodejs.org/api/sqlite.html)
- [Leaflet — API reference](https://leafletjs.com/reference.html)
- [OpenStreetMap — copyright](https://www.openstreetmap.org/copyright)
- [OpenRouteService — API endpoints](https://giscience.github.io/openrouteservice/api-reference/endpoints/)
- [MediaWiki — Pageimages API](https://www.mediawiki.org/wiki/API:Pageimages)
- [Wikimedia Commons](https://commons.wikimedia.org/)
- [Render — Free services](https://render.com/docs/free)
- Vansteenwegen P., Souffriau W., Van Oudheusden D. The orienteering problem: A survey. EJOR. 2011. Vol. 209(1), pp. 1–10. DOI: 10.1016/j.ejor.2010.03.045.
- Croes G. A. A Method for Solving Traveling-Salesman Problems. Operations Research. 1958. Vol. 6(6), pp. 791–812. DOI: 10.1287/opre.6.6.791.

Фотографії каталогу отримано з Wikimedia Commons і включено до `public/photos/`. За первинного завантаження сайту вони доступні з того самого сервера, навіть якщо Wikimedia тимчасово не відповідає. Для зменшення розміру файлів фотографії масштабовано та стиснуто у форматі JPEG. Авторство, ліцензії, посилання на оригінальні файли й резервні адреси наведено в `data/photos.json`; у картках збережено посилання на джерело та ліцензію. Дані каталогу мають інформаційні посилання у полі `source`.

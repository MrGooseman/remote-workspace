# Remote Workspace

Собственный бесплатный сервис удалённого доступа к одному компьютеру с **Windows 7 Professional** через браузер. Несколько пользователей одновременно подключаются к **одному общему рабочему столу**, видят одинаковый экран, окна и действия друг друга. Управление мышью и клавиатурой — по правам (режим управления / режим просмотра).

Проект построен на открытом ПО: **React + FastAPI + Apache Guacamole (guacd, guacamole-common-js) + VNC + SQLite + Docker Compose**. Никаких платных подписок TeamViewer/AnyDesk и модификаций системных файлов Windows.

> **Поддержка версий Windows.** Проект работает не только с Windows 7: для Windows 10/11 Pro/Enterprise и Windows Server добавлен протокол **RDP**, для Windows 7/Home и других ОС — **VNC**. Матрица совместимости: [docs/windows-compatibility.md](docs/windows-compatibility.md).

> **Важное ограничение.** Поддерживается только одна интерактивная сессия. Поэтому в проекте **нет** независимых сессий, отдельных рабочих столов и виртуальных машин. Все пользователи разделяют один экран. Это ожидаемое поведение, а не ошибка.

---

> **Desktop App для Windows.** Если вы хотите управлять сервисом без терминала, Docker CLI и ручного `.env`, используйте приложение в папке [`desktop/`](desktop/) — см. [docs/desktop-app.md](docs/desktop-app.md). Установщик: `desktop/release/RemoteWorkspace-Setup.exe`, portable: `desktop/release/RemoteWorkspace-Portable.exe`.

## Содержание

1. [Архитектура](#архитектура)
2. [Технологии](#технологии)
3. [Требования](#требования)
4. [Быстрый запуск](#быстрый-запуск)
5. [Первоначальная настройка](#первоначальная-настройка)
6. [Управление через интерфейс](#управление-через-интерфейс)
7. [Настройка Windows 7](#настройка-windows-7)
8. [Безопасность](#безопасность)
9. [Локальная разработка и тесты](#локальная-разработка-и-тесты)
10. [Troubleshooting](#troubleshooting)
11. [Резервное копирование и обновление](#резервное-копирование-и-обновление)
12. [Документация](#документация)
13. [Что проверено, а что нет](#что-проверено-а-что-нет)

---

## Архитектура

```
Пользователь
   │
   ▼
Браузер (React + guacamole-common-js)
   │  HTTPS / WSS
   ▼
Nginx (reverse proxy, TLS, rate limit)
   ├── /api/*      ──► Backend API (FastAPI)
   └── /ws/guac    ──► guac-proxy (WebSocket ↔ guacd)
                            │
                            ▼
                         guacd (Apache Guacamole)
                            │  VNC
                            ▼
              Windows 7 Professional (VNC-сервер)
```

**Компоненты**

| Компонент | Назначение |
|---|---|
| `frontend` | React + TypeScript + Vite + Tailwind. Авторизация, кабинет, удалённый экран, админка. |
| `backend` | FastAPI + SQLAlchemy + SQLite. Авторизация, роли, пользователи, компьютеры, подключения, логи. |
| `db` | SQLite (MVP). Опционально PostgreSQL через compose-профиль `postgres`. |
| `guac-proxy` | Node.js: WebSocket-туннель, совместимый с `guacamole-common-js`; проверяет короткоживущие билеты и ретранслирует в guacd. |
| `guacd` | Apache Guacamole 1.6.0: превращает VNC-поток в Guacamole-протокол. |
| `nginx` | Единая точка входа, TLS, WebSocket upgrade, базовый rate limit. |
| VNC / RDP на удалённой машине | VNC (TightVNC 2.8.x, UltraVNC 1.2.x) для Windows 7/Home/Linux/macOS; RDP для Windows 10/11 Pro/Enterprise и Server. |

### Структура репозитория

```text
remote-workspace/
├── backend/            FastAPI: API, модели, сервисы, безопасность, тесты
├── frontend/           React + Vite: кабинет, экран удалённого стола, админка
├── desktop/            Electron-приложение для Windows (обёртка веб-интерфейса)
├── guac-proxy/         WebSocket-туннель браузер ↔ guacd (Node.js)
├── guacamole/          конфигурация и заметки по Apache Guacamole
├── nginx/              конфигурация reverse proxy (http/https примеры)
├── scripts/            служебные скрипты (см. scripts/README.md)
├── docs/               документация: деплой, runbook, безопасность, backup
├── docker-compose.yml  стек: backend, frontend, guac-proxy, guacd, nginx
├── SECURITY.md         политика безопасности и правила боевого развёртывания
└── .env.example        шаблон переменных окружения (секреты НЕ коммитятся)
```

### Как устроена авторизация удалённого стола

1. Браузер логинится в Backend и получает **HttpOnly cookie** с непрозрачным токеном сессии; в БД хранится только SHA-256 хеш токена.
2. При нажатии «Подключиться» Backend проверяет роль и права, создаёт **одноразовый билет** (30 секунд) и собирает параметры VNC.
3. Параметры (включая пароль VNC) шифруются **AES-256-CBC** ключом `GUAC_TOKEN_KEY` и возвращаются браузеру как непрозрачный `token`. Пароль VNC **никогда** не попадает в JavaScript, логи или API-ответы в открытом виде.
4. guac-proxy расшифровывает токен, запрашивает у Backend подтверждение билета (через внутренний токен), затем открывает соединение с guacd.
5. guacd подключается к VNC-серверу Windows 7. Для пользователей без права управления выставляется параметр `read-only=true`.

---

## Технологии

**Frontend:** React 19, TypeScript 5.7, Vite 6, Tailwind CSS 3.4, lucide-react, `guacamole-common-js` 1.6.0 (официальная JS-библиотека Apache Guacamole).

**Backend:** Python 3.12+ (тестировалось на 3.14), FastAPI 0.118, Pydantic 2, SQLAlchemy 2 (асинхронно), aiosqlite, Alembic, Argon2id, `cryptography` (Fernet + AES-256-CBC), httpx, pytest.

**Infra:** Docker Compose v2, nginx 1.27, `node:20-alpine`, `guacamole/guacd:1.6.0`, `guacamole-lite` 1.2.0, `ws` 8.23.

---

## Требования

- Docker 24+ и Docker Compose v2 на сервере (Linux/Windows/macOS).
- Windows 7 Professional (32/64-bit) с включённым VNC-сервером, доступным по TCP из сети сервера.
- Сеть между сервером и Windows 7: **VPN, изолированная сеть или туннель**. VNC-порт не должен быть доступен из интернета.
- 2–4 ГБ ОЗУ на сервере, 10–20 ГБ диска.
- Современный браузер с поддержкой WebSocket (Chrome, Edge, Firefox, Safari).

---

## Быстрый запуск

```bash
# 1. Скопируйте пример конфигурации
cp .env.example .env

# 2. ОБЯЗАТЕЛЬНО замените все CHANGE_ME значения в .env
#    (пароль администратора, SESSION_SECRET, VNC_SECRET_KEY,
#     GUAC_TOKEN_KEY ровно 32 ASCII-символа, GUAC_INTERNAL_TOKEN)

# 3. Сборка и запуск
docker compose up -d --build

# 4. Откройте http://localhost
#    Логин/пароль — из ADMIN_USERNAME / ADMIN_PASSWORD в .env
```

Остановка:

```bash
docker compose down
# с удалением тома БД (ВНИМАНИЕ: данные будут потеряны)
docker compose down -v
```

Просмотр логов:

```bash
docker compose logs -f backend
docker compose logs -f guac-proxy
docker compose logs -f guacd
```

Проверка здоровья:

```bash
curl http://localhost/health
curl http://localhost/openapi.json
```

---

## Первоначальная настройка

1. Войдите под администратором (`ADMIN_USERNAME` / `ADMIN_PASSWORD` из `.env`).
2. Откройте раздел **Компьютеры** → **Добавить компьютер**.
3. Укажите:
   - название и описание;
   - `host` — IP Windows 7 в вашей сети (например `10.10.0.20`);
   - `port` — порт VNC (обычно `5900` для первого инстанса TightVNC);
   - **пароль VNC** — он будет зашифрован и сохранён на сервере;
   - право «Управление» или «Только просмотр».
4. Нажмите **Проверить** — сервер выполнит TCP-пробу(host:port). Зелёный статус означает, что порт доступен.
5. В разделе **Пользователи** создайте учётные записи. Для каждого можно разрешить или запретить управление мышью/клавиатурой.
6. Пользователь заходит в систему, видит карточку компьютера и нажимает **Подключиться** (или **Только просмотр**).

> Если `ADMIN_PASSWORD` не задан, администратор не создаётся автоматически. Создайте его вручную: включите переменную в `.env` и перезапустите backend **на пустой БД**, либо используйте Alembic/SQL. Пароль из `.env` используется только при первом запуске, когда в БД нет ни одного пользователя.

---

## Управление через интерфейс

### Кабинет пользователя
- статус авторизации, аватар/инициалы;
- карточка удалённого компьютера (название, описание, адрес, протокол, статус);
- кнопки «Подключиться», «Только просмотр», «Отключиться»;
- активная сессия и её длительность, история подключений, уведомления.

### Экран удалённого стола
- масштабирование под размер окна, разрешение и DPI;
- мышь и клавиатура (если разрешено), `Ctrl+Alt+Del`;
- состояние соединения, индикатор активности, повторное подключение;
- обработка ошибки/потери связи и корректный выход;
- панель с правами и длительностью.

### Административная панель
- **Обзор** — сводка, активные сессии, последние события.
- **Пользователи** — поиск, фильтры, создание/редактирование/удаление, блокировка, смена пароля, завершение сессий, история входов.
- **Компьютеры** — настройка подключения, проверка доступности, пароль VNC хранится зашифрованно.
- **Подключения** — активные сессии, IP клиента, длительность, принудительное завершение, история.
- **Журналы** — входы/выходы, подключения, админ-действия, блокировки. Секреты не пишутся.
- **Настройки** — только несекретные параметры (секреты намеренно не отображаются).

---

## Настройка Windows 7

Отдельная подробная инструкция: **[docs/windows7-vnc.md](docs/windows7-vnc.md)**.

Кратко:

- Используйте **TightVNC 2.8.x** или **UltraVNC 1.2.x** — проверенные версии для Windows 7. Не ставьте современные сборки, требующие Windows 10/11.
- Установите пароль VNC, разрешите входящие подключения, добавьте автозапуск через «Планировщик заданий» или службу.
- Настройте разрешение экрана (например 1280×800) и отключите спящий режим.
- **Не открывайте VNC-порт в интернет.** Подключение сервера к Windows 7 — только через VPN/изолированную сеть.
- Проверьте доступность: `Test-NetConnection <ip> -Port 5900` с сервера или кнопкой «Проверить» в админке.

---

## Безопасность

- Пароли — **Argon2id** (64 MiB, 3 итерации), случайная соль; в БД только хеш.
- Сессии — непрозрачный случайный токен в HttpOnly cookie, в БД только SHA-256 хеш; отзыв сессий администратором.
- Brute-force: блокировка после `MAX_FAILED_LOGINS`, задержка/429 через rate limiter, дополнительный `limit_req` nginx на `/api/auth/login`.
- RBAC проверяется **только на backend**; frontend-проверки — convenience.
- Секреты: `.env`, `.gitignore`, Fernet-шифрование пароля VNC в БД.
- VNC-пароль **не передаётся в браузер**; билет шифруется AES-256-CBC; билет одноразовый и живёт 30 секунд.
- guacd (4822) и порт управления прокси (8082) **не публикуются** наружу.
- В логи не попадают пароли, токены, VNC-секреты и session id.
- HTTPS включается через nginx (см. `nginx/config/ssl.conf.example`); после включения установите `SESSION_COOKIE_SECURE=true`.
- Дополнительно: **[docs/security.md](docs/security.md)**.

> VNC-протокол сам по себе не шифрует трафик. Между сервером и Windows 7 используйте VPN/изолированную сеть; между браузером и сервисом — HTTPS/WSS.

---

## Локальная разработка и тесты

### Backend

```bash
python -m venv .venv
.venv\Scripts\pip install -r backend/requirements.txt   # Windows
# source .venv/bin/activate && pip install -r backend/requirements.txt   # Linux

$env:VNC_SECRET_KEY="..."      # сгенерируйте: python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
$env:GUAC_TOKEN_KEY="0123456789abcdef0123456789abcdef"  # ровно 32 символа, ТОЛЬКО для локальных тестов
$env:SESSION_SECRET="test-session-secret-do-not-use-in-production"
$env:GUAC_INTERNAL_TOKEN="test-internal-token-do-not-use"

cd backend && python -m pytest tests -q
```

Результат последнего запуска: **56 тестов пройдено** (авторизация, RBAC, пользователи, компьютеры, подключения, билеты, логи, чат, файлы, валидация, шифрование).

### Frontend

```bash
cd frontend
npm install
npm run build     # tsc -b && vite build — успешно
npm run dev       # http://localhost:5173, прокси /api → :8000, /ws → :8081
```

### guac-proxy (локальная интеграция без Windows 7)

Три терминала:

```bash
# 1) backend на :8000 (с переменными из вашего .env)
# 2) терминал A:
cd guac-proxy && npm install && npm run fake-guacd
# 3) терминал B:
cd guac-proxy
$env:GUAC_TOKEN_KEY="0123456789abcdef0123456789abcdef"; $env:GUAC_INTERNAL_TOKEN="test-internal"; $env:BACKEND_INTERNAL_URL="http://127.0.0.1:8000"; $env:GUACD_HOST="127.0.0.1"; $env:GUACD_PORT="4823"; npm start
# 4) терминал C:
cd guac-proxy && npm run test:integration && npm run test:control
```

Проверено: расшифровка билета, handshake с guacd (`select` → `args` → `connect` → UUID/size/sync), передача инструкций, регистрация активного подключения в Backend, отказ control API без внутреннего токена, закрытие WebSocket и обновление активных подключений.

### Миграции БД

Автоматически при старте приложения выполняется `Base.metadata.create_all` (безопасное создание отсутствующих таблиц). Полноценные миграции Alembic:

```bash
cd backend
alembic upgrade head
alembic revision --autogenerate -m "описание изменений"
```

---

## Troubleshooting

| Проблема | Причина / решение |
|---|---|
| «Неверный логин или пароль» | Проверьте `ADMIN_USERNAME`/`ADMIN_PASSWORD`. Пароль из `.env` применяется только на пустой БД. |
| 429 при входе | Сработал rate limit. Подождите или проверьте `LOGIN_RATE_LIMIT`. |
| Статус компьютера «Не в сети» | TCP-проба не прошла: проверьте IP, порт, firewall Windows и VPN/маршрут. |
| Ошибка `UPSTREAM_NOT_FOUND` в браузере | guac-proxy недоступен; проверьте `/ws/guac` в nginx и логи `guac-proxy`. |
| «Ошибка конфигурации подключения» | Неверный VNC-пароль или настройки VNC на Windows 7. |
| Чёрный экран | guacd подключился, но VNC не отдаёт кадр. Проверьте разрешение, Privilege Level/Service-режим VNC, сессию Windows. |
| gui/dir не двигается | У пользователя режим «Просмотр» или `allow_control=false`. |
| `GUAC_TOKEN_KEY must be exactly 32 bytes` | Ключ должен быть ровно 32 ASCII-символа. |
| Ошибка при старте БД | Проверьте, что том `backend_data` смонтирован и пути в `DATABASE_URL` корректны. |

Подробнее: **[docs/troubleshooting.md](docs/troubleshooting.md)**.

---

## Резервное копирование и обновление

```bash
# Backup SQLite (на хосте с запущенным compose)
docker compose exec backend python -c "import sqlite3; c=sqlite3.connect('/app/data/remote_workspace.db'); c.backup(sqlite3.connect('/app/data/backup.db'))"
docker compose cp backend:/app/data/backup.db ./backup.db

# Обновление
git pull   # если используете git
docker compose down
docker compose up -d --build
docker compose exec backend alembic upgrade head
```

Подробнее: **[docs/backup-and-update.md](docs/backup-and-update.md)**.

---

### HTTPS (внутренний CA)

Для работы по HTTPS в закрытой сети (Radmin/AssistNet) без публичного домена:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\generate-internal-certs.ps1
```

На каждом клиентском ПК доверие ставится одной командой (без прав администратора):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -Command "& ([scriptblock]::Create((irm http://26.8.80.0/trust-ca.ps1)))"
```

Затем установите `SESSION_COOKIE_SECURE=true`, `https://...` в `PUBLIC_BASE_URL`/`CORS_ORIGINS` и `docker compose up -d --build nginx backend`. Подробно: [docs/https-internal-ca.md](docs/https-internal-ca.md).

## Документация

- **[RUNBOOK — что запускать, если всё лягло](docs/RUNBOOK.md)**
- [Совместимость с версиями Windows](docs/windows-compatibility.md)
- [Windows Desktop App](docs/desktop-app.md)
- [Установка и развёртывание](docs/deployment.md)
- [Настройка Windows 7 и VNC](docs/windows7-vnc.md)
- [Безопасность и сеть](docs/security.md)

- [HTTPS через внутренний CA](docs/https-internal-ca.md)

- [Раздача установщиков VNC и Radmin VPN](docs/software-downloads.md)
- [Диагностика и устранение неисправностей](docs/troubleshooting.md)
- [Резервное копирование и обновление](docs/backup-and-update.md)
- [Описание API (OpenAPI)](http://localhost/docs) — после запуска сервиса

---

## Что проверено, а что нет

**Реально проверено в этом проекте:**
- запуск Backend, `/health`, `/health/ready`, OpenAPI;
- 39 автоматических теста backend (вход/выход, Argon2, RBAC, блокировки, rate limit, пользователи, компьютеры, шифрование пароля VNC, билеты, логи, валидация);
- production-сборка frontend (`tsc -b && vite build`);
- совместимость шифрования билета Python ↔ `guacamole-lite` (Node AES-256-CBC);
- локальный сквозной тест WebSocket → guac-proxy → **имитация guacd**: handshake, передача инструкций, регистрация активного подключения, control API и закрытие соединения.

**Не проверено (нет реального Windows 7 и guacd в этом окружении):**
- подключение к настоящему VNC-серверу Windows 7;
- отображение реального экрана, ввод мыши/клавиатуры в реальной сессии Windows;
- одновременная работа двух и более браузеров с настоящим VNC;
- работа Docker Compose на этом хосте (Docker здесь не установлен);
- HTTPS с реальными сертификатами.

Эти проверки нужно выполнить на вашем сервере и реальном ПК — см. **[docs/deployment.md](docs/deployment.md)** и **[docs/windows7-vnc.md](docs/windows7-vnc.md)**.

---

## Ограничения

- Один общий рабочий стол Windows, одна интерактивная сессия.
- Разрешение экрана задаётся на Windows и параметрами подключения; guacd масштабирует поток, но не меняет разрешение Windows.
- VNC-серверы по-разному обрабатывают несколько клиентов. Параметр `read-only` передан в guacd, но реальная блокировка ввода зависит от поддержки VNC-сервером. Проверьте это на выбранном сервере (TightVNC/UltraVNC).
- Конфликты мыши/клавиатуры при одновременном управлении неустранимы в рамках одного стола — используйте режим просмотра.
- SQLite подходит для MVP; для нескольких инстансов backend перейдите на PostgreSQL (`--profile postgres`).
- In-memory реестр активных подключений и rate limiter рассчитаны на один инстанс backend.

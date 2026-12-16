# Развёртывание Remote Workspace

Инструкция для пользователя, который впервые разворачивает сервис. Предполагается, что у вас уже есть Docker и Docker Compose v2.

---

## 1. Подготовка сервера

### Что нужно

- Сервер (Linux/Windows/macOS) с Docker Engine 24+ и `docker compose version` ≥ 2.20.
- 2–4 ГБ ОЗУ, 10–20 ГБ диска.
- Открытый порт 80 (или 443 для HTTPS) для пользователей.
- Сетевая доступность до Windows 7 ПК (VPN/изолированная сеть) на порт VNC.

### Проверка Docker

```bash
docker --version
docker compose version
```

Если `docker compose` недоступен — установите Docker Desktop (Windows/macOS) или Docker Engine + compose plugin (Linux).

---

## 2. Получение проекта

Скопируйте папку `remote-workspace` на сервер. Внутри должен быть `docker-compose.yml`.

```bash
cd remote-workspace
```

---

## 3. Конфигурация `.env`

```bash
cp .env.example .env
```

Откройте `.env` текстовым редактором и **обязательно замените**:

| Переменная | Что сделать |
|---|---|
| `ADMIN_PASSWORD` | Надёжный пароль администратора (не «admin»). |
| `SESSION_SECRET` | Длинная случайная строка (например 48+ символов). |
| `VNC_SECRET_KEY` | Сгенерировать: `python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"` |
| `GUAC_TOKEN_KEY` | **Ровно 32 ASCII-символа.** Например: `python -c "import secrets; print(secrets.token_urlsafe(24)[:32])"` |
| `GUAC_INTERNAL_TOKEN` | Случайная строка (внутренний токен сервисов). |
| `POSTGRES_PASSWORD` | Пароль БД, если используется профиль PostgreSQL. |
| `PUBLIC_BASE_URL` | Ваш домен/адрес, например `https://remote.example.com`. |
| `CORS_ORIGINS` | Список Origins вашего сайта через запятую. |
| `SESSION_COOKIE_SECURE` | `true` после включения HTTPS. |

> **Никогда не.commit `.env` в Git.** Файл уже добавлен в `.gitignore`.

Генерация значений одной командой (Linux/macOS):

```bash
python3 - <<'PY'
import secrets
from cryptography.fernet import Fernet
print('SESSION_SECRET=' + secrets.token_urlsafe(48))
print('VNC_SECRET_KEY=' + Fernet.generate_key().decode())
print('GUAC_TOKEN_KEY=' + secrets.token_hex(16))  # 32 hex characters
print('GUAC_INTERNAL_TOKEN=' + secrets.token_urlsafe(32))
print('ADMIN_PASSWORD=' + secrets.token_urlsafe(16))
PY
```

---

## 4. Запуск

```bash
docker compose up -d --build
```

Первый запуск займёт несколько минут (сборка frontend и backend, загрузка guacd/nginx).

Проверьте статус:

```bash
docker compose ps
```

Все сервисы должны быть `Up` и `healthy` (кроме `db`, который выключен по умолчанию).

Проверьте API:

```bash
curl http://localhost/health
curl http://localhost/health/ready
```

Откройте `http://<ip-сервера>` в браузере и войдите под администратором.

---

## 5. (Опционально) PostgreSQL

SQLite подходит для MVP. Для production с несколькими инстансами backend включите PostgreSQL:

1. В `.env` установите:
   ```
   DATABASE_URL=postgresql+asyncpg://rwuser:ВАШ_ПАРОЛЬ@db:5432/remote_workspace
   POSTGRES_PASSWORD=ВАШ_ПАРОЛЬ
   ```
2. Запустите с профилем:
   ```bash
   docker compose --profile postgres up -d --build
   ```
3. Выполните миграции:
   ```bash
   docker compose exec backend alembic upgrade head
   ```

> Убедитесь, что в образе backend установлен `asyncpg` с wheels для вашей версии Python. В `requirements.txt` он закомментирован; раскомментируйте при переходе на PostgreSQL.

---

## 6. HTTPS

По умолчанию сервис работает по HTTP. Для интернета включите TLS:

1. Получите сертификат (например, Let's Encrypt).
2. Скопируйте `fullchain.pem` и `privkey.pem` в `./certs`.
3. Раскомментируйте монтирование сертификатов в `docker-compose.yml` и порт `443:443`.
4. Раскомментируйте HTTPS-блок в `nginx/config/nginx.conf` (или используйте `nginx/config/ssl.conf.example` как шаблон).
5. В `.env` установите `SESSION_COOKIE_SECURE=true`, `PUBLIC_BASE_URL=https://ваш-домен`.
6. Перезапустите: `docker compose up -d --force-recreate nginx backend`.

---

## 7. Подключение Windows 7

1. Настройте VNC на Windows 7 по [инструкции](windows7-vnc.md).
2. В веб-интерфейсе: **Компьютеры → Добавить компьютер**.
3. Укажите IP/порт и пароль VNC, нажмите «Проверить доступность».
4. Создайте пользователей в разделе **Пользователи**.
5. Попросите пользователя войти и подключиться.

---

## 8. Проверка конец-в-конец на реальном ПК

Выполните на своём сервере/ПК (эти шаги **не** выполнялись в среде разработки):

1. Два браузера (или два компьютера) → войдите под разными пользователями.
2. Оба нажмите «Подключиться» → оба должны увидеть один и тот же экран Windows.
3. В первом браузере двигайте мышь — второй должен видеть те же движения.
4. У пользователя с правами «Просмотр» проверьте, что ввод не действует (если VNC-сервер поддерживает read-only).
5. Администратор → **Подключения** → завершите сессию первого пользователя; его экран должен отключиться.
6. Разорвите сеть/выключите VNC на Windows → убедитесь, что в браузере появилась ошибка, а после восстановления работает «Повторное подключение».
7. Проверьте **Журналы**: должны быть записи `auth.login_success`, `remote.connect`, `remote.disconnect`, административные действия. Убедитесь, что пароли/токены в логах отсутствуют.

---

## 9. Остановка и удаление

```bash
docker compose stop        # остановить без удаления контейнеров
docker compose down        # удалить контейнеры, сохранить данные
docker compose down -v     # удалить контейнеры и том БД (данные потеряны!)
```

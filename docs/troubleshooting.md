# Диагностика и устранение неисправностей

Ниже — типичные проблемы и порядок их проверки. Начните с логов:

```bash
docker compose logs -f backend
docker compose logs -f guac-proxy
docker compose logs -f guacd
docker compose logs -f nginx
```

---

## 1. Сервис не запускается

| Симптом | Проверка |
|---|---|
| `GUAC_TOKEN_KEY must be exactly 32 bytes` | Ключ должен содержать ровно 32 ASCII-символа. Сгенерируйте: `python -c "import secrets; print(secrets.token_hex(16))"`. |
| `VNC_SECRET_KEY is not configured` | Сгенерируйте Fernet-ключ и задайте в `.env`: `python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"`. |
| `unable to open database file` | Проверьте монтирование тома `backend_data` и путь в `DATABASE_URL`. Для SQLite внутри контейнера используйте `sqlite+aiosqlite:////app/data/remote_workspace.db` (четыре слеша). |
| Порт 80 занят | Измените маппинг в `docker-compose.yml`, например `"8080:80"`. |
| `frontend` собирается долго | Первая сборка npm может занять 2–5 минут — это нормально. |

---

## 2. Не работает вход

| Симптом | Причина / решение |
|---|---|
| Неверный логин/пароль | Пароль из `ADMIN_PASSWORD` используется только при **пустой БД**. Если пользователь уже создан — используйте «Сменить пароль» в админке. |
| 429 Too Many Requests | Сработал rate limiter. Подождите `LOGIN_RATE_WINDOW_SECONDS` или увеличьте `LOGIN_RATE_LIMIT`. Проверьте nginx `limit_req`. |
| 423 Locked | Слишком много неудачных попыток. Администратор может разблокировать пользователя. |
| Вход есть, но сразу выбрасывает | Проверьте `SESSION_COOKIE_SECURE`: при HTTP он должен быть `false`; при HTTPS — `true`. Также проверьте `CORS_ORIGINS` и домен. |
| Куки не сохраняются | Браузер блокирует сторонние cookie. Откройте сервис напрямую на его домене, используйте SameSite=Lax. |

---

## 3. Компьютер «Не в сети»

1. Проверьте, что VNC-сервер запущен на Windows 7 (`tvnserver.exe` в диспетчере задач / служба `TightVNC Server`).
2. Проверьте IP и порт в админке: по умолчанию 5900 (первый инстанс), 5901 (второй).
3. С сервера:
   ```bash
   nc -zv <ip-win7> 5900
   ```
4. Проверьте firewall Windows: правило на 5900 должно разрешать подключение **с IP сервера**.
5. Проверьте VPN/маршрутизацию: `ping <ip-win7>` и `traceroute`.
6. Если сервер и Windows в одной сети, но TCP не проходит — temporary отключите firewall Windows для проверки (затем включите обратно).

> Кнопка «Проверить» делает только TCP-пробу. Успешная проба не гарантирует, что VNC-пароль верный — это покажет подключение через guacd.

---

## 4. Ошибки подключения к рабочему столу

| Сообщение в браузере | Что делать |
|---|---|
| «Сервис удалённого рабочего стола недоступен: guacd не отвечает» (503) | Сработала предварительная проверка `GUACD_PRECHECK`. Запустите `docker compose up -d --build` либо укажите верные `GUACD_PROBE_HOST`/`GUACD_PROBE_PORT`. |
| `UPSTREAM_NOT_FOUND` / «Не удалось связаться с guacd» | Проверьте, что `guac-proxy` и `guacd` запущены. Проверьте location `/ws/guac` в nginx и `Upgrade` headers. |
| «Таймаут сервера» | Проверьте сеть между proxy и guacd; убедитесь, что `GUACD_HOST=guacd`, `GUACD_PORT=4822`. |
| «Неверные учётные данные удалённого компьютера» | Неверный VNC/RDP-пароль. Проверьте пароль в настройках компьютера и на Windows. |
| RDP: «Соединение отклонено» | Убедитесь, что RDP включён, пользователь в группе Remote Desktop Users и firewall разрешает 3389 с IP сервера. |
| RDP: ошибка проверки подлинности | Проверьте `rdp_security` (`any`/`tls`/`nla`), домен и имя пользователя. Для самоподписанного сертификата оставьте `ignore_cert=true`. |
| «Сервер занят» | Другие подключения исчерпали лимит VNC-сервера. Уменьшите число клиентов или настройте VNC. |
| Чёрный экран после подключения | guacd подключился, но нет кадров. Проверьте разрешение, спящий режим, заставку и что сессия Windows не заблокирована. |
| Курсор не двигается | У пользователя режим «Просмотр» или отключено `allow_control`. Проверьте права пользователя/компьютера. |

### Проверка билета вручную

```bash
# Логи backend при подключении должны содержать:
# remote.request -> (proxy) _internal/validate -> _internal/opened
docker compose logs backend --since 5m | Select-String "remote|_internal"
```

---

## 5. Медленный или «залипающий» экран

- Уменьшите разрешение Windows до 1280×800.
- В настройках TightVNC увеличьте интервал обновления (Poll interval 100–200 мс).
- Отключите запись видео и дополнительные эффекты Windows (Aero).
- Проверьте загрузку CPU на Windows: `taskmgr`.
- Используйте проводное соединение; Wi-Fi с высокими задержками плохо подходит.

---

## 6. Не работают несколько пользователей одновременно

- Все пользователи видят один экран — это нормально.
- Если второй пользователь не видит первого, проверьте, что оба подключены к **одному** компьютеру (один `computer_id`).
- При conflicts мыши/клавиатуры переведите часть пользователей в режим «Только просмотр».
- Администратор может завершить мешающее подключение в разделе «Подключения».

---

## 7. Журналы пусты

- Убедитесь, что действия действительно выполнялись (вход, подключение).
- Проверьте фильтр в разделе «Журналы» (сбросьте `q` и `action`).
- Записи пишутся в таблицу `audit_logs` той же БД; проверьте:
  ```bash
  docker compose exec backend python -c \
    "import sqlite3; c=sqlite3.connect('/app/data/remote_workspace.db'); print(c.execute('select count(*) from audit_logs').fetchone())"
  ```

---

## 8. Восстановление после сбоя БД

1. Остановите backend: `docker compose stop backend`.
2. Восстановите файл БД из backup (см. `backup-and-update.md`).
3. Запустите: `docker compose up -d backend`.
4. При необходимости: `docker compose exec backend alembic upgrade head`.

---

## 9. Полезные команды

```bash
# Статус контейнеров
docker compose ps

# Перезапуск одного сервиса
docker compose restart guac-proxy

# Открыть shell внутри backend
docker compose exec backend sh

# Проверка API
curl http://localhost/health
curl http://localhost/health/ready

# Проверка WebSocket-endpoint (должен ответить 400/403 без токена, но не 404)
curl -i -N -H "Connection: Upgrade" -H "Upgrade: websocket" \
  -H "Sec-WebSocket-Version: 13" -H "Sec-WebSocket-Key: x3JJHMbDL1EzLkh9GBhXDw==" \
  http://localhost/ws/guac
```

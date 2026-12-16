# Резервное копирование и обновление

---

## Что нужно сохранять

| Данные | Расположение | Важность |
|---|---|---|
| База данных (пользователи, компьютеры, сессии, логи) | том `backend_data`, файл `/app/data/remote_workspace.db` | **Критично** |
| `.env` | корень проекта | **Критично** (секреты) |
| Сертификаты TLS | `./certs` | Важно |
| Конфигурации nginx / compose | `nginx/config`, `docker-compose.yml` | Важно |
| Логи контейнеров | `docker compose logs` | По желанию |

Пароли пользователей и пароль VNC хранятся в БД в зашифрованном/хешированном виде; при восстановлении секреты из `.env` должны совпадать с исходными, иначе расшифровка станет невозможна.

---

## Резервное копирование SQLite

### Вариант A — через `sqlite3 .backup` (рекомендуется)

```bash
docker compose exec backend python -c "import sqlite3; s=sqlite3.connect('/app/data/remote_workspace.db'); d=sqlite3.connect('/app/data/backup.db'); s.backup(d); d.close(); s.close()"
docker compose cp backend:/app/data/backup.db ./backup-$(date +%F).db
docker compose exec backend rm -f /app/data/backup.db
```

### Вариант B — копирование файла при остановленном сервисе

```bash
docker compose stop backend
docker compose cp backend:/app/data/remote_workspace.db ./remote_workspace.db
docker compose start backend
```

> Не копируйте `.db` «на горячую» без `.backup` — можно получить несогласованную копию.

### Автоматизация (cron на хосте)

```cron
0 3 * * * cd /path/to/remote-workspace && docker compose exec -T backend python -c "import sqlite3; s=sqlite3.connect('/app/data/remote_workspace.db'); d=sqlite3.connect('/app/data/backup.db'); s.backup(d)" && docker compose cp backend:/app/data/backup.db /backups/rw-$(date +\%F).db && docker compose exec -T backend rm -f /app/data/backup.db
```

Храните копии вне сервера (например, на отдельном хранилище) и проверяйте их восстановление периодически.

---

## PostgreSQL (опционально)

```bash
docker compose --profile postgres exec db pg_dump -U rwuser remote_workspace > backup.sql
# восстановление
docker compose --profile postgres exec -T db psql -U rwuser remote_workspace < backup.sql
```

---

## Восстановление

1. Остановите сервис:
   ```bash
   docker compose down
   ```
2. Поместите backup-файл в том. Проще всего — временно смонтировать его в контейнер:
   ```bash
   docker compose up -d backend
   docker compose cp ./backup.db backend:/app/data/remote_workspace.db
   docker compose restart backend
   ```
3. Убедитесь, что `.env` содержит те же `VNC_SECRET_KEY`, `GUAC_TOKEN_KEY`, `SESSION_SECRET`, что и при создании backup.
4. Проверьте вход и подключение к рабочему столу.

---

## Обновление

```bash
# 1. Сделайте backup (см. выше)

# 2. Получите новую версию кода
git pull

# 3. Пересоберите образы
docker compose down
docker compose up -d --build

# 4. Примените миграции БД
docker compose exec backend alembic upgrade head

# 5. Проверьте
docker compose ps
curl http://localhost/health
```

При обновлении версий образов guacd/nginx используйте конкретные теги (не `latest`) и сверяйте совместимость с Windows 7: guacd работает на стороне сервера, но протокол VNC и параметры должны соответствовать вашему VNC-серверу.

---

## Откат

```bash
git checkout <previous-tag-or-commit>
docker compose down
docker compose up -d --build
# восстановите БД из backup, если схема изменилась несовместимо
docker compose cp ./backup.db backend:/app/data/remote_workspace.db
docker compose restart backend
```

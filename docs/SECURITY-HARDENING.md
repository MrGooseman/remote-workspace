# Усиление безопасности Remote Workspace

## 1. HTTPS

Сейчас сервис доступен по HTTP внутри AssistNet. Для защиты паролей включите TLS:

1. Сгенерируйте сертификат (для теста — self-signed, для production — Let's Encrypt):
   ```powershell
   .\scripts\make-cert.ps1
   ```
2. Раскомментируйте HTTPS-блок в `nginx/config/nginx.conf`, смонтируйте `./certs` и порт `443`.
3. В `.env`:
   ```
   PUBLIC_BASE_URL=https://<host>
   SESSION_COOKIE_SECURE=true
   ```
4. Перезапустите: `docker compose up -d --force-recreate nginx backend`.

## 2. Пароль администратора

Пароль из `.env` (`ADMIN_PASSWORD`) — только для первичной загрузки. Сразу смените его на уникальный сильный:

**Пользователи → admin → Сменить пароль** (минимум 8 символов).

## 3. Права на компьютеры

Создано назначение ПК пользователям:

**Пользователи → нужный пользователь → Компьютеры**

Пользователь видит и может подключаться только к отмеченным компьютерам. Admin видит все.

## 4. CSRF

Backend требует заголовок `X-CSRF-Token`, равный cookie `rw_csrf`, для POST/PATCH/PUT/DELETE. Frontend добавляет его автоматически. Внутренние callbacks `/api/connections/_internal/*` используют `X-Internal-Token`.

## 5. Режим «Только просмотр»

Сервер вырезает инструкции `mouse`/`key` из потока браузера, если у пользователя нет права управления — даже при Guacamole join.

## 6. Логи

Очистка старых записей (только admin):

```http
DELETE /api/admin/logs?older_than_days=90
```

Логи не содержат пароли и токены; секреты маскируются.

## 7. Ротация секретов

1. Сгенерируйте новые `VNC_SECRET_KEY`, `GUAC_TOKEN_KEY`, `SESSION_SECRET`, `GUAC_INTERNAL_TOKEN`.
2. Перешифруйте пароли компьютеров: расшифруйте старым `VNC_SECRET_KEY`, зашифруйте новым.
3. Обновите `.env` и перезапустите стек.

Потеря `VNC_SECRET_KEY` = потеря сохранённых паролей ПК.

## 8. Резервное копирование

```powershell
.\scripts\backup-encrypted.ps1
```

Скопируйте `.env.backup` в безопасное место. Не храните бэкап рядом с сервером.

## 9. Аудит зависимостей

```bash
pip-audit -r backend/requirements.txt
npm audit --omit=dev --prefix frontend
npm audit --omit=dev --prefix guac-proxy
```

## 10. Сеть

- порт 80 доступен только с `127.0.0.1` и AssistNet (`26.0.0.0/8`);
- 4822/8081/8082 не публикуются;
- не открывайте VNC/RDP удалённого ПК в интернет.

## 11. Дополнительно

- включите fail2ban на сервере;
- включите автоматические обновления ОС сервера;
- храните `.env` с restricted permissions;
- используйте отдельный пользователь для Docker без root.

# HTTPS в закрытой сети (внутренний CA)

Сервис слушает только `127.0.0.1` и адрес Radmin/AssistNet (`26.8.80.0`), поэтому Let's Encrypt по HTTP-01 здесь не работает: публичного домена и входящего доступа из интернета нет. Решение — собственный внутренний корневой сертификат (CA), которому доверяют все ПК вашей сети.

## 1. Сгенерировать сертификаты на сервере

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\generate-internal-certs.ps1
```

По умолчанию сертификат выпускается для `26.8.80.0` (плюс `127.0.0.1`, `localhost`, `rw-server`). Для другого адреса:

```powershell
.\scripts\generate-internal-certs.ps1 -ServerIp 26.187.99.36
```

В папке `certs/` (уже в `.gitignore`) появятся:

| Файл | Назначение |
|---|---|
| `ca.crt` | корневой сертификат — **установить на клиентские ПК** |
| `ca.key` | приватный ключ CA — хранить только на сервере, не копировать |
| `server.crt`, `server.key` | сертификат nginx (монтируется в контейнер только на чтение) |

## 2. Доверить CA на сервере и клиентских ПК

### Автоматически одной командой (рекомендуется)

Сервер отдаёт публичный `ca.crt` по `http://26.8.80.0/ca.crt` (доступен даже до установки сертификата). На каждом клиентском ПК выполните:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -Command "& ([scriptblock]::Create((irm http://26.8.80.0/trust-ca.ps1)))"
```

Скрипт [`scripts/trust-internal-ca.ps1`](../scripts/trust-internal-ca.ps1) скачивает CA, сверяет **отпечаток** с зашитым значением и ставит сертификат в `CurrentUser\Root` — права администратора не нужны. Для доверия всей машиной (все пользователи + системные службы) от имени администратора задайте переменную `RW_CA_MACHINE=1`:

```powershell
$env:RW_CA_MACHINE='1'; powershell -NoProfile -ExecutionPolicy Bypass -Command "& ([scriptblock]::Create((irm http://26.8.80.0/trust-ca.ps1)))"
```

### Вручную

Один раз на каждом ПК (обычные пользователи могут поставить в «Доверенные корневые центры сертификации» → «Текущий пользователь», без прав администратора):

```powershell
certutil -user -addstore -f Root "C:\путь\к\remote-workspace\certs\ca.crt"
```

Либо для всей машины от имени администратора: `certutil -addstore -f Root ca.crt`, либо через GPO (Trusted Root Certification Authorities).

> Если CA перегенерирован, отпечаток меняется — обновите `$ExpectedThumbprint` в `scripts/trust-internal-ca.ps1` (или просто скопируйте новый `ca.crt` и установите вручную).

## 3. Включить HTTPS в конфиге

В `docker-compose.yml` у `rw-nginx` уже смонтированы `./certs:/etc/nginx/certs:ro` и проброшены `127.0.0.1:443`, `[::1]:443`, `26.8.80.0:443`. Порт 80 отдаёт `301` на HTTPS (`/health` внутри контейнера остаётся доступен по 80 для healthcheck).

В `.env` выставить:

```ini
PUBLIC_BASE_URL=https://26.8.80.0
CORS_ORIGINS=https://127.0.0.1,https://localhost,https://26.8.80.0
SESSION_COOKIE_SECURE=true
```

> `SESSION_COOKIE_SECURE=true` включать **только** вместе с HTTPS — иначе вход по HTTP перестанет работать.

Открыть порт 443 в брандмауэре Windows для `26.0.0.0/8` (от имени администратора). Проще всего запустить скрипт с само-повышением прав — он сам запросит UAC и создаст/обновит оба правила (80 и 443):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\allow-https-firewall.ps1
```

Или вручную одной командой от имени администратора:

```powershell
New-NetFirewallRule -DisplayName "Remote Workspace HTTPS (AssistNet)" -Direction Inbound `
  -Protocol TCP -LocalPort 443 -RemoteAddress 26.0.0.0/255.0.0.0 -Action Allow
```

## 4. Перезапустить и проверить

```powershell
docker compose up -d --build nginx backend
docker compose ps
```

- `https://26.8.80.0/health` → `{"status":"ok"}` (без предупреждения о сертификате);
- `http://26.8.80.0/` → редирект на HTTPS;
- войти и открыть стол — WebSocket автоматически становится `wss://26.8.80.0/ws/guac` (`guacamole-common-js` сам выбирает `wss:` на HTTPS-странице, CSP уже разрешает `wss:`).

## 5. Если нужно перевыпустить сертификат

Повторный запуск `generate-internal-certs.ps1` перезапишет ключи и сертификаты. Затем:

```powershell
docker compose restart nginx
```

Корневой `ca.crt` при этом остаётся тем же — переустанавливать его на клиентах не нужно, пока не пересоздаётся CA.

## При новом сервере / другом адресе Radmin

Сгенерируйте новые сертификаты с новым `-ServerIp`, замените `26.8.80.0` в `docker-compose.yml`, `.env` и правиле брандмауэра, и установите новый `ca.crt` на клиентские ПК (старый CA можно удалить из хранилища).

## Диагностика: «Не удалось связаться с сервером» на удалённом ПК

1. **Порт 443 закрыт в брандмауэре сервера** (самая частая причина): на сервере запустите `scripts\allow-https-firewall.ps1` (нужен UAC). Проверить:
   ```powershell
   Get-NetFirewallRule -Direction Inbound -Enabled True | Where-Object { ($_ | Get-NetFirewallPortFilter).LocalPort -contains 443 }
   ```
   Должно вернуть `Remote Workspace HTTPS (AssistNet)`.
2. **Удалённый ПК не доверяет внутреннему CA**: на удалённом ПК по HTTP (порт 80 доступен без HTTPS) выполните:
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -Command "& ([scriptblock]::Create((irm http://26.8.80.0/trust-ca.ps1)))"
   ```
3. **Сервер доступен, но ошибка только при скачивании**: проверьте `https://26.8.80.0/api/downloads` (должен ответить `401` без входа, `200` с сессией) и `docker compose logs rw-backend`.


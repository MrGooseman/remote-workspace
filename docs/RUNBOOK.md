# RUNBOOK — восстановление Remote Workspace без помощника

Краткая инструкция: что запускать и проверять, если сервис «лёг», а AI-ассистент недоступен.

Путь проекта дальше сокращённо `<PROJECT>`:

```
C:\Users\Azerty\Documents\Проект по умолчанию\remote-workspace
```

---

## 1. Что должно быть запущено

| Компонент | Как запускается | Проверка |
|---|---|---|
| Docker Desktop | вручную из меню Windows | зелёный индикатор в трее |
| WSL2 | запускается Docker Desktop автоматически | `wsl --status` |
| Контейнеры | `docker compose up -d --build` | `docker compose ps` — 5 healthy |
| Веб-интерфейс | nginx внутри Compose | `http://127.0.0.1` открывается |
| Desktop App | EXE из `desktop\release\win-unpacked` | окно «Remote Workspace» |

Порты:
- `80/tcp` — nginx (только `127.0.0.1` и интерфейс AssistNet/Radmin VPN `26.8.80.0`),
- `8000/tcp` — backend API (только на `127.0.0.1`),
- `4822/tcp` — guacd (только внутри Docker),
- `8081/8082` — guac-proxy (только внутри Docker).

---

## 2. Быстрое восстановление (основной сценарий)

### Шаг 1 — Docker Desktop

1. Откройте меню «Пуск» → **Docker Desktop** → запустите.
2. Дождитесь зелёного статуса в трее (иногда 1–2 минуты).
3. Проверьте в PowerShell:
   ```powershell
   docker info
   ```
   Должна появиться строка `Server Version`.

Если Docker Desktop не стартует:
- перезагрузите ПК;
- зайдите в BIOS и убедитесь, что включены **Intel Virtualization Technology / VT-x**;
- проверьте:
  ```powershell
  wsl --status
  wsl --update
  ```

### Шаг 2 — контейнеры

Откройте PowerShell в папке проекта:

```powershell
cd "C:\Users\Azerty\Documents\Проект по умолчанию\remote-workspace"
docker compose up -d --build
```

Если код не менялся, можно быстрее:

```powershell
docker compose up -d
```

Проверка:

```powershell
docker compose ps
```

Ожидаемый вывод — все сервисы `Up` / `healthy`:

```
rw-backend     Up (healthy)
rw-frontend    Up (healthy)
rw-guac-proxy  Up (healthy)
rw-guacd       Up (healthy)
rw-nginx       Up (healthy)
```

Проверка API через браузер:

```
http://127.0.0.1/health        -> {"status":"ok"}
http://127.0.0.1/health/ready  -> {"status":"ready","database":true}
```

### Шаг 3 — Desktop App

Запустите один из файлов:

```
<PROJECT>\desktop\release\win-unpacked\Remote Workspace.exe
```

или установленный через `RemoteWorkspace-Setup.exe` / `RemoteWorkspace-Portable.exe`.

В **Настройках** приложения проверьте:

- `Папка проекта` = `<PROJECT>`
- `Адрес сервиса` = `http://127.0.0.1:80`
- `Backend URL` = `http://127.0.0.1:8000`

Если в папке проекта нет `.env`, сервис не поднимется — см. раздел 4.

### Шаг 4 — вход

Откройте `http://127.0.0.1` → войдите:

- логин: `admin`
- пароль: из `.env`, ключ `ADMIN_PASSWORD`

Никогда не используйте примеры паролей из документации в production — задайте свой сильный пароль в `.env` (ключ `ADMIN_PASSWORD`) до первого запуска.

---

## 3. Если порты заняты

Частая причина — остались «ручные» процессы из старого запуска (uvicorn, Vite, Node):

```powershell
Get-NetTCPConnection -LocalPort 8000,5173,8081,8082 -State Listen |
  Select-Object LocalPort,OwningProcess
```

Завершите ненужный процесс:

```powershell
Stop-Process -Id <PID> -Force
```

Затем снова:

```powershell
docker compose up -d
```

> Порты 80 и 8000, занятые контейнерами `rw-nginx` и `rw-backend`, — это нормально.

---

## 4. Если нет `.env`

В корне проекта должен быть файл `.env` (он не хранится в Git). Создайте его из шаблона:

```powershell
Copy-Item .env.example .env
```

Обязательно замените в нём:

| Ключ | Что сделать |
|---|---|
| `ADMIN_PASSWORD` | надёжный пароль администратора |
| `SESSION_SECRET` | случайная строка |
| `VNC_SECRET_KEY` | `python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"` |
| `GUAC_TOKEN_KEY` | ровно 32 ASCII-символа, `python -c "import secrets; print(secrets.token_hex(16))"` |
| `GUAC_INTERNAL_TOKEN` | случайная строка |
| `POSTGRES_PASSWORD` | любой пароль (нужен даже при SQLite — Compose интерполирует переменную) |

Проверка длины ключа:

```powershell
python -c "print(len([l.split('=',1)[1].strip() for l in open('.env',encoding='utf-8') if l.startswith('GUAC_TOKEN_KEY=')][0]))"
```

Должно быть `32`.

---

## 5. Остановка

```powershell
docker compose stop
```

Контейнеры останутся, данные и база не удалятся.

Полная остановка:

```powershell
docker compose down
```

**Никогда не выполняйте** `docker compose down -v` без крайней необходимости — это удалитVolume с базой данных.

---

## 6. Логи

```powershell
docker compose logs -f backend
docker compose logs -f guac-proxy
docker compose logs -f guacd
docker compose logs -f nginx
```

Логи Desktop App:

```
C:\Users\Azerty\AppData\Roaming\Remote Workspace\logs\desktop.log
```

Настройки Desktop App:

```
C:\Users\Azerty\AppData\Roaming\Remote Workspace\settings.json
```

---

## 7. Резервное копирование базы

```powershell
docker compose exec backend python -c "import sqlite3; s=sqlite3.connect('/app/data/remote_workspace.db'); d=sqlite3.connect('/app/data/backup.db'); s.backup(d)"
docker compose cp backend:/app/data/backup.db .\backup.db
```

Храните копию вне этого компьютера.

---

## 8. Удалённый ПК

Текущий компьютер «вава» настроен в веб-интерфейсе (раздел **Компьютеры**):

- адрес: `26.22.193.89`
- протокол: RDP, порт `3389`
- учётные данные Windows и режим безопасности там же, в карточке компьютера

Если экран не появляется:

1. Проверьте доступность порта:
   ```powershell
   Test-NetConnection 26.22.193.89 -Port 3389
   ```
2. Убедитесь, что на Windows активна сессия и она не заблокирована.
3. Закройте другие RDP-подключения к этому ПК — поддерживается только одна сессия.
4. В веб-интерфейсе нажмите «Повторное подключение».

---

## 9. Важное ограничение

Одновременная работа **двух пользователей с одним экраном** реализована через Guacamole join: к Windows подключается только первый клиент, остальные вкладки присоединяются к его сеансу. В списке активных подключений у них `joined: true`.

Если завершить основное подключение — присоединённые вкладки отключатся вместе с ним.

Если нужны **независимые** рабочие столы:

- Windows Server + RDS (с лицензиями),
- отдельные виртуальные машины,
- несколько физических ПК.

Общий экран с режимом «только просмотр» для части пользователей работает в текущей конфигурации.

---

## 10. Полезные ссылки

- [Основной README](../README.md)
- [Установка и развёртывание](deployment.md)
- [Desktop App](desktop-app.md)
- [Совместимость с версиями Windows](windows-compatibility.md)
- [Настройка Windows 7 / VNC](windows7-vnc.md)
- [Диагностика](troubleshooting.md)
- [Резервное копирование и обновление](backup-and-update.md)

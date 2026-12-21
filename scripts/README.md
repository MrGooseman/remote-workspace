# Служебные скрипты

| Скрипт | Назначение |
|---|---|
| `backup-encrypted.ps1` | Шифрованный бэкап данных стека (том `backend_data`: БД, общие файлы). Подробнее — `docs/backup-and-update.md`. |
| `make-cert.ps1` | Самоподписанный сертификат для локального HTTPS в nginx. |
| `vnc-installer/install-tightvnc.ps1` | Тихая установка TightVNC Server на целевой ПК (служба, автозапуск, пароль, брандмауэр только для сервера). |
| `vnc-installer/install-vnc.cmd` | Двойной клик-лаунчер для установщика выше (обходит сломанные ассоциации `.ps1`). |
| `vnc-installer/README.md` | Инструкция по установке VNC на целевой ПК. |

Готовые EXE-установщики (`install-tightvnc-rw.exe`, `fix-vnc-service.exe`) лежат на
диске «Remote Workspace» целевого ПК, а не в репозитории; MSI TightVNC скрипт
скачивает с официального сайта, если файла нет рядом.

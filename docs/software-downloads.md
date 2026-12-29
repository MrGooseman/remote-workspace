# Раздача установщиков VNC и Radmin VPN

В разделе «Настройки» (доступен **всем авторизованным пользователям**, и администраторам) публикуются три официальных установщика, скачиваемых прямо с вашего сервера по HTTPS:

| Файл | Для чего |
|---|---|
| `tightvnc-2.8.91-gpl-setup-64bit.msi` | VNC-сервер на Windows 7/10/11 (64-bit), порт 5900 для режима тени |
| `tightvnc-2.8.91-gpl-setup-32bit.msi` | То же для 32-bit Windows |
| `Radmin_VPN_2.1.4952.2.exe` | Виртуальная сеть 26.x между сервером и ПК |

Файлы лежат в папке `downloads/` в корне проекта (добавлена в `.gitignore`, бинарники **не коммитятся** в Git) и монтируются в `rw-backend` только на чтение: `./downloads:/app/downloads:ro`.

## Как это работает

- `GET /api/downloads` — список доступных установщиков с размером и SHA-256 (требует любую авторизацию).
- `GET /api/downloads/{key}/download` — потоковая отдача файла; доступ только по фиксированному белому списку в `backend/app/api/downloads.py` (путь извне не принимается), перед отдачей проверяется SHA-256. Скачивание пишется в аудит-журнал (`software.download`, виден только администраторам).
- nginx отдаёт `/api/downloads/` без буферизации (`proxy_buffering off`), поэтому 55 МБ установщик Radmin VPN не забивает диск временными файлами.

## Обновление установщика

1. Скачайте новый официальный установщик с https://www.tightvnc.com/download.php или https://www.radmin-vpn.com/ и положите его в `downloads/` под тем же именем (или обновите `filename` в `CATALOG`).
2. Посчитайте контрольную сумму:
   ```powershell
   (Get-FileHash downloads\<файл> -Algorithm SHA256).Hash.ToLowerInvariant()
   ```
3. Обновите `sha256` в `backend/app/api/downloads.py` и перезапустите backend:
   ```powershell
   docker compose up -d --build backend
   ```
4. При необходимости обновите версию/название в `CATALOG` и текст подсказки в `frontend/src/pages/UserSettingsPage.tsx`.

Проверить подпись установщика перед публикацией: `(Get-AuthenticodeSignature <файл>).SignerCertificate.Subject` — для TightVNC должно быть `OOO GlavSoft`, для Radmin VPN — `Famatech Corp.`.

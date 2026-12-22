# Remote Access Beta 1.0 — сменный движок экрана

Ветка `remote-access-beta1.0`. Цель: сохранить весь интерфейс Remote Workspace,
но абстрагировать «движок» удалённого экрана, чтобы под капотом можно было
заменить Guacamole/VNC на RustDesk (или другой транспорт) без переписывания UI.

## Адаптер

`frontend/src/components/remote/`

| Файл | Роль |
|---|---|
| `types.ts` | Контракт: `RemoteViewerHandle` (`sendChord`, `pasteText`, `copyRemoteClipboard`, `sendFile`), `RemoteViewerProps` (`onState`, `onRemoteClipboard`, `onMetrics`), выбор движка (`rw_remote_engine` в localStorage) |
| `GuacamoleViewer.tsx` | Текущий движок: внутри `useGuacamole` (VNC/RDP через guacd) |
| `RustDeskViewer.tsx` | Бета-движок: встраивает web-клиент self-hosted RustDesk в iframe |

Страница `RemoteDesktopPage` больше не вызывает Guacamole напрямую: она дергает
`viewerRef.current?.…` и получает метрики/буфер через колбэки.

## Переключение

На экране удалённого стола → панель (стрелка справа у края) → **«Движок экрана»**
→ `Guacamole (VNC)` или `RustDesk (бета)`. Выбор сохраняется на этом ПК
(localStorage), страница перезагружается.

## RustDesk: что нужно

1. Self-hosted сервер RustDesk: `hbbs` + `hbbr` (образ `rustdesk/rustdesk-server`,
   порты 21115–21119) в той же закрытой сети.
2. Web-клиент RustDesk, доступный по URL (например `http://26.8.80.0:21118`).
   Адрес вводится в самом окне экрана и хранится только на этом ПК
   (`rw_rustdesk_web_url`), либо задаётся при сборке `VITE_RUSTDESK_WEB_URL`.
3. RustDesk-агент на целевом ПК с постоянным паролем (он и даёт «теневой» режим:
   владелец остаётся за своим экраном).

## Ограничения PoC

- Ввод, буфер обмена и файлы в RustDesk-режиме работают **внутри** iframe:
  кнопки «Вставить текст», системные клавиши и «Скопировать общий буфер локально»
  скрыты/недоступны (страница не может внедрять события в чужой iframe).
- В RustDesk-режиме билет Guacamole не создаётся, поэтому `shadow_active`
  (чат-консоль на ПК владельца) для таких сессий пока не отслеживается.
- Задержку/плавность надо мерить вживую: Docker должен быть запущен
  (`docker compose up -d --build`), плюс поднятый RustDesk-сервер.

## Проверки

```powershell
cd frontend; npm run typecheck; npm run build
```

Откат: ветка изолирована, `main` не затронут (`git checkout main`).

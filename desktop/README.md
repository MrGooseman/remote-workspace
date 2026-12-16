# Remote Workspace Desktop

Electron-приложение для управления сервисом Remote Workspace без терминала.

- Документация: [docs/desktop-app.md](../docs/desktop-app.md)
- Исходники main-process: `electron/`
- Preload (ограниченный IPC): `electron/preload.ts`
- Renderer (React): `src/`

## Команды

```bash
npm install
npm run dev        # Vite :5174 + Electron
npm run build      # renderer + main process
npm run typecheck  # проверка TypeScript renderer
npm test           # unit-тесты (после build)
npm run dist       # NSIS + portable → release/
```

> Установщик не включает Docker Engine и не содержит секретов/базы данных.

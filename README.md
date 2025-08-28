# Daniel, yo te elijo

Extensión de Chrome para generar y copiar el link del chat con `client_id` y `agent_id`.

## Instalación (modo desarrollador)

1. Abre Chrome y ve a `chrome://extensions/`.
2. Activa el modo Desarrollador (arriba a la derecha).
3. Clic en "Cargar descomprimida".
4. Selecciona la carpeta: `Chrome Extension/` dentro de este repositorio.

## Uso

- Icono: "Daniel, yo te elijo".
- Atajo de teclado: `Cmd+Shift+Y` en macOS (`Ctrl+Shift+Y` en Windows/Linux).
- También disponible desde el menú contextual.

## Permisos

Esta extensión solicita:
- `activeTab`, `scripting`, `storage`, `identity`, `offscreen`, `contextMenus`, `tabs`, `clipboardWrite`.

## Desarrollo

Estructura del proyecto:

```
Chrome Extension/
├─ background.js
├─ manifest.json
├─ offscreen.html
├─ options.html
├─ options.js
├─ popup.html
└─ popup.js
```

### Empaquetado

Para empaquetar (.crx) desde Chrome:
- `chrome://extensions/` → "Empaquetar extensión…" → elige `Chrome Extension/`.

> Nota: El `.crx` no se versiona (está en `.gitignore`).

## Licencia

MIT

# Bot de pendientes de Agua Máquinas

Le mandás un **audio** o un **texto** por Telegram y queda anotado en Notion, en la base **Pendientes** (página «Agua Máquinas · Pendientes»).

```
Telegram → Worker en Cloudflare (gratis) → Groq: audio a texto y texto a tarea (gratis) → Notion (gratis)
```

Es un proyecto aparte de la web: no toca `aguamaquinas-web-2026`.

## Qué entiende

La planilla tiene cinco columnas: **Tarea**, **Cliente**, **Estado** (Pendiente / En proceso / Finalizado), **Fecha** (se completa sola con el día y la hora) y **Notas** (teléfono, email o un detalle).

| Le decís | Hace |
|---|---|
| «Llamar a Pérez por la bidonera, su número es 11 5555 1234» | Tarea: Llamar a Pérez por la bidonera · Cliente: Pérez · Notas: 1155551234 |
| «Contestarle a Gómez el precio de la sodera y pasarle presupuesto a Ruiz el jueves» | Crea dos tareas; la segunda dice «el jueves 3/12» |
| «Ya llamé a Pérez» / «marcá la 3 como finalizada» / «empecé con lo de Gómez» | Cambia el estado de la tarea |
| «¿Qué tengo pendiente?» o `/pendientes` | Lista lo Pendiente y lo En proceso, numerado |

La vista **Lista** ordena Pendiente arriba, En proceso al medio y Finalizado abajo. Para mantener ese orden, no cambies el orden de las opciones de la columna Estado.

Cada respuesta trae un botón **↩️ Deshacer**. Si la IA no responde, el mensaje se guarda igual, sin clasificar, para que no se pierda. Solo responde a los IDs de Telegram autorizados.

## Puesta en marcha (una sola vez)

Los comandos van en PowerShell, dentro de esta carpeta.

### 1. Crear el bot en Telegram
En Telegram, abrí **@BotFather**, mandá `/newbot`, elegí un nombre (ej. «Pendientes Agua Máquinas») y un usuario que termine en `bot`. Te da un **token**: guardalo.

### 2. Clave de Groq
En [console.groq.com/keys](https://console.groq.com/keys) creá una clave nueva, por ejemplo `aguamaquinas-bot`.

### 3. Conectar Notion
1. En [notion.so/profile/integrations](https://www.notion.so/profile/integrations), tocá **Nueva integración**. Tipo **Interna**, nombre «Bot pendientes», tu espacio de trabajo. Copiá el **token** (empieza con `ntn_`).
2. Abrí la página **Agua Máquinas · Pendientes** → menú `•••` arriba a la derecha → **Conexiones** → agregá «Bot pendientes». Sin este paso el bot no puede escribir.

### 4. Completar las claves locales
Copiá el archivo de ejemplo:

```powershell
Copy-Item .dev.vars.example .dev.vars
```

Abrí `.dev.vars` y completá los cuatro valores. Para `TELEGRAM_WEBHOOK_SECRET` inventá una clave larga; esta línea te genera una:

```powershell
-join ((48..57 + 65..90 + 97..122) | Get-Random -Count 40 | ForEach-Object { [char]$_ })
```

`.dev.vars` queda solo en tu PC (está en `.gitignore`).

### 5. Publicar en Cloudflare

```powershell
npx wrangler login
```

```powershell
npx wrangler deploy
```

Al final muestra la dirección del Worker, algo como `https://aguamaquinas-bot.TU-CUENTA.workers.dev`. Guardala.

### 6. Cargar las claves en Cloudflare
Corré cada uno y pegá el valor cuando te lo pida (el mismo que pusiste en `.dev.vars`):

```powershell
npx wrangler secret put TELEGRAM_BOT_TOKEN
```

```powershell
npx wrangler secret put TELEGRAM_WEBHOOK_SECRET
```

```powershell
npx wrangler secret put GROQ_API_KEY
```

```powershell
npx wrangler secret put NOTION_TOKEN
```

### 7. Conectar Telegram con el Worker

```powershell
npm run webhook -- https://aguamaquinas-bot.TU-CUENTA.workers.dev
```

### 8. Autorizarte
Mandale `/id` al bot. Copiá el número que te responde y pegalo en `wrangler.toml`:

```toml
ALLOWED_USER_IDS = "123456789"
```

Para sumar a otra persona, separá los IDs con coma. Después volvé a publicar:

```powershell
npx wrangler deploy
```

Listo: mandale un audio.

### 9. Compartir con Héctor (solo lectura)
En Notion, en la página **Agua Máquinas · Pendientes** → **Compartir** → escribí el email de Héctor → permiso **Puede ver** → **Invitar**. Va a ver las vistas **Tablero** (por estado) y **Por hacer** (pendientes ordenados por fecha), pero no puede cambiar nada.

## Uso diario y mantenimiento

- **Ver errores en vivo:** `npm run logs` y mandale un mensaje al bot.
- **Cambiar de modelo de IA:** editá `GROQ_MODEL` en `wrangler.toml` y `npx wrangler deploy`.
- **Tests:** `npm test` (no usan internet ni claves).
- Si cambiás el nombre de una columna u opción en Notion (por ejemplo «Listo»), hay que cambiarlo también en `src/notion.js`. Agregar columnas nuevas no rompe nada.
- `npx wrangler dev` (probar en la PC) puede necesitar antes: `npm install-scripts approve workerd esbuild` y `npm install`.

## Costos

Todo en planes gratis: Cloudflare Workers (100.000 pedidos por día), Groq Free (alcanza de sobra para decenas de audios por día) y Notion Free (los invitados con permiso de lectura no pagan). Si algún día Groq marca límite, se puede pasar al plan Developer con un tope de gasto.

## Consultas de la web

Cada consulta que entra por `aguamaquinas.com.ar/consulta` se anota sola, resumida, como «Responder a … por …». En Notas quedan el resumen, el WhatsApp, el email y el número de consulta para buscarla en el panel. Además llega un aviso por Telegram con botón **↩️ Deshacer**.

- La web llama a `POST /web/consulta` con `Authorization: Bearer <WEB_INQUIRY_SECRET>` (código en `aguamaquinas-web-2026/src/lib/task-bot.mjs`).
- En Render: `AGUA_BOT_URL=https://aguamaquinas-bot.ezequielstom.workers.dev` y `AGUA_BOT_KEY` = el mismo valor que `WEB_INQUIRY_SECRET` de `.dev.vars`.
- Si el bot no responde, la consulta se guarda igual en el panel: el aviso tiene un límite de 4 segundos y nunca corta la consulta.
- A Groq solo le llega el texto de la consulta para resumirla, sin teléfono ni email.

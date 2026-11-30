const API = 'https://api.notion.com/v1';
const VERSION = '2022-06-28';

// El orden importa: Notion ordena la columna Estado según este orden de opciones.
export const ESTADOS = ['Pendiente', 'En proceso', 'Finalizado'];

// En Notion los estados llevan un ícono para leerlos de un vistazo.
// Si cambiás un nombre en Notion, cambialo también acá.
export const ESTADO_LABEL = { Pendiente: '🔴 Pendiente', 'En proceso': '🟡 En proceso', Finalizado: '✅ Finalizado' };

export function estadoFromLabel(name) {
  if (!name) return null;
  return ESTADOS.find((estado) => name === ESTADO_LABEL[estado] || name === estado) || null;
}

// Ícono de la fila según lo que hay que hacer, para reconocerla sin leer.
const ICONS = [
  [/\bllam/i, '📞'],
  [/contest|respond|mensaje|whats|mail|escrib/i, '💬'],
  [/presupuest|precio|cotiz|cobr|pag[aáo]|factur|seña/i, '💰'],
  [/env[ií]|flete|retir|entreg|busc|llev/i, '🚚'],
  [/visit|ver la|ver el|revis|prob/i, '🔧'],
  [/esper/i, '⏳'],
];

export function taskIcon(tarea = '') {
  return ICONS.find(([pattern]) => pattern.test(tarea))?.[1] || '📌';
}

function text(value, max = 2000) {
  const content = String(value || '').slice(0, max);
  return content ? [{ type: 'text', text: { content } }] : [];
}

function estadoSelect(estado) {
  return { select: { name: ESTADO_LABEL[estado] || ESTADO_LABEL.Pendiente } };
}

// Arma las propiedades de Notion a partir de una tarea ya normalizada.
// "Fecha" no se manda: Notion la completa sola con el momento de creación.
export function taskProperties(task) {
  return {
    Tarea: { title: text(task.tarea, 200) },
    Estado: estadoSelect(task.estado || 'Pendiente'),
    Cliente: { rich_text: text(task.cliente, 200) },
    Notas: { rich_text: text(task.notas) },
  };
}

function plain(items = []) {
  return items.map((item) => item.plain_text ?? item.text?.content ?? '').join('');
}

// Convierte una página de Notion en una tarea simple.
export function pageToTask(page) {
  const p = page.properties || {};
  return {
    id: page.id,
    url: page.url,
    tarea: plain(p.Tarea?.title),
    estado: estadoFromLabel(p.Estado?.select?.name),
    cliente: plain(p.Cliente?.rich_text) || null,
    notas: plain(p.Notas?.rich_text) || null,
    fecha: p.Fecha?.created_time || page.created_time || null,
  };
}

export function databaseUrl(env) {
  return `https://www.notion.so/${String(env.NOTION_DATABASE_ID || '').replace(/-/g, '')}`;
}

export function notion(env) {
  async function call(path, method, body) {
    const response = await fetch(`${API}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${env.NOTION_TOKEN}`,
        'Notion-Version': VERSION,
        'content-type': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(`Notion respondió ${response.status}: ${data.message || 'error desconocido'}`);
    }
    return data;
  }

  return {
    // Pendientes primero y después En proceso; dentro de cada uno, de la más vieja a la más nueva.
    // La numeración que ve el usuario sale de este orden.
    async openTasks() {
      const data = await call(`/databases/${env.NOTION_DATABASE_ID}/query`, 'POST', {
        filter: {
          or: ['Pendiente', 'En proceso'].map((estado) => ({
            property: 'Estado',
            select: { equals: ESTADO_LABEL[estado] },
          })),
        },
        sorts: [{ timestamp: 'created_time', direction: 'ascending' }],
        page_size: 50,
      });
      const tasks = (data.results || []).map(pageToTask);
      return [...tasks.filter((t) => t.estado === 'Pendiente'), ...tasks.filter((t) => t.estado !== 'Pendiente')];
    },
    async createTask(task) {
      const page = await call('/pages', 'POST', {
        parent: { database_id: env.NOTION_DATABASE_ID },
        icon: { type: 'emoji', emoji: taskIcon(task.tarea) },
        properties: taskProperties(task),
      });
      return pageToTask(page);
    },
    async setEstado(pageId, estado) {
      const page = await call(`/pages/${pageId}`, 'PATCH', { properties: { Estado: estadoSelect(estado) } });
      return pageToTask(page);
    },
    // Manda la página a la papelera de Notion (se puede recuperar desde ahí).
    async archive(pageId) {
      return pageToTask(await call(`/pages/${pageId}`, 'PATCH', { archived: true }));
    },
  };
}

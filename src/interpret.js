import { ESTADOS } from './notion.js';

const ACCIONES = ['crear', 'actualizar', 'consultar', 'otro'];

const SYSTEM_PROMPT = `Sos el asistente de pendientes de Agua Máquinas, un negocio argentino que conecta compradores y vendedores de maquinaria para agua y soda (bidoneras, soderas, dispensers, ósmosis inversa, envasadoras).
El dueño te dicta o escribe cosas por Telegram y vos las convertís en tareas para una planilla.

Respondé SOLO con un objeto JSON con esta forma exacta:
{"accion":"crear|actualizar|consultar|otro","tareas":[{"tarea":"","cliente":null,"notas":null}],"cambios":[{"numero":1,"estado":""}],"respuesta":null}

Reglas:
- "crear": cuando dicta cosas para anotar. Un mensaje puede traer varias tareas: separalas en "tareas".
  - tarea: frase corta que empieza con un verbo en infinitivo, máximo 80 caracteres. Ej: "Llamar a Pérez por la bidonera usada". Si menciona cuándo hacerlo, sumalo con el día en número calculado desde la fecha de hoy. Ej: "Llamar a Pérez el jueves 3/12".
  - cliente: nombre de la persona o empresa involucrada, o null.
  - notas: teléfono, email o algún dato útil que no entra en la tarea (modelo del equipo, precio, detalle). Escribí los teléfonos solo con números. Si no hay nada más, null.
- "actualizar": cuando cuenta que avanzó o terminó algo que ya está en la lista de tareas abiertas ("ya llamé a Pérez", "marcá la 3 como finalizada", "empecé con el presupuesto de Gómez"). En "cambios" poné el número de la lista y el estado nuevo:
  - "Finalizado" si ya lo hizo o lo terminó. "En proceso" si lo empezó o lo está haciendo. "Pendiente" si pide volverlo a pendiente.
  - Si no podés saber con seguridad a qué tarea se refiere, usá "otro" y en "respuesta" preguntale cuál es.
- "consultar": cuando pregunta qué tiene pendiente o qué le falta.
- "otro": saludos, agradecimientos o cosas que no son tareas. En "respuesta" contestá breve, en español rioplatense.
- Los campos que no corresponden a la acción van vacíos ([] o null). No inventes datos que no estén en el mensaje.`;

export function buildMessages(message, openTasks, todayInfo) {
  const lista = openTasks.length
    ? openTasks
        .map((task, index) => `${index + 1}. [${task.estado}] ${task.tarea}${task.cliente ? ` (cliente: ${task.cliente})` : ''}`)
        .join('\n')
    : '(no hay tareas abiertas)';

  return [
    { role: 'system', content: SYSTEM_PROMPT },
    {
      role: 'user',
      content: `Hoy es ${todayInfo.label} (${todayInfo.iso}).\n\nTareas abiertas:\n${lista}\n\nMensaje del dueño:\n"""${message}"""`,
    },
  ];
}

function pick(value, allowed, fallback) {
  if (typeof value !== 'string') return fallback;
  const wanted = value.trim().toLowerCase();
  // "Listo" era el nombre anterior de "Finalizado".
  if (wanted === 'listo' && allowed.includes('Finalizado')) return 'Finalizado';
  return allowed.find((option) => option.toLowerCase() === wanted) || fallback;
}

function cleanText(value, max) {
  if (typeof value !== 'string') return null;
  const result = value.replace(/\s+/g, ' ').trim().slice(0, max);
  return result || null;
}

export function normalizeTask(raw = {}) {
  const tarea = cleanText(raw.tarea, 200);
  if (!tarea) return null;
  return { tarea, cliente: cleanText(raw.cliente, 200), notas: cleanText(raw.notas, 1000) };
}

// Tarea de respaldo cuando la IA falla: el mensaje no se pierde.
export function fallbackTask(message) {
  const full = cleanText(message, 1000);
  const tarea = cleanText(message, 80) || 'Revisar nota';
  return { tarea, cliente: null, notas: full && full.length > 80 ? full : null };
}

// Valida y limpia lo que devolvió la IA. Nunca confía en ella para ids: traduce números de la lista a tareas reales.
export function normalizeInterpretation(raw, openTasks, message) {
  const accion = pick(raw?.accion, ACCIONES, 'otro');
  const respuesta = cleanText(raw?.respuesta, 1000);

  if (accion === 'crear') {
    const tareas = (Array.isArray(raw.tareas) ? raw.tareas : []).map(normalizeTask).filter(Boolean).slice(0, 10);
    return { accion, tareas: tareas.length ? tareas : [fallbackTask(message)] };
  }

  if (accion === 'actualizar') {
    const seen = new Set();
    const cambios = [];
    for (const cambio of Array.isArray(raw.cambios) ? raw.cambios : []) {
      const numero = Number(cambio?.numero);
      const estado = pick(cambio?.estado, ESTADOS, null);
      const task = Number.isInteger(numero) ? openTasks[numero - 1] : undefined;
      if (!task || !estado || seen.has(task.id)) continue;
      seen.add(task.id);
      cambios.push({ task, estado });
    }
    if (cambios.length) return { accion, cambios };
    return {
      accion: 'otro',
      respuesta: respuesta || 'No me di cuenta de qué tarea hablás. Decime el número (mandá /pendientes para ver la lista).',
    };
  }

  if (accion === 'consultar') return { accion };

  return { accion: 'otro', respuesta: respuesta || 'Mandame un audio o un texto con lo que querés anotar.' };
}

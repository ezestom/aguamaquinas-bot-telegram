import { escapeHtml, taskLine } from './format.js';
import { chatJson } from './groq.js';
import { notion } from './notion.js';
import { telegram } from './telegram.js';

const SUMMARY_PROMPT = `Resumís consultas que dejan clientes en la web de Agua Máquinas (compra-venta de maquinaria para agua y soda) para una lista de pendientes que lee una persona mayor.
Respondé SOLO con un objeto JSON: {"tarea":"","resumen":""}
- tarea: empieza con "Responder a" + el nombre + sobre qué consulta, máximo 80 caracteres. Ej: "Responder a Juan por la bidonera automática".
- resumen: lo importante en una sola frase de máximo 160 caracteres: qué busca, y si los dice, presupuesto, zona y plazo. Sin saludos, sin relleno y sin teléfonos ni emails.
No inventes nada que no esté en la consulta.`;

const FIELDS = {
  id: 20,
  equipoRef: 32,
  equipo: 200,
  nombre: 80,
  whatsapp: 30,
  email: 254,
  mensaje: 1200,
  ubicacion: 100,
  presupuesto: 80,
  plazo: 40,
};

// Limpia lo que manda la web: solo los campos conocidos, como texto y con largo máximo.
export function cleanInquiry(raw = {}) {
  const inquiry = {};
  for (const [field, max] of Object.entries(FIELDS)) {
    const value = raw[field];
    inquiry[field] = typeof value === 'string' || typeof value === 'number' ? String(value).replace(/\s+/g, ' ').trim().slice(0, max) : '';
  }
  return inquiry;
}

export function inquiryForAi(inquiry) {
  return [
    `Nombre: ${inquiry.nombre}`,
    inquiry.equipo && `Equipo consultado: ${inquiry.equipo}`,
    inquiry.mensaje && `Mensaje: ${inquiry.mensaje}`,
    inquiry.ubicacion && `Zona: ${inquiry.ubicacion}`,
    inquiry.presupuesto && `Presupuesto: ${inquiry.presupuesto}`,
    inquiry.plazo && `Plazo de compra: ${inquiry.plazo}`,
  ]
    .filter(Boolean)
    .join('\n');
}

function short(value, max) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

// Arma la fila de la planilla. Los datos de contacto salen de la web, no de la IA.
export function buildWebTask(inquiry, ai = {}) {
  const fallbackTarea = `Responder a ${inquiry.nombre || 'cliente'} por ${inquiry.equipo || 'consulta de la web'}`;
  const tarea = short(typeof ai.tarea === 'string' && ai.tarea.trim() ? ai.tarea : fallbackTarea, 80);
  const resumen = short(typeof ai.resumen === 'string' && ai.resumen.trim() ? ai.resumen : inquiry.mensaje, 200);
  const reference = ['Consulta web', inquiry.id && `#${inquiry.id}`, inquiry.equipoRef && `· ${inquiry.equipoRef}`]
    .filter(Boolean)
    .join(' ');
  const notas = [resumen, inquiry.whatsapp && `WhatsApp ${inquiry.whatsapp}`, inquiry.email, reference]
    .filter(Boolean)
    .join(' · ');
  return { tarea, cliente: inquiry.nombre || null, notas };
}

// Avisa por Telegram al primer usuario autorizado (en un chat privado, el chat es el mismo ID).
function ownerChatId(env) {
  return String(env.ALLOWED_USER_IDS || '')
    .split(',')
    .map((id) => id.trim())
    .find(Boolean);
}

export async function handleWebInquiry(raw, env) {
  const inquiry = cleanInquiry(raw);
  if (!inquiry.nombre) throw new Error('Consulta web sin nombre');

  let ai = {};
  try {
    ai = await chatJson(env, [
      { role: 'system', content: SUMMARY_PROMPT },
      { role: 'user', content: inquiryForAi(inquiry) },
    ]);
  } catch (error) {
    console.error('No se pudo resumir la consulta web, se anota sin resumen', error);
  }

  const task = await notion(env).createTask(buildWebTask(inquiry, ai));

  const chatId = ownerChatId(env);
  if (chatId) {
    await telegram(env)
      .send(chatId, `🌐 <b>Consulta nueva de la web</b>\n${taskLine(task)}`, {
        reply_markup: { inline_keyboard: [[{ text: '↩️ Deshacer', callback_data: `u:${String(task.id).replace(/-/g, '')}` }]] },
      })
      .catch((error) => console.error('No se pudo avisar por Telegram', escapeHtml(error.message)));
  }
  return task;
}

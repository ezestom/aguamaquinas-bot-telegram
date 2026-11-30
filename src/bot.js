import { today, DEFAULT_TIMEZONE } from './dates.js';
import { createdMessage, escapeHtml, HELP, listMessage, updatedMessage } from './format.js';
import { chatJson, transcribe } from './groq.js';
import { buildMessages, fallbackTask, normalizeInterpretation } from './interpret.js';
import { databaseUrl, ESTADOS, notion } from './notion.js';
import { telegram } from './telegram.js';

const ESTADO_CODE = { Pendiente: 'P', 'En proceso': 'E', Finalizado: 'F' };
// "L" (Listo) queda por los botones de mensajes viejos.
const CODE_ESTADO = { P: 'Pendiente', E: 'En proceso', F: 'Finalizado', L: 'Finalizado' };

export function isAllowed(env, userId) {
  const allowed = String(env.ALLOWED_USER_IDS || '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);
  return userId != null && allowed.includes(String(userId));
}

const compactId = (id) => String(id).replace(/-/g, '');

function undoCreateKeyboard(tasks) {
  return tasks.map((task, index) => [
    {
      text: tasks.length === 1 ? '↩️ Deshacer' : `↩️ Deshacer ${index + 1}`,
      callback_data: `u:${compactId(task.id)}`,
    },
  ]);
}

function undoUpdateKeyboard(changes) {
  return changes.map(({ task }, index) => [
    {
      text: changes.length === 1 ? '↩️ Deshacer' : `↩️ Deshacer ${index + 1}`,
      callback_data: `r:${compactId(task.id)}:${ESTADO_CODE[task.estado] || 'P'}`,
    },
  ]);
}

export async function handleUpdate(update, env) {
  if (update.callback_query) return handleCallback(update.callback_query, env);

  const message = update.message;
  if (!message || message.chat?.type !== 'private') return;

  const tg = telegram(env);
  const chatId = message.chat.id;
  const userId = message.from?.id;
  const text = typeof message.text === 'string' ? message.text.trim() : '';

  if (text === '/id' || text.startsWith('/id@')) {
    return tg.send(chatId, `Tu ID de Telegram es <code>${userId}</code>`);
  }
  if (!isAllowed(env, userId)) {
    return tg.send(chatId, `🔒 Este bot es privado.\nTu ID de Telegram es <code>${userId}</code>`);
  }

  if (text.startsWith('/')) return handleCommand(text, chatId, env, tg);

  let content = text;
  let transcript = null;

  try {
    const audio = message.voice || message.audio;
    if (audio) {
      await tg.typing(chatId);
      const { blob, filename } = await tg.downloadFile(audio.file_id);
      transcript = await transcribe(env, blob, filename);
      content = transcript;
      if (!content) return tg.send(chatId, '🤷 No escuché nada en el audio. ¿Lo mandás de nuevo?');
    } else if (!content) {
      return tg.send(chatId, 'Mandame un audio o un texto con lo que querés anotar.');
    } else {
      await tg.typing(chatId);
    }

    await processMessage({ content, transcript, chatId, env, tg });
  } catch (error) {
    console.error('Error procesando mensaje', error);
    const lost = content ? `\n\nLo que recibí:\n<i>${escapeHtml(content)}</i>` : '';
    await tg.send(chatId, `⚠️ No pude anotarlo: ${escapeHtml(error.message)}${lost}`);
  }
}

async function processMessage({ content, transcript, chatId, env, tg }) {
  const db = notion(env);
  const openTasks = await db.openTasks();

  let result;
  let aiFailed = false;
  try {
    const raw = await chatJson(env, buildMessages(content, openTasks, today(env.TIMEZONE || DEFAULT_TIMEZONE)));
    result = normalizeInterpretation(raw, openTasks, content);
  } catch (error) {
    // Si la IA falla, igual anotamos el mensaje tal cual para no perderlo.
    console.error('Falló la interpretación, guardo sin clasificar', error);
    aiFailed = true;
    result = { accion: 'crear', tareas: [fallbackTask(content)] };
  }

  if (result.accion === 'crear') {
    const created = [];
    for (const task of result.tareas) {
      created.push(await db.createTask(task));
    }
    const note = aiFailed ? '\n\n⚠️ La IA no respondió: lo guardé sin clasificar, revisalo en Notion.' : '';
    return tg.send(chatId, createdMessage(created, transcript) + note, {
      reply_markup: { inline_keyboard: undoCreateKeyboard(created) },
    });
  }

  if (result.accion === 'actualizar') {
    for (const change of result.cambios) await db.setEstado(change.task.id, change.estado);
    return tg.send(chatId, updatedMessage(result.cambios), {
      reply_markup: { inline_keyboard: undoUpdateKeyboard(result.cambios) },
    });
  }

  if (result.accion === 'consultar') {
    return tg.send(chatId, listMessage(openTasks, { url: databaseUrl(env) }));
  }

  return tg.send(chatId, escapeHtml(result.respuesta));
}

async function handleCommand(text, chatId, env, tg) {
  const command = text.split(/[\s@]/)[0].toLowerCase();
  if (command === '/pendientes' || command === '/lista') {
    const openTasks = await notion(env).openTasks();
    return tg.send(chatId, listMessage(openTasks, { url: databaseUrl(env) }));
  }
  return tg.send(chatId, HELP);
}

async function handleCallback(callback, env) {
  const tg = telegram(env);
  if (!isAllowed(env, callback.from?.id)) return tg.answerCallback(callback.id, 'No autorizado');

  const [kind, pageId, code] = String(callback.data || '').split(':');
  const db = notion(env);
  const chatId = callback.message?.chat?.id;
  const messageId = callback.message?.message_id;

  try {
    let notice;
    if (kind === 'u' && pageId) {
      const task = await db.archive(pageId);
      notice = `↩️ Borré «${task.tarea}»`;
    } else if (kind === 'r' && pageId && ESTADOS.includes(CODE_ESTADO[code] ?? '')) {
      const task = await db.setEstado(pageId, CODE_ESTADO[code]);
      notice = `↩️ «${task.tarea}» volvió a ${CODE_ESTADO[code]}`;
    } else {
      return tg.answerCallback(callback.id, 'Botón desconocido');
    }

    await tg.answerCallback(callback.id, notice.slice(0, 190));
    if (chatId && messageId) {
      const keyboard = (callback.message.reply_markup?.inline_keyboard || [])
        .map((row) => row.filter((button) => button.callback_data !== callback.data))
        .filter((row) => row.length);
      await tg.setButtons(chatId, messageId, keyboard).catch(() => {});
      await tg.send(chatId, escapeHtml(notice));
    }
  } catch (error) {
    console.error('Error deshaciendo', error);
    await tg.answerCallback(callback.id, 'No pude deshacerlo').catch(() => {});
  }
}

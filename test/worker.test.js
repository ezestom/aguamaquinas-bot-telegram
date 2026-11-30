import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import worker from '../src/index.js';

const env = {
  TELEGRAM_BOT_TOKEN: 'TOKEN',
  TELEGRAM_WEBHOOK_SECRET: 'secreto-de-prueba-123',
  ALLOWED_USER_IDS: '111, 222',
  GROQ_API_KEY: 'gsk_test',
  NOTION_TOKEN: 'ntn_test',
  NOTION_DATABASE_ID: 'db123',
  TIMEZONE: 'America/Argentina/Buenos_Aires',
};

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

function notionPage(id, props) {
  return {
    id,
    url: `https://notion.so/${id}`,
    properties: {
      Tarea: { title: [{ plain_text: props.tarea }] },
      Estado: { select: { name: props.estado || '🔴 Pendiente' } },
      Cliente: { rich_text: props.cliente ? [{ plain_text: props.cliente }] : [] },
      Notas: { rich_text: props.notas ? [{ plain_text: props.notas }] : [] },
      Fecha: { created_time: '2026-11-30T13:17:00.000Z' },
    },
  };
}

// fetch falso: responde según la URL y guarda cada llamada.
function mockFetch({ ai, openPages = [], transcript = 'texto del audio', aiStatus = 200 }) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : init.body;
    calls.push({ url: String(url), method: init.method || 'GET', body, headers: init.headers });
    const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
    const u = String(url);

    if (u.startsWith('https://api.telegram.org/file/')) return new Response(new Blob(['OggS']));
    if (u.endsWith('/getFile')) return json({ ok: true, result: { file_path: 'voice/file_1.oga' } });
    if (u.startsWith('https://api.telegram.org/')) return json({ ok: true, result: { message_id: 1 } });
    if (u.endsWith('/audio/transcriptions')) return json({ text: transcript });
    if (u.endsWith('/chat/completions')) {
      if (aiStatus !== 200) return json({ error: 'caído' }, aiStatus);
      return json({ choices: [{ message: { content: JSON.stringify(ai) } }] });
    }
    if (u.endsWith('/query')) return json({ results: openPages });
    if (u.endsWith('/v1/pages') && init.method === 'POST') {
      return json(notionPage(`page-${calls.length}`, { tarea: body.properties.Tarea.title[0].text.content, notas: body.properties.Notas.rich_text[0]?.text.content }));
    }
    if (u.includes('/v1/pages/') && init.method === 'PATCH') {
      return json(notionPage(u.split('/').pop(), { tarea: 'Llamar a Pérez', estado: body.properties?.Estado?.select?.name }));
    }
    throw new Error(`URL no esperada en el test: ${u}`);
  };
  return calls;
}

async function send(update, secret = env.TELEGRAM_WEBHOOK_SECRET) {
  const pending = [];
  const response = await worker.fetch(
    new Request('https://bot.example/telegram', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': secret },
      body: JSON.stringify(update),
    }),
    env,
    { waitUntil: (promise) => pending.push(promise) },
  );
  await Promise.all(pending);
  return response;
}

const textMessage = (text, from = 111) => ({ message: { message_id: 5, chat: { id: from, type: 'private' }, from: { id: from }, text } });
const sentMessages = (calls) => calls.filter((call) => call.url.endsWith('/sendMessage')).map((call) => call.body);

test('rechaza pedidos sin la clave secreta del webhook', async () => {
  const calls = mockFetch({});
  const response = await send(textMessage('hola'), 'otra');
  assert.equal(response.status, 403);
  assert.equal(calls.length, 0);
});

test('un desconocido recibe su ID y no toca Notion', async () => {
  const calls = mockFetch({});
  await send(textMessage('anotá algo', 999));
  const [message] = sentMessages(calls);
  assert.match(message.text, /privado/);
  assert.match(message.text, /999/);
  assert.equal(calls.some((call) => call.url.includes('notion')), false);
});

test('texto → tarea en Notion con botón de deshacer', async () => {
  const calls = mockFetch({
    ai: { accion: 'crear', tareas: [{ tarea: 'Llamar a Pérez por la bidonera', cliente: 'Pérez', notas: '1155551234' }] },
  });
  await send(textMessage('llamar a pérez por la bidonera, su número es 11 5555 1234'));

  const created = calls.find((call) => call.url.endsWith('/v1/pages'));
  assert.equal(created.body.parent.database_id, 'db123');
  assert.deepEqual(Object.keys(created.body.properties), ['Tarea', 'Estado', 'Cliente', 'Notas']);
  assert.equal(created.body.properties.Tarea.title[0].text.content, 'Llamar a Pérez por la bidonera');
  assert.equal(created.body.properties.Estado.select.name, '🔴 Pendiente');
  assert.equal(created.body.icon.emoji, '📞');
  assert.equal(created.body.properties.Cliente.rich_text[0].text.content, 'Pérez');
  assert.equal(created.body.properties.Notas.rich_text[0].text.content, '1155551234');
  assert.equal(created.headers.authorization, 'Bearer ntn_test');

  const [reply] = sentMessages(calls);
  assert.match(reply.text, /Anotado/);
  assert.match(reply.reply_markup.inline_keyboard[0][0].callback_data, /^u:page\d+$/);
});

test('audio → transcripción → tarea', async () => {
  const calls = mockFetch({ ai: { accion: 'crear', tareas: [{ tarea: 'Pasar precio a Gómez', cliente: 'Gómez' }] }, transcript: 'pasarle precio a gómez' });
  await send({ message: { message_id: 6, chat: { id: 222, type: 'private' }, from: { id: 222 }, voice: { file_id: 'F1' } } });

  const transcription = calls.find((call) => call.url.endsWith('/audio/transcriptions'));
  assert.equal(transcription.body.get('file').name, 'file_1.ogg');
  assert.equal(transcription.body.get('language'), 'es');
  const created = calls.find((call) => call.url.endsWith('/v1/pages'));
  assert.equal(created.body.properties.Tarea.title[0].text.content, 'Pasar precio a Gómez');
  const [reply] = sentMessages(calls);
  assert.match(reply.text, /pasarle precio a gómez/);
});

test('si la IA falla, guarda el texto igual y avisa', async () => {
  const calls = mockFetch({ aiStatus: 500 });
  await send(textMessage('revisar bomba de la sodera de Ruiz'));
  const created = calls.find((call) => call.url.endsWith('/v1/pages'));
  assert.equal(created.body.properties.Tarea.title[0].text.content, 'revisar bomba de la sodera de Ruiz');
  assert.match(sentMessages(calls)[0].text, /sin clasificar/);
});

test('"ya llamé a Pérez" marca la tarea como Finalizado y guarda el estado anterior para deshacer', async () => {
  const calls = mockFetch({
    ai: { accion: 'actualizar', cambios: [{ numero: 1, estado: 'Finalizado' }] },
    openPages: [notionPage('p-1', { tarea: 'Llamar a Pérez', estado: 'En proceso' })],
  });
  await send(textMessage('ya llamé a pérez'));
  const patch = calls.find((call) => call.method === 'PATCH');
  assert.match(patch.url, /\/pages\/p-1$/);
  assert.equal(patch.body.properties.Estado.select.name, '✅ Finalizado');
  const [reply] = sentMessages(calls);
  assert.equal(reply.reply_markup.inline_keyboard[0][0].callback_data, 'r:p1:E');
});

test('/pendientes lista primero Pendiente y después En proceso', async () => {
  const calls = mockFetch({
    openPages: [
      notionPage('p-1', { tarea: 'Presupuesto Ruiz', estado: 'En proceso' }),
      notionPage('p-2', { tarea: 'Llamar a Pérez', cliente: 'Pérez', notas: '1155551234' }),
    ],
  });
  await send(textMessage('/pendientes'));
  const [reply] = sentMessages(calls);
  assert.match(reply.text, /1. 📞 Llamar a Pérez · <i>Pérez<\/i> · 1155551234[\s\S]*2. 💰 Presupuesto Ruiz/);
  assert.equal(calls.some((call) => call.url.endsWith('/chat/completions')), false);
});

test('botón deshacer manda la tarea a la papelera', async () => {
  const calls = mockFetch({});
  await send({
    callback_query: {
      id: 'cb1',
      from: { id: 111 },
      data: 'u:abc123',
      message: { message_id: 9, chat: { id: 111 }, reply_markup: { inline_keyboard: [[{ text: '↩️ Deshacer', callback_data: 'u:abc123' }]] } },
    },
  });
  const patch = calls.find((call) => call.method === 'PATCH');
  assert.match(patch.url, /\/pages\/abc123$/);
  assert.equal(patch.body.archived, true);
  const markup = calls.find((call) => call.url.endsWith('/editMessageReplyMarkup'));
  assert.deepEqual(markup.body.reply_markup.inline_keyboard, []);
});

test('botón deshacer de otra persona no hace nada', async () => {
  const calls = mockFetch({});
  await send({ callback_query: { id: 'cb2', from: { id: 999 }, data: 'u:abc123', message: { message_id: 9, chat: { id: 999 } } } });
  assert.equal(calls.some((call) => call.url.includes('notion')), false);
});

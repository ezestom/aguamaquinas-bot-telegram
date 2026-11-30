import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import worker from '../src/index.js';
import { buildWebTask, cleanInquiry, inquiryForAi } from '../src/web.js';

const env = {
  TELEGRAM_BOT_TOKEN: 'TOKEN',
  TELEGRAM_WEBHOOK_SECRET: 'secreto-telegram-123',
  WEB_INQUIRY_SECRET: 'secreto-web-123',
  ALLOWED_USER_IDS: '111',
  GROQ_API_KEY: 'gsk_test',
  NOTION_TOKEN: 'ntn_test',
  NOTION_DATABASE_ID: 'db123',
};

const inquiry = {
  id: 57,
  equipoRef: 'EJ-1234',
  equipo: 'Bidonera automática 20 L',
  nombre: 'Juan Gómez',
  whatsapp: '+5491155551234',
  email: 'juan@mail.com',
  mensaje: 'Hola qué tal, buenas tardes, quería saber si la bidonera sigue disponible y si hacen envíos a Córdoba, tengo un presupuesto de 3000 dólares más o menos, gracias!!',
  ubicacion: 'Córdoba',
  presupuesto: 'USD 3000',
  plazo: 'Este mes',
};

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

test('limpia campos desconocidos y recorta largos', () => {
  const clean = cleanInquiry({ ...inquiry, nombre: `  ${'x'.repeat(200)} `, hack: 'no', mensaje: { a: 1 } });
  assert.equal(clean.nombre.length, 80);
  assert.equal(clean.mensaje, '');
  assert.equal('hack' in clean, false);
  assert.equal(clean.id, '57');
});

test('la IA no recibe teléfono ni email', () => {
  const text = inquiryForAi(cleanInquiry(inquiry));
  assert.doesNotMatch(text, /5491155551234|juan@mail\.com/);
  assert.match(text, /Bidonera automática/);
});

test('fila resumida con contacto y referencia', () => {
  const task = buildWebTask(cleanInquiry(inquiry), {
    tarea: 'Responder a Juan por la bidonera automática',
    resumen: 'Quiere la bidonera de 20 L con envío a Córdoba; presupuesto USD 3000, compra este mes.',
  });
  assert.deepEqual(task, {
    tarea: 'Responder a Juan por la bidonera automática',
    cliente: 'Juan Gómez',
    notas: 'Quiere la bidonera de 20 L con envío a Córdoba; presupuesto USD 3000, compra este mes. · WhatsApp +5491155551234 · juan@mail.com · Consulta web #57 · EJ-1234',
  });
});

test('sin IA igual arma una fila útil y corta', () => {
  const task = buildWebTask(cleanInquiry(inquiry), {});
  assert.equal(task.tarea, 'Responder a Juan Gómez por Bidonera automática 20 L');
  assert.ok(task.notas.startsWith('Hola qué tal'));
  assert.ok(task.notas.split(' · ')[0].length <= 200);
});

function mockFetch({ aiStatus = 200 } = {}) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : init.body;
    calls.push({ url: u, body });
    const json = (data, status = 200) => new Response(JSON.stringify(data), { status });
    if (u.endsWith('/chat/completions')) {
      if (aiStatus !== 200) return json({}, aiStatus);
      return json({ choices: [{ message: { content: JSON.stringify({ tarea: 'Responder a Juan por la bidonera', resumen: 'Quiere la bidonera con envío a Córdoba.' }) } }] });
    }
    if (u.endsWith('/v1/pages')) {
      return json({
        id: 'abc-1',
        properties: {
          Tarea: { title: [{ plain_text: body.properties.Tarea.title[0].text.content }] },
          Estado: { select: { name: '🔴 Pendiente' } },
          Cliente: { rich_text: [{ plain_text: 'Juan Gómez' }] },
          Notas: { rich_text: [{ plain_text: body.properties.Notas.rich_text[0].text.content }] },
        },
      });
    }
    if (u.startsWith('https://api.telegram.org/')) return json({ ok: true, result: {} });
    throw new Error(`URL no esperada: ${u}`);
  };
  return calls;
}

async function post(body, auth = `Bearer ${env.WEB_INQUIRY_SECRET}`) {
  const pending = [];
  const response = await worker.fetch(
    new Request('https://bot.example/web/consulta', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: auth },
      body: JSON.stringify(body),
    }),
    env,
    { waitUntil: (promise) => pending.push(promise) },
  );
  await Promise.all(pending);
  return response;
}

test('la web sin clave correcta no puede anotar nada', async () => {
  const calls = mockFetch();
  assert.equal((await post(inquiry, 'Bearer otra')).status, 403);
  assert.equal((await post(inquiry, '')).status, 403);
  assert.equal(calls.length, 0);
});

test('consulta web → fila en Notion + aviso por Telegram', async () => {
  const calls = mockFetch();
  const response = await post(inquiry);
  assert.equal(response.status, 202);

  const created = calls.find((call) => call.url.endsWith('/v1/pages'));
  assert.equal(created.body.properties.Tarea.title[0].text.content, 'Responder a Juan por la bidonera');
  assert.equal(created.body.properties.Cliente.rich_text[0].text.content, 'Juan Gómez');
  assert.match(created.body.properties.Notas.rich_text[0].text.content, /WhatsApp \+5491155551234 · juan@mail\.com · Consulta web #57/);
  assert.equal(created.body.icon.emoji, '💬');

  const ai = calls.find((call) => call.url.endsWith('/chat/completions'));
  assert.doesNotMatch(JSON.stringify(ai.body), /5491155551234|juan@mail/);

  const telegramMessage = calls.find((call) => call.url.endsWith('/sendMessage'));
  assert.equal(telegramMessage.body.chat_id, '111');
  assert.match(telegramMessage.body.text, /Consulta nueva de la web/);
});

test('si Groq falla, la consulta se anota igual', async () => {
  const calls = mockFetch({ aiStatus: 500 });
  await post(inquiry);
  const created = calls.find((call) => call.url.endsWith('/v1/pages'));
  assert.equal(created.body.properties.Tarea.title[0].text.content, 'Responder a Juan Gómez por Bidonera automática 20 L');
});

import { handleUpdate } from './bot.js';
import { handleWebInquiry } from './web.js';

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (request.method === 'GET' && url.pathname === '/') {
      return new Response('Bot de Agua Máquinas funcionando.');
    }

    // La web de Agua Máquinas avisa acá cada consulta nueva.
    if (request.method === 'POST' && url.pathname === '/web/consulta') {
      const auth = request.headers.get('authorization') || '';
      if (!env.WEB_INQUIRY_SECRET || auth !== `Bearer ${env.WEB_INQUIRY_SECRET}`) {
        return new Response('Forbidden', { status: 403 });
      }
      let inquiry;
      try {
        inquiry = await request.json();
      } catch {
        return new Response('Bad request', { status: 400 });
      }
      // Respondemos enseguida para que la web no espere a Groq ni a Notion.
      ctx.waitUntil(handleWebInquiry(inquiry, env).catch((error) => console.error('Fallo anotando consulta web', error)));
      return new Response('ok', { status: 202 });
    }
    if (request.method !== 'POST' || url.pathname !== '/telegram') {
      return new Response('Not found', { status: 404 });
    }

    const secret = request.headers.get('X-Telegram-Bot-Api-Secret-Token');
    if (!env.TELEGRAM_WEBHOOK_SECRET || secret !== env.TELEGRAM_WEBHOOK_SECRET) {
      return new Response('Forbidden', { status: 403 });
    }

    let update;
    try {
      update = await request.json();
    } catch {
      return new Response('Bad request', { status: 400 });
    }

    // Respondemos enseguida a Telegram y procesamos en segundo plano,
    // así Telegram no reenvía el mensaje mientras esperamos a Groq o Notion.
    ctx.waitUntil(
      handleUpdate(update, env).catch((error) => console.error('Fallo procesando update', error)),
    );
    return new Response('ok');
  },
};

// Conecta el bot de Telegram con el Worker publicado.
// Uso: npm run webhook -- https://aguamaquinas-bot.TU-CUENTA.workers.dev
// Lee TELEGRAM_BOT_TOKEN y TELEGRAM_WEBHOOK_SECRET de .dev.vars.

const workerUrl = process.argv[2];
const { TELEGRAM_BOT_TOKEN: token, TELEGRAM_WEBHOOK_SECRET: secret } = process.env;

if (!workerUrl || !/^https:\/\//.test(workerUrl)) {
  console.error('Pasá la dirección del Worker: npm run webhook -- https://aguamaquinas-bot.TU-CUENTA.workers.dev');
  process.exit(1);
}
if (!token || !secret) {
  console.error('Faltan TELEGRAM_BOT_TOKEN o TELEGRAM_WEBHOOK_SECRET en .dev.vars');
  process.exit(1);
}
if (!/^[A-Za-z0-9_-]{16,256}$/.test(secret)) {
  console.error('TELEGRAM_WEBHOOK_SECRET tiene que tener entre 16 y 256 letras, números, - o _');
  process.exit(1);
}

async function call(method, body) {
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!data.ok) throw new Error(`${method}: ${data.description}`);
  return data.result;
}

const url = `${workerUrl.replace(/\/+$/, '')}/telegram`;
await call('setWebhook', {
  url,
  secret_token: secret,
  allowed_updates: ['message', 'callback_query'],
  drop_pending_updates: true,
});
await call('setMyCommands', {
  commands: [
    { command: 'pendientes', description: 'Ver la lista de pendientes' },
    { command: 'ayuda', description: 'Cómo usar el bot' },
    { command: 'id', description: 'Ver mi ID de Telegram' },
  ],
});
const info = await call('getWebhookInfo', {});
console.log(`✅ Webhook conectado a ${info.url}`);
if (info.last_error_message) console.log(`Último error informado por Telegram: ${info.last_error_message}`);

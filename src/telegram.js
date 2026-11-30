const API = 'https://api.telegram.org';

// Groq acepta .ogg pero no .oga, que es como Telegram nombra las notas de voz.
export function audioFilename(filePath = '') {
  const name = filePath.split('/').pop() || 'audio.ogg';
  return name.replace(/\.oga$/i, '.ogg').replace(/^[^.]+$/, (base) => `${base}.ogg`);
}

export function telegram(env) {
  const base = `${API}/bot${env.TELEGRAM_BOT_TOKEN}`;

  async function call(method, body) {
    const response = await fetch(`${base}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await response.json().catch(() => ({}));
    if (!data.ok) throw new Error(`Telegram ${method}: ${data.description || response.status}`);
    return data.result;
  }

  return {
    call,
    send(chatId, text, extra = {}) {
      return call('sendMessage', {
        chat_id: chatId,
        text,
        parse_mode: 'HTML',
        link_preview_options: { is_disabled: true },
        ...extra,
      });
    },
    answerCallback(callbackId, text) {
      return call('answerCallbackQuery', { callback_query_id: callbackId, text });
    },
    setButtons(chatId, messageId, inlineKeyboard) {
      return call('editMessageReplyMarkup', {
        chat_id: chatId,
        message_id: messageId,
        reply_markup: { inline_keyboard: inlineKeyboard },
      });
    },
    typing(chatId) {
      return call('sendChatAction', { chat_id: chatId, action: 'typing' }).catch(() => {});
    },
    async downloadFile(fileId) {
      const file = await call('getFile', { file_id: fileId });
      const response = await fetch(`${API}/file/bot${env.TELEGRAM_BOT_TOKEN}/${file.file_path}`);
      if (!response.ok) throw new Error(`No pude bajar el audio de Telegram (${response.status})`);
      return { blob: await response.blob(), filename: audioFilename(file.file_path) };
    },
  };
}

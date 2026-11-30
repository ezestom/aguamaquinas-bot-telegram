const API = 'https://api.groq.com/openai/v1';

// Palabras del rubro para que Whisper las escriba bien.
const VOCABULARY =
  'Agua Máquinas. Bidonera, sodera, dispenser, ósmosis inversa, envasadora, llenadora, lavadora de bidones, sifones, presupuesto, cliente, WhatsApp.';

async function groqError(response, what) {
  const detail = (await response.text().catch(() => '')).slice(0, 200);
  return new Error(`Groq ${what} respondió ${response.status} ${detail}`.trim());
}

export async function transcribe(env, blob, filename) {
  const form = new FormData();
  form.append('file', blob, filename);
  form.append('model', env.GROQ_TRANSCRIBE_MODEL || 'whisper-large-v3-turbo');
  form.append('language', 'es');
  form.append('response_format', 'json');
  form.append('prompt', VOCABULARY);

  const response = await fetch(`${API}/audio/transcriptions`, {
    method: 'POST',
    headers: { authorization: `Bearer ${env.GROQ_API_KEY}` },
    body: form,
  });
  if (!response.ok) throw await groqError(response, '(transcripción)');
  const data = await response.json();
  return String(data.text || '').trim();
}

export async function chatJson(env, messages) {
  const response = await fetch(`${API}/chat/completions`, {
    method: 'POST',
    headers: { authorization: `Bearer ${env.GROQ_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      model: env.GROQ_MODEL || 'openai/gpt-oss-120b',
      messages,
      temperature: 0.1,
      response_format: { type: 'json_object' },
    }),
  });
  if (!response.ok) throw await groqError(response, '(interpretación)');
  const data = await response.json();
  const content = data.choices?.[0]?.message?.content || '';
  try {
    return JSON.parse(content);
  } catch {
    throw new Error('La IA no devolvió un JSON válido');
  }
}

import { taskIcon } from './notion.js';

const ESTADO_ICON = { Pendiente: '🔴', 'En proceso': '🟡', Finalizado: '✅' };

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function taskLine(task) {
  const parts = [`${taskIcon(task.tarea)} ${escapeHtml(task.tarea)}`];
  if (task.cliente) parts.push(`<i>${escapeHtml(task.cliente)}</i>`);
  if (task.notas) parts.push(escapeHtml(task.notas.length > 80 ? `${task.notas.slice(0, 79)}…` : task.notas));
  return parts.join(' · ');
}

export function createdMessage(tasks, transcript) {
  const title = tasks.length === 1 ? '✅ <b>Anotado</b>' : `✅ <b>Anoté ${tasks.length} tareas</b>`;
  const lines = tasks.map((task, index) => (tasks.length === 1 ? taskLine(task) : `${index + 1}. ${taskLine(task)}`));
  return [title, ...lines, transcript ? `\n🎙️ <i>${escapeHtml(transcript)}</i>` : ''].filter(Boolean).join('\n');
}

export function updatedMessage(changes) {
  const lines = changes.map(
    ({ task, estado }) => `${ESTADO_ICON[estado] || '•'} ${escapeHtml(task.tarea)} → <b>${escapeHtml(estado)}</b>`,
  );
  return ['🔄 <b>Actualizado</b>', ...lines].join('\n');
}

// Lista numerada igual que la que ve la IA, para que "marcá la 3" coincida.
export function listMessage(openTasks, { url } = {}) {
  const footer = url ? `\n\n<a href="${escapeHtml(url)}">Abrir en Notion</a>` : '';
  if (!openTasks.length) return `🎉 No hay nada pendiente.${footer}`;

  const numbered = openTasks.map((task, index) => ({ task, numero: index + 1 }));
  const sections = ['Pendiente', 'En proceso']
    .map((estado) => {
      const rows = numbered.filter(({ task }) => task.estado === estado);
      if (!rows.length) return '';
      return [`${ESTADO_ICON[estado]} <b>${estado}</b>`, ...rows.map(({ task, numero }) => `${numero}. ${taskLine(task)}`)].join(
        '\n',
      );
    })
    .filter(Boolean);

  return [`📋 <b>Pendientes (${openTasks.length})</b>`, ...sections].join('\n\n') + footer;
}

export const HELP = `👋 <b>Bot de pendientes de Agua Máquinas</b>

Mandame un <b>audio</b> o un <b>texto</b> y lo anoto en Notion. Por ejemplo:
• «Llamar a Pérez por la bidonera, su número es 11 5555 1234»
• «Contestarle a Gómez el precio de la sodera y pasarle presupuesto a Ruiz»
• «Ya llamé a Pérez» o «marcá la 3 como finalizada»
• «¿Qué tengo pendiente?»

Comandos:
/pendientes · ver la lista
/id · ver tu ID de Telegram`;

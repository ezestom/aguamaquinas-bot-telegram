import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isValidIsoDate, today } from '../src/dates.js';
import { escapeHtml, listMessage, taskLine } from '../src/format.js';
import { buildMessages, fallbackTask, normalizeInterpretation } from '../src/interpret.js';
import { estadoFromLabel, pageToTask, taskIcon, taskProperties } from '../src/notion.js';
import { audioFilename } from '../src/telegram.js';

const open = [
  { id: 'a', tarea: 'Llamar a Pérez', estado: 'Pendiente', cliente: 'Pérez' },
  { id: 'b', tarea: 'Presupuesto Gómez', estado: 'En proceso', cliente: 'Gómez', notas: 'gomez@mail.com' },
];

test('normaliza tareas nuevas: tarea, cliente y notas', () => {
  const result = normalizeInterpretation(
    {
      accion: 'CREAR',
      tareas: [
        { tarea: '  Llamar a  Pérez ', cliente: 'Pérez', notas: 'Tel 1155551234', prioridad: 'Alta' },
        { tarea: '', cliente: 'X' },
        { tarea: 'Pasar precio', cliente: '', notas: 42 },
      ],
    },
    open,
    'x',
  );
  assert.equal(result.accion, 'crear');
  assert.deepEqual(result.tareas, [
    { tarea: 'Llamar a Pérez', cliente: 'Pérez', notas: 'Tel 1155551234' },
    { tarea: 'Pasar precio', cliente: null, notas: null },
  ]);
});

test('si la IA no devuelve tareas, guarda el mensaje igual', () => {
  const result = normalizeInterpretation({ accion: 'crear', tareas: [] }, open, 'Revisar la bomba de la sodera');
  assert.equal(result.tareas[0].tarea, 'Revisar la bomba de la sodera');
  const long = fallbackTask('a'.repeat(120));
  assert.equal(long.tarea.length, 80);
  assert.equal(long.notas.length, 120);
});

test('traduce números de la lista a tareas reales e ignora los inválidos', () => {
  const result = normalizeInterpretation(
    { accion: 'actualizar', cambios: [{ numero: 2, estado: 'finalizado' }, { numero: 9, estado: 'Finalizado' }, { numero: 2, estado: 'Pendiente' }] },
    open,
    'x',
  );
  assert.equal(result.cambios.length, 1);
  assert.equal(result.cambios[0].task.id, 'b');
  assert.equal(result.cambios[0].estado, 'Finalizado');
});

test('"Listo" se entiende como Finalizado', () => {
  const result = normalizeInterpretation({ accion: 'actualizar', cambios: [{ numero: 1, estado: 'Listo' }] }, open, 'x');
  assert.equal(result.cambios[0].estado, 'Finalizado');
});

test('actualizar sin tarea identificable pide aclaración', () => {
  const result = normalizeInterpretation({ accion: 'actualizar', cambios: [{ numero: 7, estado: 'Finalizado' }] }, open, 'x');
  assert.equal(result.accion, 'otro');
  assert.match(result.respuesta, /número/);
});

test('consultar', () => {
  assert.deepEqual(normalizeInterpretation({ accion: 'consultar' }, open, 'x'), { accion: 'consultar' });
});

test('el prompt numera las tareas abiertas e incluye la fecha', () => {
  const [system, user] = buildMessages('hola', open, { iso: '2026-11-29', label: 'domingo, 29 de noviembre de 2026' });
  assert.match(user.content, /1\. \[Pendiente\] Llamar a Pérez \(cliente: Pérez\)/);
  assert.match(user.content, /2026-11-29/);
  assert.match(system.content, /Finalizado/);
  assert.doesNotMatch(system.content, /prioridad|fecha_limite/);
});

test('fechas', () => {
  assert.equal(today('America/Argentina/Buenos_Aires', new Date('2026-11-30T02:00:00Z')).iso, '2026-11-29');
  assert.equal(isValidIsoDate('2026-02-29'), false);
});

test('propiedades de Notion: solo Tarea, Estado, Cliente y Notas', () => {
  const properties = taskProperties({ tarea: 'Llamar', cliente: 'Pérez', notas: '1155551234' });
  assert.deepEqual(Object.keys(properties), ['Tarea', 'Estado', 'Cliente', 'Notas']);
  assert.equal(properties.Estado.select.name, '🔴 Pendiente');

  const back = pageToTask({
    id: 'x',
    url: 'u',
    properties: {
      Tarea: { title: [{ plain_text: 'Llamar' }] },
      Estado: { select: { name: '🔴 Pendiente' } },
      Cliente: { rich_text: [{ plain_text: 'Pérez' }] },
      Notas: { rich_text: [{ plain_text: '1155551234' }] },
      Fecha: { created_time: '2026-11-30T13:17:00.000Z' },
    },
  });
  assert.deepEqual(back, { id: 'x', url: 'u', tarea: 'Llamar', estado: 'Pendiente', cliente: 'Pérez', notas: '1155551234', fecha: '2026-11-30T13:17:00.000Z' });
});

test('lista agrupada, escapada y con notas recortadas', () => {
  const message = listMessage([{ ...open[0], tarea: '<b>x</b>' }, open[1]], { url: 'https://notion.so/x' });
  assert.match(message, /Pendientes \(2\)/);
  assert.match(message, /🔴 <b>Pendiente<\/b>\n1\. 📌 &lt;b&gt;x&lt;\/b&gt; · <i>Pérez<\/i>/);
  assert.match(message, /🟡 <b>En proceso<\/b>\n2\. 💰 Presupuesto Gómez · <i>Gómez<\/i> · gomez@mail.com/);
  assert.match(listMessage([], {}), /No hay nada/);
  assert.ok(taskLine({ tarea: 't', notas: 'n'.repeat(200) }).length < 90);
  assert.equal(escapeHtml('a&b'), 'a&amp;b');
});

test('nombre de archivo de audio compatible con Groq', () => {
  assert.equal(audioFilename('voice/file_12.oga'), 'file_12.ogg');
  assert.equal(audioFilename('music/nota.m4a'), 'nota.m4a');
  assert.equal(audioFilename('voice/file_3'), 'file_3.ogg');
});

test('íconos por tipo de tarea', () => {
  assert.equal(taskIcon('Llamar a Pérez'), '📞');
  assert.equal(taskIcon('Contestarle a Gómez por WhatsApp'), '💬');
  assert.equal(taskIcon('Pasar presupuesto a Ruiz'), '💰');
  assert.equal(taskIcon('Enviar la bidonera a Rosario'), '🚚');
  assert.equal(taskIcon('Esperar el celular de Mercadolibre'), '⏳');
  assert.equal(taskIcon('Comprar repuestos'), '📌');
});

test('estados con ícono en Notion y sin ícono en el código', () => {
  assert.equal(estadoFromLabel('✅ Finalizado'), 'Finalizado');
  assert.equal(estadoFromLabel('En proceso'), 'En proceso');
  assert.equal(estadoFromLabel('Otra cosa'), null);
});

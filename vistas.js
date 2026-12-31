export const esc = (v) => String(v).replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const pagina = (titulo, cuerpo, usuario) => `<!doctype html>
<html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(titulo)}</title><link rel="stylesheet" href="/estilo.css"></head><body>
<header><strong>Libreta de notas</strong>${usuario ? `<nav>
<a href="/">Inicio</a><a href="/clave">Cambiar clave</a>
<form method="post" action="/salir"><button class="enlace">Salir</button></form></nav>` : ''}</header>
<main><h1>${esc(titulo)}</h1>${cuerpo}</main><script src="/app.js"></script></body></html>`;

export const ESCALA = { maxima: 10, aprobatoria: 6 };
export const dia = (ms) => ms ? new Date(ms).toLocaleDateString('es-VE', { timeZone: 'America/Caracas' }) : 'Sin fecha';

export const LAPSOS = { 1: 'Primer lapso', 2: 'Segundo lapso', 3: 'Tercer lapso' };
export const TIPOS = ['Examen', 'Taller', 'Exposición', 'Trabajo', 'Práctica', 'Recuperativo', 'Otro'];
export const hoy = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Caracas' });
export const fechaDe = (n) => n.fecha ? n.fecha.split('-').reverse().join('/') : dia(n.publicada);

// Porcentaje por materia y lapso; el recuperativo no entra en el promedio
export const resumen = (notas) => [...Map.groupBy(notas.filter((n) => LAPSOS[n.periodo]), (n) => `${n.periodo}|${n.materia}`).values()]
  .map((lista) => {
    const regulares = lista.filter((n) => n.tipo !== 'Recuperativo');
    const rec = lista.find((n) => n.tipo === 'Recuperativo');
    const titulo = `${lista[0].materia}, ${LAPSOS[lista[0].periodo].toLowerCase()}`;
    if (!regulares.length) return `${titulo}: sin evaluaciones regulares.`;
    const pct = regulares.reduce((s, n) => s + n.nota, 0) / regulares.length / ESCALA.maxima * 100;
    const minimo = ESCALA.aprobatoria / ESCALA.maxima * 100;
    let estado = pct >= minimo ? 'aprobado, sin recuperativo' : 'va a recuperativo';
    if (pct < minimo && rec) estado = `recuperativo ${rec.nota >= ESCALA.aprobatoria ? 'aprobado' : 'reprobado'} con ${rec.nota}`;
    return `${titulo}: ${pct.toFixed(1)}%, ${estado}.`;
  });

export const enlacesLapso = (extra = '') => `<p>Constancia de calificaciones: ${Object.entries(LAPSOS)
  .map(([k, v]) => `<a href="/notas.pdf?lapso=${k}${extra}">${v}</a>`).join(' | ')}</p>`;

export const tablaNotas = (notas, docente) => {
  if (!notas.length) return '<p>Todavía no hay evaluaciones publicadas.</p>';
  return `<div class="tabla"><table><tr><th>Lapso</th><th>Fecha</th><th>Materia</th><th>Evaluación</th><th>Tipo</th><th>Nota</th><th>Fotos</th>${docente ? '<th></th>' : ''}</tr>
${notas.map((n) => `<tr><td>${LAPSOS[n.periodo] || 'Sin lapso'}</td><td>${fechaDe(n)}</td><td>${esc(n.materia)}</td><td>${esc(n.evaluacion)}</td><td>${esc(n.tipo)}</td>
<td class="nota ${n.nota < ESCALA.aprobatoria || n.nota > ESCALA.maxima ? 'baja' : ''}">${n.nota}</td>
<td>${n.fotos.map((f, i) => `<a href="/fotos/${f}" target="_blank">Ver ${i + 1}</a> <a href="/fotos/${f}?descargar=1">Descargar</a>`).join('<br>') || '-'}</td>
${docente ? `<td><a href="/notas/${n.id}/editar">Editar</a> <form method="post" action="/notas/${n.id}/borrar" style="display:inline"><button class="enlace">Borrar</button></form></td>` : ''}</tr>`).join('')}
</table></div>${resumen(notas).map((r) => `<p><strong>${esc(r)}</strong></p>`).join('')}`;
};

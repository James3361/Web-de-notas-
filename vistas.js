export const esc = (v) => String(v).replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const pagina = (titulo, cuerpo, usuario) => `<!doctype html>
<html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(titulo)}</title><link rel="stylesheet" href="/estilo.css"></head><body>
<header><strong>Libreta de notas</strong>${usuario ? `<nav>
<a href="/">Inicio</a><a href="/clave">Cambiar clave</a>
<form method="post" action="/salir"><button class="enlace">Salir</button></form></nav>` : ''}</header>
<main><h1>${esc(titulo)}</h1>${cuerpo}</main></body></html>`;

export const ESCALA = {
  maxima: Math.min(Number(process.env.NOTA_MAXIMA) || 20, 20),
  aprobatoria: Number(process.env.NOTA_APROBATORIA) || 10,
};

export const tablaNotas = (notas, docente) => {
  if (!notas.length) return '<p>Todavía no hay notas cargadas.</p>';
  return `<div class="tabla"><table><tr>${docente ? '<th>Estudiante</th>' : ''}
<th>Período</th><th>Materia</th><th>Evaluación</th><th>Nota</th>${docente ? '<th></th>' : ''}</tr>
${notas.map((n) => `<tr>${docente ? `<td>${esc(n.nombre)}</td>` : ''}
<td>${esc(n.periodo)}</td><td>${esc(n.materia)}</td><td>${esc(n.evaluacion)}</td>
<td class="nota ${n.nota < ESCALA.aprobatoria ? 'baja' : ''}">${n.nota}</td>
${docente ? `<td><a href="/notas/${n.id}/editar">Editar</a> <form method="post" action="/notas/${n.id}/borrar" style="display:inline"><button class="enlace">Borrar</button></form></td>` : ''}</tr>`).join('')}
</table></div>`;
};

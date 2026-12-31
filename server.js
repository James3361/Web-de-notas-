import express from 'express';
import { reportePDF } from './reporte.js';
import { randomBytes, createHash } from 'node:crypto';
import { db, todos, uno, ejecutar, cifrar, verificar } from './db.js';
import { pagina, tablaNotas, esc, ESCALA, LAPSOS, TIPOS, hoy, enlacesLapso } from './vistas.js';

const app = express();
app.set('trust proxy', 1);
app.use(express.static('public'));

const hash = (t) => createHash('sha256').update(t).digest('hex');
const leerToken = (req) => /(?:^|; )sid=([a-f0-9]+)/.exec(req.headers.cookie || '')?.[1];

app.use(async (req, res, next) => {
  const origen = req.headers.origin;
  if (req.method === 'POST' && origen && URL.parse(origen)?.host !== req.headers.host)
    return res.status(403).send('Origen no permitido');
  const token = leerToken(req);
  req.usuario = token && await uno(`SELECT u.* FROM sesiones s JOIN usuarios u ON u.id=s.usuario_id
    WHERE s.token=? AND s.expira>?`, hash(token), Date.now());
  res.set('Cache-Control', 'no-store');
  next();
});

const cuerpo = express.urlencoded({ extended: false, limit: '200kb' });
const cuerpoDocente = express.urlencoded({ extended: false, limit: '7mb' });
app.use((req, res, next) => (req.usuario?.rol === 'docente' ? cuerpoDocente : cuerpo)(req, res, next));

const sesion = (req, res, next) => (req.usuario ? next() : res.redirect('/entrar'));
const docente = (req, res, next) =>
  req.usuario?.rol === 'docente' ? next() : res.status(403).send('Acceso denegado');

const acceso = (vista, avisoEntrar = '', avisoRegistro = '') => pagina('Acceso de estudiantes y docente', `
<div class="acceso">
<input type="radio" name="vista" id="v-entrar" ${vista === 'entrar' ? 'checked' : ''}>
<input type="radio" name="vista" id="v-registro" ${vista === 'registro' ? 'checked' : ''}>
<div class="pestanas"><label for="v-entrar">Iniciar sesión</label><label for="v-registro">Registro</label></div>
<div class="ventana"><div class="riel">
<section>${avisoEntrar}<form method="post" action="/entrar" class="ficha">
<label>Cédula o usuario <input name="usuario" required autocomplete="username"></label>
<label>Clave <input name="clave" type="password" required autocomplete="current-password"></label>
<button>Entrar</button></form></section>
<section>${avisoRegistro}<form method="post" action="/registro" class="ficha">
<label>Cédula (solo números) <input name="usuario" required inputmode="numeric" pattern="[0-9]{6,10}"></label>
<label>Nombre y apellido <input name="nombre" required maxlength="80"></label>
<label>Crea tu clave (mínimo 8 caracteres) <input name="clave" type="password" minlength="8" required autocomplete="new-password"></label>
<button>Registrarme</button></form></section>
</div></div></div>`);
const formEntrar = (error = '') => acceso('entrar', error && `<p class="error">${error}</p>`);
const formRegistro = (mensaje = '') => acceso('registro', '', mensaje);

const intentos = new Map();
app.get('/entrar', async (req, res) => res.send(formEntrar()));
app.post('/entrar', async (req, res) => {
  const { usuario = '', clave = '' } = req.body;
  const llave = `${req.ip}|${usuario.toLowerCase()}`;
  const previo = intentos.get(llave);
  const fallos = previo && previo.hasta > Date.now() ? previo : { n: 0, hasta: Date.now() + 15 * 60e3 };
  if (fallos.n >= 5) return res.status(429).send(formEntrar('Demasiados intentos. Espera 15 minutos.'));

  const u = await uno('SELECT * FROM usuarios WHERE usuario=?', usuario.trim().toLowerCase());
  if (!u || !verificar(clave, u.clave)) {
    fallos.n++;
    intentos.set(llave, fallos);
    return res.status(401).send(formEntrar('Usuario o clave incorrectos.'));
  }
  intentos.delete(llave);
  const token = randomBytes(32).toString('hex');
  await ejecutar('DELETE FROM sesiones WHERE expira<?', Date.now());
  await ejecutar('INSERT INTO sesiones VALUES (?,?,?)', hash(token), u.id, Date.now() + 8 * 3600e3);
  res.cookie('sid', token, { httpOnly: true, sameSite: 'strict', secure: process.env.HTTPS === '1', maxAge: 8 * 3600e3 });
  res.redirect('/');
});

const registros = new Map();
app.get('/registro', (req, res) => res.send(formRegistro()));
app.post('/registro', async (req, res) => {
  const { usuario = '', nombre = '', clave = '' } = req.body;
  const previo = registros.get(req.ip);
  const r = previo && previo.hasta > Date.now() ? previo : { n: 0, hasta: Date.now() + 3600e3 };
  registros.set(req.ip, r);
  const fallo = (m) => res.status(400).send(formRegistro(`<p class="error">${m}</p>`));
  if (++r.n > 60) return fallo('Demasiados registros desde esta red. Intenta más tarde.');
  if (!/^[0-9]{6,10}$/.test(usuario) || !nombre.trim() || nombre.length > 80 || clave.length < 8)
    return fallo('Revisa la cédula, el nombre y el largo de la clave.');
  // Solo crea la cuenta o completa una cargada por el docente que no tenga clave
  const hecho = await ejecutar(`INSERT INTO usuarios (usuario,nombre,clave,rol) VALUES (?,?,?,'estudiante')
    ON CONFLICT (usuario) DO UPDATE SET clave=excluded.clave, aprobado=0 WHERE usuarios.clave=''`,
    usuario, nombre.trim(), cifrar(clave));
  if (!hecho.rowsAffected) return fallo('Esa cédula ya está registrada. Habla con tu docente.');
  res.send(formRegistro('<p class="aviso">Cuenta creada. <a href="/entrar">Inicia sesión</a>.</p>'));
});

app.post('/salir', sesion, async (req, res) => {
  await ejecutar('DELETE FROM sesiones WHERE token=?', hash(leerToken(req)));
  res.clearCookie('sid').redirect('/entrar');
});

const fecha = Date.now;
const MAX_FOTO = 1.5 * 1024 * 1024;
const leerFotos = (campo) => [campo || []].flat().slice(0, 3).map((d) => {
  const b = Buffer.from(String(d).replace(/^data:image\/jpeg;base64,/, ''), 'base64');
  if (b.length > MAX_FOTO || b[0] !== 0xff || b[1] !== 0xd8) throw new Error('Foto no válida o demasiado grande.');
  return b;
});
const guardarFotos = async (notaId, fotos) => {
  for (const f of fotos) await ejecutar('INSERT INTO fotos (nota_id,datos) VALUES (?,?)', notaId, f);
};
const notasDe = async (id) => {
  const notas = await todos(`SELECT n.*, u.nombre, u.usuario FROM notas n JOIN usuarios u ON u.id=n.estudiante_id
    WHERE u.id=? ORDER BY n.publicada DESC, n.materia`, id);
  const fotos = await todos('SELECT f.id, f.nota_id FROM fotos f JOIN notas n ON n.id=f.nota_id WHERE n.estudiante_id=?', id);
  return notas.map((n) => ({ ...n, fotos: fotos.filter((f) => f.nota_id === n.id).map((f) => f.id) }));
};
const opciones = (lista, actual) => lista.map(([v, t]) => `<option value="${v}" ${String(v) === String(actual) ? 'selected' : ''}>${t}</option>`).join('');
const campos = (n = {}) => `
<label>Materia <input name="materia" required value="${esc(n.materia ?? '')}"></label>
<label>Lapso <select name="lapso" required>${opciones(Object.entries(LAPSOS), n.periodo)}</select></label>
<label>Fecha <input name="fecha" type="date" required value="${n.fecha || hoy()}"></label>
<label>Evaluación <input name="evaluacion" required value="${esc(n.evaluacion ?? '')}"></label>
<label>Tipo de evaluación <select name="tipo">${opciones(TIPOS.map((t) => [t, t]), n.tipo)}</select></label>
<label>Nota (0 a ${ESCALA.maxima}) <input name="nota" type="number" min="0" max="${ESCALA.maxima}" step="0.01" required value="${n.nota ?? ''}"></label>
<label>Agregar imagen (hasta 3) <input type="file" accept="image/*" multiple data-fotos></label>`;
const validar = ({ materia = '', evaluacion = '', nota = '', lapso = '', tipo = 'Otro', fecha = hoy(), foto }) => {
  const d = { materia: materia.trim(), evaluacion: evaluacion.trim(), nota: Number(String(nota).replace(',', '.')),
    lapso: String(lapso), tipo, fecha };
  if (!d.materia || !d.evaluacion || !String(nota).trim() || !(d.nota >= 0 && d.nota <= ESCALA.maxima))
    throw new Error(`Completa los datos con una nota entre 0 y ${ESCALA.maxima}.`);
  if (!Object.hasOwn(LAPSOS, d.lapso) || !TIPOS.includes(tipo) || !/^\d{4}-\d{2}-\d{2}$/.test(fecha))
    throw new Error('Revisa el lapso (1, 2 o 3), el tipo y la fecha.');
  return { ...d, fotos: leerFotos(foto) };
};

const panel = async (aviso = '', texto = '') => {
  const alumnos = await todos(`SELECT u.id, u.usuario, u.nombre, u.clave<>'' AS registrado, COUNT(n.id) AS total
    FROM usuarios u LEFT JOIN notas n ON n.estudiante_id=u.id WHERE u.rol='estudiante' GROUP BY u.id ORDER BY u.nombre`);
  return `${aviso}<input type="search" data-buscar placeholder="Buscar por nombre o cédula" aria-label="Buscar estudiante">
<div class="menu">${alumnos.map((a) => `<a href="/estudiantes/${a.id}"><strong>${esc(a.nombre)}</strong>
<span>C.I. ${esc(a.usuario)}</span><span>${a.total} evaluaciones, ${a.registrado ? 'registrado' : 'sin registrar'}</span></a>`).join('')}</div>
<details><summary>Agregar estudiante</summary><form method="post" action="/estudiantes" class="ficha">
<label>Cédula <input name="usuario" required pattern="[0-9]{6,10}"></label>
<label>Nombre y apellido <input name="nombre" required maxlength="80"></label><button>Agregar</button></form></details>
<details ${texto ? 'open' : ''}><summary>Carga por lista</summary><form method="post" action="/notas" class="ficha">
<label>Cédula, nombre, materia, evaluación, nota, lapso (1, 2 o 3)
<textarea name="csv" rows="6" required>${esc(texto)}</textarea></label><button>Guardar notas</button></form></details>
${enlacesLapso()}`;
};
const buscarAlumno = (id) => uno("SELECT * FROM usuarios WHERE id=? AND rol='estudiante'", Number(id));
const ficha = async (a, aviso = '') => `${aviso}<p>C.I. ${esc(a.usuario)}. ${a.clave ? 'Registrado.' : 'Sin registrar.'}</p>
${enlacesLapso(`&estudiante=${a.id}`)}
${tablaNotas(await notasDe(a.id), true)}
<h2>Cargar nota</h2><form method="post" action="/estudiantes/${a.id}/notas" class="ficha">${campos({ materia: (await uno('SELECT materia FROM notas ORDER BY id DESC LIMIT 1'))?.materia })}<button>Publicar</button></form>
<form method="post" action="/estudiantes/${a.id}/restablecer"><button class="enlace">Restablecer registro</button></form>
<p><a href="/">Volver a estudiantes</a></p>`;

app.get('/', sesion, async (req, res) => {
  const u = req.usuario;
  if (u.rol === 'docente') return res.send(pagina('Estudiantes', await panel(), u));
  res.send(pagina(`Notas de ${u.nombre}`, `${tablaNotas(await notasDe(u.id), false)}${enlacesLapso()}`, u));
});

app.post('/estudiantes', sesion, docente, async (req, res) => {
  const { usuario = '', nombre = '' } = req.body;
  if (/^[0-9]{6,10}$/.test(usuario) && nombre.trim())
    await ejecutar("INSERT OR IGNORE INTO usuarios (usuario,nombre,clave,rol) VALUES (?,?,'','estudiante')", usuario, nombre.trim());
  res.redirect('/');
});

app.get('/estudiantes/:id', sesion, docente, async (req, res) => {
  const a = await buscarAlumno(req.params.id);
  if (!a) return res.sendStatus(404);
  res.send(pagina(a.nombre, await ficha(a), req.usuario));
});

app.post('/estudiantes/:id/notas', sesion, docente, async (req, res) => {
  const a = await buscarAlumno(req.params.id);
  if (!a) return res.sendStatus(404);
  try {
    const d = validar(req.body);
    const r = await ejecutar('INSERT INTO notas (estudiante_id,materia,evaluacion,nota,periodo,tipo,fecha,publicada) VALUES (?,?,?,?,?,?,?,?)',
      a.id, d.materia, d.evaluacion, d.nota, d.lapso, d.tipo, d.fecha, fecha());
    await guardarFotos(r.lastInsertRowid, d.fotos);
  } catch (e) {
    const m = /UNIQUE/.test(e.message) ? 'Esa evaluación ya existe; usa Editar.' : e.message;
    return res.status(400).send(pagina(a.nombre, await ficha(a, `<p class="error">${esc(m)}</p>`), req.usuario));
  }
  res.redirect(`/estudiantes/${a.id}`);
});

app.post('/estudiantes/:id/restablecer', sesion, docente, async (req, res) => {
  const a = await buscarAlumno(req.params.id);
  if (!a) return res.sendStatus(404);
  await ejecutar("UPDATE usuarios SET clave='' WHERE id=?", a.id);
  await ejecutar('DELETE FROM sesiones WHERE usuario_id=?', a.id);
  res.redirect(`/estudiantes/${a.id}`);
});

app.post('/notas', sesion, docente, async (req, res) => {
  const texto = req.body.csv || '';
  let total = 0;
  const tx = await db.transaction('write');
  const q = (sql, ...args) => tx.execute({ sql, args });
  try {
    for (const [i, linea] of texto.split('\n').entries()) {
      if (!linea.trim()) continue;
      const c = linea.split(linea.includes(';') ? ';' : ',').map((x) => x.trim());
      const [cedula, nombre, materia, evaluacion, nota, lapso] = c;
      if (c.length !== 6 || !cedula || !nombre) throw new Error(`Línea ${i + 1}: se esperan 6 datos.`);
      const d = validar({ materia, evaluacion, nota, lapso });
      const usuario = cedula.toLowerCase();
      await q("INSERT OR IGNORE INTO usuarios (usuario,nombre,clave,rol) VALUES (?,?,'','estudiante')", usuario, nombre);
      const u = (await q('SELECT id,rol FROM usuarios WHERE usuario=?', usuario)).rows[0];
      if (u.rol === 'docente') throw new Error(`Línea ${i + 1}: ese usuario es del docente.`);
      await q(`INSERT INTO notas (estudiante_id,materia,evaluacion,nota,periodo,tipo,fecha,publicada) VALUES (?,?,?,?,?,?,?,?)
        ON CONFLICT (estudiante_id,periodo,materia,evaluacion) DO UPDATE SET nota=excluded.nota`,
        u.id, d.materia, d.evaluacion, d.nota, d.lapso, d.tipo, d.fecha, fecha());
      total++;
    }
    await tx.commit();
  } catch (e) {
    await tx.rollback();
    return res.status(400).send(pagina('Estudiantes', await panel(`<p class="error">No se guardó nada. ${esc(e.message)}</p>`, texto), req.usuario));
  }
  res.send(pagina('Estudiantes', await panel(`<p class="aviso">Notas guardadas: ${total}.</p>`), req.usuario));
});

const buscarNota = (id) => uno('SELECT n.*, u.nombre FROM notas n JOIN usuarios u ON u.id=n.estudiante_id WHERE n.id=?', Number(id));
const formNota = async (n, error = '') => {
  const fotos = await todos('SELECT id FROM fotos WHERE nota_id=?', n.id);
  return `${error}<p>${esc(n.nombre)}</p><form method="post" action="/notas/${n.id}/editar" class="ficha">${campos(n)}<button>Guardar cambios</button></form>
${fotos.map((f) => `<figure><img src="/fotos/${f.id}" alt="Evidencia"><form method="post" action="/fotos/${f.id}/borrar"><button class="enlace">Quitar foto</button></form></figure>`).join('')}
<p><a href="/estudiantes/${n.estudiante_id}">Volver</a></p>`;
};
app.get('/notas/:id/editar', sesion, docente, async (req, res) => {
  const n = await buscarNota(req.params.id);
  if (!n) return res.sendStatus(404);
  res.send(pagina('Editar evaluación', await formNota(n), req.usuario));
});
app.post('/notas/:id/editar', sesion, docente, async (req, res) => {
  const n = await buscarNota(req.params.id);
  if (!n) return res.sendStatus(404);
  try {
    const d = validar(req.body);
    await ejecutar('UPDATE notas SET materia=?, evaluacion=?, nota=?, periodo=?, tipo=?, fecha=? WHERE id=?',
      d.materia, d.evaluacion, d.nota, d.lapso, d.tipo, d.fecha, n.id);
    await guardarFotos(n.id, d.fotos);
  } catch (e) {
    const m = /UNIQUE/.test(e.message) ? 'Ya existe otra evaluación con ese nombre.' : e.message;
    return res.status(400).send(pagina('Editar evaluación', await formNota(n, `<p class="error">${esc(m)}</p>`), req.usuario));
  }
  res.redirect(`/estudiantes/${n.estudiante_id}`);
});
app.post('/notas/:id/borrar', sesion, docente, async (req, res) => {
  const n = await buscarNota(req.params.id);
  if (!n) return res.sendStatus(404);
  await ejecutar('DELETE FROM fotos WHERE nota_id=?', n.id);
  await ejecutar('DELETE FROM notas WHERE id=?', n.id);
  res.redirect(`/estudiantes/${n.estudiante_id}`);
});

const buscarFoto = (id) => uno('SELECT f.*, n.estudiante_id FROM fotos f JOIN notas n ON n.id=f.nota_id WHERE f.id=?', Number(id));
app.get('/fotos/:id', sesion, async (req, res) => {
  const f = await buscarFoto(req.params.id);
  if (!f || (req.usuario.rol !== 'docente' && f.estudiante_id !== req.usuario.id)) return res.sendStatus(404);
  if (req.query.descargar) res.attachment(`evaluacion-${f.id}.jpg`);
  res.type('jpg').send(Buffer.from(f.datos));
});
app.post('/fotos/:id/borrar', sesion, docente, async (req, res) => {
  const f = await buscarFoto(req.params.id);
  if (!f) return res.sendStatus(404);
  await ejecutar('DELETE FROM fotos WHERE id=?', f.id);
  res.redirect(`/notas/${f.nota_id}/editar`);
});

app.get('/notas.pdf', sesion, async (req, res) => {
  const u = req.usuario;
  const id = u.rol === 'docente' ? Number(req.query.estudiante) || null : u.id;
  const lapso = String(req.query.lapso);
  if (!Object.hasOwn(LAPSOS, lapso)) return res.sendStatus(400);
  let notas;
  if (id) {
    notas = (await notasDe(id)).filter((n) => n.periodo === lapso);
    for (const n of notas)
      n.imagenes = (await todos('SELECT datos FROM fotos WHERE nota_id=?', n.id)).map((f) => Buffer.from(f.datos));
  } else {
    notas = await todos(`SELECT n.*, u.nombre, u.usuario FROM notas n JOIN usuarios u ON u.id=n.estudiante_id
      WHERE n.periodo=? ORDER BY u.nombre, u.id, n.fecha`, lapso);
  }
  reportePDF(res, notas, LAPSOS[lapso]);
});

const formClave = (mensaje = '') => `${mensaje}<form method="post" class="ficha">
<label>Clave actual <input name="actual" type="password" required></label>
<label>Clave nueva (mínimo 8 caracteres) <input name="nueva" type="password" minlength="8" required></label>
<button>Cambiar clave</button></form>`;

app.get('/clave', sesion, async (req, res) => res.send(pagina('Cambiar clave', formClave(), req.usuario)));
app.post('/clave', sesion, async (req, res) => {
  const { actual = '', nueva = '' } = req.body;
  const ok = nueva.length >= 8 && verificar(actual, req.usuario.clave);
  if (ok) {
    await ejecutar('UPDATE usuarios SET clave=? WHERE id=?', cifrar(nueva), req.usuario.id);
    await ejecutar('DELETE FROM sesiones WHERE usuario_id=? AND token<>?', req.usuario.id, hash(leerToken(req)));
  }
  res.send(pagina('Cambiar clave', formClave(ok ? '<p class="aviso">Clave cambiada.</p>'
    : '<p class="error">Revisa la clave actual y el largo de la nueva.</p>'), req.usuario));
});

const puerto = process.env.PORT || 3000;
app.listen(puerto, () => console.log(`http://localhost:${puerto}`));

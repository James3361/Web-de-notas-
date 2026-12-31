import express from 'express';
import { reportePDF } from './reporte.js';
import { randomBytes, createHash } from 'node:crypto';
import { db, todos, uno, ejecutar, cifrar, verificar } from './db.js';
import { pagina, tablaNotas, esc, ESCALA } from './vistas.js';

const app = express();
app.set('trust proxy', 1);
app.use(express.static('public'));
app.use(express.urlencoded({ extended: false, limit: '200kb' }));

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

const panel = async (aviso = '', texto = '') => {
  const notas = await todos(`SELECT n.*, u.nombre FROM notas n JOIN usuarios u ON u.id=n.estudiante_id
    ORDER BY u.nombre, n.materia, n.evaluacion`);
  const alumnos = await todos("SELECT id,usuario,nombre,aprobado, clave<>'' AS registrado FROM usuarios WHERE rol='estudiante' ORDER BY nombre");
  return `${aviso}<form method="post" action="/notas" class="ficha">
<label>Una nota por línea: cédula, nombre, materia, evaluación, nota, período, código, U.C (los tres últimos van juntos y son opcionales)
<textarea name="csv" rows="7" required placeholder="28123456, María Pérez, Matemática, Parcial 1, 17, 2026-2, IM1421, 5">${esc(texto)}</textarea></label>
<button>Guardar notas</button></form>
<h2>Notas</h2>${tablaNotas(notas, true)}
<h2>Estudiantes</h2><div class="tabla"><table>${alumnos.map((a) => {
  const boton = (accion, texto) => `<form method="post" action="/estudiantes/${a.id}/${accion}"><button class="enlace">${texto}</button></form>`;
  return `<tr><td>${esc(a.nombre)}</td><td>${esc(a.usuario)}</td>
<td>${a.registrado ? 'Activo' : 'Sin registrar'}</td>
<td>${a.registrado ? boton('restablecer', 'Restablecer registro') : ''}</td></tr>`;
}).join('')}</table></div><p><a href="/notas.pdf">Descargar todas las notas en PDF</a></p>`;
};

app.get('/', sesion, async (req, res) => {
  const u = req.usuario;
  if (u.rol === 'docente') return res.send(pagina('Panel del docente', await panel(), u));
  const notas = await todos('SELECT * FROM notas WHERE estudiante_id=? ORDER BY materia, evaluacion', u.id);
  res.send(pagina(`Notas de ${u.nombre}`, `${tablaNotas(notas, false)}<p><a href="/notas.pdf">Descargar en PDF</a></p>`, u));
});

app.post('/notas', sesion, docente, async (req, res) => {
  const texto = req.body.csv || '';
  let total = 0;
  const tx = await db.transaction('write');
  const consulta = async (sql, ...args) => (await tx.execute({ sql, args }));
  try {
    for (const [i, linea] of texto.split('\n').entries()) {
      if (!linea.trim()) continue;
      const campos = linea.split(linea.includes(';') ? ';' : ',').map((c) => c.trim());
      const [usuarioCrudo, nombre, materia, evaluacion, valor, periodo = '', codigo = '', ucTexto = '0'] = campos;
      const uc = Number(ucTexto);
      const nota = Number(valor?.replace(',', '.'));
      if (![5, 8].includes(campos.length) || campos.some((c) => !c) || !(nota >= 0 && nota <= ESCALA.maxima) || !(Number.isInteger(uc) && uc >= 0))
        throw new Error(`Línea ${i + 1}: se esperan 5 u 8 datos y una nota entre 0 y ${ESCALA.maxima}.`);
      const usuario = usuarioCrudo.toLowerCase();
      let u = (await consulta('SELECT id,rol FROM usuarios WHERE usuario=?', usuario)).rows[0];
      if (u?.rol === 'docente') throw new Error(`Línea ${i + 1}: ese usuario es del docente.`);
      if (!u) {
        const r = await consulta("INSERT INTO usuarios (usuario,nombre,clave,rol) VALUES (?,?,'','estudiante')",
          usuario, nombre);
        u = { id: r.lastInsertRowid };
      }
      await consulta(`INSERT INTO notas (estudiante_id,materia,evaluacion,nota,periodo,codigo,uc) VALUES (?,?,?,?,?,?,?)
        ON CONFLICT (estudiante_id,periodo,materia,evaluacion) DO UPDATE SET nota=excluded.nota, codigo=excluded.codigo, uc=excluded.uc`, u.id, materia, evaluacion, nota, periodo, codigo, uc);
      total++;
    }
    await tx.commit();
  } catch (e) {
    await tx.rollback();
    return res.status(400).send(pagina('Panel del docente',
      await panel(`<p class="error">No se guardó nada. ${esc(e.message)}</p>`, texto), req.usuario));
  }
  const aviso = `<p class="aviso">Notas guardadas: ${total}.</p>`;
  res.send(pagina('Panel del docente', await panel(aviso), req.usuario));
});

app.post('/notas/:id/borrar', sesion, docente, async (req, res) => {
  await ejecutar('DELETE FROM notas WHERE id=?', Number(req.params.id));
  res.redirect('/');
});

app.post('/estudiantes/:id/restablecer', sesion, docente, async (req, res) => {
  const id = Number(req.params.id);
  await ejecutar("UPDATE usuarios SET clave='', aprobado=0 WHERE id=? AND rol='estudiante'", id);
  await ejecutar("DELETE FROM sesiones WHERE usuario_id=? AND usuario_id IN (SELECT id FROM usuarios WHERE rol='estudiante')", id);
  res.redirect('/');
});

const buscarNota = (id) => uno('SELECT n.*, u.nombre FROM notas n JOIN usuarios u ON u.id=n.estudiante_id WHERE n.id=?', Number(id));
const formNota = (n, error = '') => `${error}<p>${esc(n.nombre)}</p><form method="post" class="ficha">
<label>Materia <input name="materia" required value="${esc(n.materia)}"></label>
<label>Evaluación <input name="evaluacion" required value="${esc(n.evaluacion)}"></label>
<label>Período <input name="periodo" value="${esc(n.periodo)}"></label>
<label>Código <input name="codigo" value="${esc(n.codigo)}"></label>
<label>U.C <input name="uc" type="number" min="0" step="1" value="${n.uc}"></label>
<label>Nota (0 a ${ESCALA.maxima}) <input name="nota" type="number" min="0" max="${ESCALA.maxima}" step="0.01" required value="${n.nota}"></label>
<button>Guardar cambios</button></form>`;

app.get('/notas/:id/editar', sesion, docente, async (req, res) => {
  const n = await buscarNota(req.params.id);
  if (!n) return res.sendStatus(404);
  res.send(pagina('Editar nota', formNota(n), req.usuario));
});

app.post('/notas/:id/editar', sesion, docente, async (req, res) => {
  const n = await buscarNota(req.params.id);
  if (!n) return res.sendStatus(404);
  const { materia = '', evaluacion = '', nota = '', periodo = '', codigo = '', uc = '0' } = req.body;
  const valor = Number(nota.replace(',', '.'));
  const fallo = (m) => res.status(400).send(pagina('Editar nota', formNota(n, `<p class="error">${m}</p>`), req.usuario));
  if (!materia.trim() || !evaluacion.trim() || !nota.trim() || !(valor >= 0 && valor <= ESCALA.maxima) || !(Number.isInteger(Number(uc)) && Number(uc) >= 0))
    return fallo(`Completa los datos con una nota entre 0 y ${ESCALA.maxima}.`);
  try {
    await ejecutar('UPDATE notas SET materia=?, evaluacion=?, nota=?, periodo=?, codigo=?, uc=? WHERE id=?', materia.trim(), evaluacion.trim(), valor, periodo.trim(), codigo.trim(), Number(uc), n.id);
  } catch {
    return fallo('No se pudo guardar. Revisa que ese estudiante no tenga otra nota con la misma materia y evaluación.');
  }
  res.redirect('/');
});

app.get('/notas.pdf', sesion, async (req, res) => {
  const u = req.usuario;
  const esDocente = u.rol === 'docente';
  const notas = await todos(`SELECT n.*, u.nombre, u.usuario FROM notas n JOIN usuarios u ON u.id=n.estudiante_id
    ${esDocente ? '' : 'WHERE u.id=?'} ORDER BY u.nombre, u.id, n.periodo, n.materia, n.evaluacion`, ...(esDocente ? [] : [u.id]));
  reportePDF(res, notas, ESCALA);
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

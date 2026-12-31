import { createClient } from '@libsql/client';
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const { TURSO_DATABASE_URL, TURSO_AUTH_TOKEN, RENDER, ADMIN_PASSWORD } = process.env;
if (RENDER && !TURSO_DATABASE_URL) throw new Error('Falta TURSO_DATABASE_URL');
export const db = createClient({ url: TURSO_DATABASE_URL || 'file:notas.db', authToken: TURSO_AUTH_TOKEN });

export const todos = async (sql, ...args) => (await db.execute({ sql, args })).rows;
export const uno = async (sql, ...args) => (await todos(sql, ...args))[0];
export const ejecutar = (sql, ...args) => db.execute({ sql, args });

await db.executeMultiple(`
CREATE TABLE IF NOT EXISTS usuarios (
  id INTEGER PRIMARY KEY, usuario TEXT UNIQUE NOT NULL, nombre TEXT NOT NULL,
  clave TEXT NOT NULL, rol TEXT NOT NULL CHECK (rol IN ('docente','estudiante'))
);
CREATE TABLE IF NOT EXISTS notas (
  id INTEGER PRIMARY KEY,
  estudiante_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  materia TEXT NOT NULL, evaluacion TEXT NOT NULL,
  nota REAL NOT NULL CHECK (nota BETWEEN 0 AND 20),
  UNIQUE (estudiante_id, materia, evaluacion)
);
CREATE TABLE IF NOT EXISTS sesiones (
  token TEXT PRIMARY KEY,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  expira INTEGER NOT NULL
);`);

export const cifrar = (clave) => {
  const sal = randomBytes(16).toString('hex');
  return `${sal}:${scryptSync(clave, sal, 64).toString('hex')}`;
};
export const verificar = (clave, guardada) => {
  if (!guardada) return false;
  const [sal, hash] = guardada.split(':');
  return timingSafeEqual(scryptSync(clave, sal, 64), Buffer.from(hash, 'hex'));
};
export const claveTemporal = () => randomBytes(6).toString('base64url');

// Migración: las cuentas con clave temporal pasan a registrarse por su cuenta
if (!(await todos('PRAGMA table_info(usuarios)')).some((c) => c.name === 'aprobado')) {
  await db.batch([
    'ALTER TABLE usuarios ADD COLUMN aprobado INTEGER NOT NULL DEFAULT 0',
    "UPDATE usuarios SET clave='' WHERE rol='estudiante'",
    "DELETE FROM sesiones WHERE usuario_id IN (SELECT id FROM usuarios WHERE rol='estudiante')",
  ], 'write');
}

// Recuperación: con RESTABLECER_DOCENTE=1 la clave del docente pasa a ser ADMIN_PASSWORD
if (process.env.RESTABLECER_DOCENTE === '1' && ADMIN_PASSWORD) {
  await ejecutar("UPDATE usuarios SET clave=? WHERE rol='docente'", cifrar(ADMIN_PASSWORD));
  console.log('Clave del docente restablecida. Quita RESTABLECER_DOCENTE.');
}

// Migración: período, código y U.C.
if (!(await todos('PRAGMA table_info(notas)')).some((c) => c.name === 'periodo')) {
  await db.batch([
    `CREATE TABLE notas_nueva (
      id INTEGER PRIMARY KEY,
      estudiante_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
      materia TEXT NOT NULL, evaluacion TEXT NOT NULL,
      nota REAL NOT NULL CHECK (nota BETWEEN 0 AND 20),
      periodo TEXT NOT NULL DEFAULT '', codigo TEXT NOT NULL DEFAULT '', uc INTEGER NOT NULL DEFAULT 0,
      UNIQUE (estudiante_id, periodo, materia, evaluacion))`,
    'INSERT INTO notas_nueva (id,estudiante_id,materia,evaluacion,nota) SELECT id,estudiante_id,materia,evaluacion,nota FROM notas',
    'DROP TABLE notas',
    'ALTER TABLE notas_nueva RENAME TO notas',
  ], 'write');
}

// Migración: fecha de publicación y fotos de evidencia
if (!(await todos('PRAGMA table_info(notas)')).some((c) => c.name === 'publicada')) {
  await db.batch(['ALTER TABLE notas ADD COLUMN publicada INTEGER', "UPDATE OR IGNORE notas SET periodo=''"], 'write');
}
await ejecutar('CREATE TABLE IF NOT EXISTS fotos (id INTEGER PRIMARY KEY, nota_id INTEGER NOT NULL, datos BLOB NOT NULL)');

// Migración: tipo y fecha de la evaluación (la columna periodo guarda el lapso)
if (!(await todos('PRAGMA table_info(notas)')).some((c) => c.name === 'tipo')) {
  await db.batch(["ALTER TABLE notas ADD COLUMN tipo TEXT NOT NULL DEFAULT 'Otro'",
    "ALTER TABLE notas ADD COLUMN fecha TEXT NOT NULL DEFAULT ''"], 'write');
}

if (!(await uno("SELECT 1 FROM usuarios WHERE rol='docente'"))) {
  const clave = ADMIN_PASSWORD || claveTemporal();
  await ejecutar("INSERT INTO usuarios (usuario,nombre,clave,rol) VALUES ('docente','Docente',?,'docente')", cifrar(clave));
  console.log(`Cuenta creada. Usuario: docente  Clave: ${clave}`);
}

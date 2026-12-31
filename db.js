import { DatabaseSync } from 'node:sqlite';
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export const db = new DatabaseSync('notas.db');
db.exec(`
PRAGMA foreign_keys = ON;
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
  const [sal, hash] = guardada.split(':');
  return timingSafeEqual(scryptSync(clave, sal, 64), Buffer.from(hash, 'hex'));
};
export const claveTemporal = () => randomBytes(6).toString('base64url');

if (!db.prepare("SELECT 1 FROM usuarios WHERE rol='docente'").get()) {
  const clave = process.env.ADMIN_PASSWORD || claveTemporal();
  db.prepare("INSERT INTO usuarios (usuario,nombre,clave,rol) VALUES ('docente','Docente',?,'docente')")
    .run(cifrar(clave));
  console.log(`Cuenta creada. Usuario: docente  Clave: ${clave}`);
}

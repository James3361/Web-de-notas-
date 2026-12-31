# Libreta de notas

    npm install
    ADMIN_PASSWORD='una-clave-larga' npm start

Los estudiantes se registran en /registro con su cédula y el docente los aprueba.

Abre http://localhost:3000 y entra con el usuario `docente`. Requiere Node 22.13 o superior.
Si no defines ADMIN_PASSWORD, la clave se imprime en la consola la primera vez.

Cargar notas: una línea por nota (`usuario, nombre, materia, evaluación, nota`).
Para decimales con coma, separa los campos con punto y coma. Repetir la misma
materia y evaluación corrige la nota.

Al publicar en internet: usa HTTPS, arranca con `HTTPS=1` y respalda la base de datos.
En Render define TURSO_DATABASE_URL, TURSO_AUTH_TOKEN, ADMIN_PASSWORD y HTTPS=1.
Comando de build: `npm install`. Comando de inicio: `npm start`.
Detrás de un proxy inverso, conserva la cabecera Host y configura `trust proxy`.

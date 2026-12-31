# Libreta de notas

    npm install
    ADMIN_PASSWORD='una-clave-larga' npm start

Los estudiantes se registran en /registro con su cédula.

Abre http://localhost:3000 y entra con el usuario `docente`. Requiere Node 22.13 o superior.
Si no defines ADMIN_PASSWORD, la clave se imprime en la consola la primera vez.

Escala de 0 a 10, aprobatoria 6. Las fotos se comprimen en el navegador y se guardan en la base de datos.
En Render: TURSO_DATABASE_URL, TURSO_AUTH_TOKEN, ADMIN_PASSWORD y HTTPS=1.

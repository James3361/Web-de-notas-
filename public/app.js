document.querySelector('[data-buscar]')?.addEventListener('input', (e) => {
  const q = e.target.value.toLowerCase();
  document.querySelectorAll('.menu a').forEach((a) => { a.hidden = !a.textContent.toLowerCase().includes(q); });
});

// Reduce cada foto antes de enviarla
document.querySelectorAll('[data-fotos]').forEach((entrada) => entrada.addEventListener('change', async () => {
  const form = entrada.form;
  const boton = form.querySelector('button');
  boton.disabled = true;
  form.querySelectorAll('[name=foto]').forEach((n) => n.remove());
  try {
    for (const archivo of [...entrada.files].slice(0, 3)) {
      const img = await createImageBitmap(archivo);
      const k = Math.min(1, 1400 / Math.max(img.width, img.height));
      const lienzo = Object.assign(document.createElement('canvas'), { width: img.width * k, height: img.height * k });
      lienzo.getContext('2d').drawImage(img, 0, 0, lienzo.width, lienzo.height);
      form.append(Object.assign(document.createElement('input'),
        { type: 'hidden', name: 'foto', value: lienzo.toDataURL('image/jpeg', 0.75) }));
    }
  } catch {
    entrada.value = '';
    form.querySelectorAll('[name=foto]').forEach((n) => n.remove());
    alert('No se pudo leer la imagen. Usa fotos JPG o PNG.');
  }
  boton.disabled = false;
}));

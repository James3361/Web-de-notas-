import PDFDocument from 'pdfkit';

const X = 50, ANCHOS = [80, 312, 60, 60], TOTAL = 512, LIMITE = 690;

export function reportePDF(res, notas, { maxima, aprobatoria }) {
  const pdf = new PDFDocument({ size: 'LETTER', margin: X, bufferPages: true });
  res.attachment('constancia-notas.pdf');
  pdf.pipe(res);
  let y;

  const fila = (celdas, { negrita = false, fondo } = {}) => {
    pdf.font(negrita ? 'Helvetica-Bold' : 'Helvetica').fontSize(9);
    const alto = Math.max(...celdas.map((c, i) => pdf.heightOfString(String(c), { width: ANCHOS[i] - 10 }))) + 8;
    let x = X;
    celdas.forEach((c, i) => {
      if (fondo) pdf.rect(x, y, ANCHOS[i], alto).fill(fondo);
      pdf.rect(x, y, ANCHOS[i], alto).lineWidth(0.6).stroke('black');
      pdf.fillColor('black').text(String(c), x + 5, y + 5, { width: ANCHOS[i] - 10, align: i === 1 ? 'left' : 'center' });
      x += ANCHOS[i];
    });
    y += alto;
  };
  const banda = (texto) => {
    pdf.rect(X, y, TOTAL, 17).fillAndStroke('#f4f4dc', 'black');
    pdf.fillColor('black').font('Courier-Bold').fontSize(9).text(texto, X, y + 5, { width: TOTAL, align: 'center' });
    y += 17;
  };
  const encabezadoTabla = () => fila(['CÓDIGO', 'MATERIA Y EVALUACIÓN', 'U.C', 'NOTA'], { negrita: true });

  const grupos = Map.groupBy(notas, (n) => n.estudiante_id);
  if (!grupos.size) pdf.text('Todavía no hay notas cargadas.');
  let primero = true;
  for (const lista of grupos.values()) {
    if (!primero) pdf.addPage();
    primero = false;
    pdf.font('Helvetica').fontSize(9).text(new Date().toLocaleDateString('es-VE',
      { dateStyle: 'full', timeZone: 'America/Caracas' }).toUpperCase(), X, 45, { width: TOTAL, align: 'right' });
    pdf.font('Helvetica-Bold').fontSize(14).text('CONSTANCIA DE CALIFICACIONES', X, 90, { width: TOTAL, align: 'center' });
    pdf.font('Helvetica').fontSize(11).text(`C.I.: ${lista[0].usuario} - ${lista[0].nombre}`, X, 130, { width: TOTAL });
    y = 155;
    encabezadoTabla();
    let periodo, puntos = 0, pesos = 0, uc = 0;
    for (const n of lista) {
      if (y > LIMITE) { pdf.addPage(); y = X; encabezadoTabla(); periodo = undefined; }
      if (n.periodo !== periodo) { periodo = n.periodo; banda(periodo ? `Período ${periodo}` : 'Sin período'); }
      fila([n.codigo || '-', `${n.materia} (${n.evaluacion})`, n.uc || '-', n.nota]);
      const peso = n.uc || 1;
      puntos += n.nota * peso; pesos += peso; uc += n.uc;
    }
    pdf.font('Helvetica-Bold').fontSize(10).text(
      `U.C listadas: ${uc}    Promedio: ${(puntos / pesos).toFixed(2)}`, X, y + 10, { width: TOTAL });
    pdf.font('Helvetica').fontSize(9).text(`Escala de 0 a ${maxima}. Nota mínima aprobatoria: ${aprobatoria}.`);
  }

  const { count } = pdf.bufferedPageRange();
  for (let i = 0; i < count; i++) {
    pdf.switchToPage(i);
    pdf.page.margins.bottom = 0;
    pdf.font('Courier-Oblique').fontSize(8).text('Reporte informativo del docente. No sustituye la constancia oficial.',
      X, 740, { width: TOTAL, align: 'center' }).text(`Página ${i + 1} de ${count}`, { width: TOTAL, align: 'center' });
  }
  pdf.end();
}

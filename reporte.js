import PDFDocument from 'pdfkit';
import { fechaDe, resumen, ESCALA } from './vistas.js';

const X = 50, ANCHOS = [75, 267, 110, 60], TOTAL = 512, LIMITE = 690;

export function reportePDF(res, notas, lapso) {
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
  const encabezadoTabla = () => fila(['FECHA', 'MATERIA Y EVALUACIÓN', 'TIPO', 'NOTA'], { negrita: true });

  const grupos = Map.groupBy(notas, (n) => n.estudiante_id);
  if (!grupos.size) pdf.text(`No hay evaluaciones cargadas en el ${lapso.toLowerCase()}.`);
  let primero = true;
  for (const lista of grupos.values()) {
    if (!primero) pdf.addPage();
    primero = false;
    pdf.font('Helvetica').fontSize(9).text(new Date().toLocaleDateString('es-VE',
      { dateStyle: 'full', timeZone: 'America/Caracas' }).toUpperCase(), X, 45, { width: TOTAL, align: 'right' });
    pdf.font('Helvetica-Bold').fontSize(14).text(`CONSTANCIA DE CALIFICACIONES\n${lapso.toUpperCase()}`, X, 80, { width: TOTAL, align: 'center' });
    pdf.font('Helvetica').fontSize(11).text(`C.I.: ${lista[0].usuario} - ${lista[0].nombre}`, X, 130, { width: TOTAL });
    y = 155;
    encabezadoTabla();
    for (const n of lista) {
      if (y > LIMITE) { pdf.addPage(); y = X; encabezadoTabla(); }
      fila([fechaDe(n), `${n.materia} (${n.evaluacion})`, n.tipo, n.nota]);
    }
    y += 10;
    for (const r of resumen(lista)) {
      pdf.font('Helvetica-Bold').fontSize(10).text(r, X, y, { width: TOTAL });
      y = pdf.y + 4;
    }
    pdf.font('Helvetica').fontSize(9).text(`Escala de 0 a ${ESCALA.maxima}. Se aprueba con ${ESCALA.aprobatoria} (${ESCALA.aprobatoria / ESCALA.maxima * 100}%).`, X, y);
    for (const n of lista) for (const img of n.imagenes || []) {
      pdf.addPage();
      pdf.font('Helvetica-Bold').fontSize(11).text(`${n.materia} (${n.evaluacion})`, X, X, { width: TOTAL });
      pdf.image(img, X, 80, { fit: [TOTAL, 640], align: 'center' });
    }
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

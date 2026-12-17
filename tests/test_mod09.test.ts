import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { closeDatabase, getDatabase, initDatabase } from '../src/database/connection';

const tempDirs: string[] = [];
const originalDataDir = process.env.LOCALDOCTORS_DATA_DIR;
const originalNodeEnv = process.env.NODE_ENV;

async function registerDoctor(
  app: ReturnType<typeof createApp>,
  seed: {
    first_name: string;
    last_name: string;
    role_title: string;
    email: string;
    username: string;
  }
) {
  const res = await request(app).post('/api/auth/register').send({
    ...seed,
    password: 'Password123!',
  });
  expect(res.status).toBe(201);
  return {
    token: res.body.token as string,
    doctorId: Number(res.body.doctor.id),
  };
}

async function createPatient(
  app: ReturnType<typeof createApp>,
  token: string,
  fullName: string
): Promise<number> {
  const res = await request(app)
    .post('/api/patients')
    .set('Authorization', `Bearer ${token}`)
    .send({
      full_name: fullName,
      blood_type: 'O+',
      allergies: 'Ninguna',
    });
  expect(res.status).toBe(201);
  return Number(res.body.patient.id);
}

async function createAppointment(
  app: ReturnType<typeof createApp>,
  token: string,
  patientId: number
): Promise<number> {
  const res = await request(app)
    .post('/api/appointments')
    .set('Authorization', `Bearer ${token}`)
    .send({
      patient_id: patientId,
      reason: 'Control clínico',
      date_time: '2026-12-20T10:00:00.000Z',
    });
  expect(res.status).toBe(201);
  return Number(res.body.appointment.id);
}

async function buildValidPdfTemplateBuffer(
  headerText = 'CONSULTORIO CENTRAL',
  dimensions: [number, number] = [612, 792]
): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const page = doc.addPage(dimensions);
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  page.drawText(headerText, { x: 48, y: dimensions[1] - 52, size: 16, font });
  const bytes = await doc.save();
  return Buffer.from(bytes);
}

async function buildDocxTemplateBuffer(options: { withPlaceholders: boolean }): Promise<Buffer> {
  const zip = new JSZip();

  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '</Types>'
  );

  zip.file(
    'word/styles.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:style w:type="paragraph" w:styleId="Normal"><w:name w:val="Normal"/></w:style>' +
      '</w:styles>'
  );

  zip.file(
    'word/header1.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:p><w:r><w:t>MEMBRETE CLINICO INTACTO</w:t></w:r></w:p>' +
      '</w:hdr>'
  );

  const bodyContent = options.withPlaceholders
    ? '<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Paciente: </w:t></w:r>' +
      '<w:r><w:t>{{</w:t></w:r><w:r><w:t>PACIENTE</w:t></w:r><w:r><w:t>}}</w:t></w:r></w:p>' +
      '<w:p><w:r><w:t>Fecha: {{FECHA}} | Médico: {{DOCTOR}}</w:t></w:r></w:p>' +
      '<w:p><w:r><w:t>{{RECETA}}</w:t></w:r></w:p>'
    : '<w:p><w:r><w:t>ENCABEZADO FIJO DE PLANTILLA</w:t></w:r></w:p>';

  zip.file(
    'word/document.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      `<w:body>${bodyContent}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:body>` +
      '</w:document>'
  );

  return zip.generateAsync({ type: 'nodebuffer' });
}

describe('MOD-09: Plantillas de récipes (.pdf/.docx) y emisión/historial', () => {
  let dataDir = '';

  beforeEach(() => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'localdoctors-mod09-'));
    tempDirs.push(dataDir);
    process.env.LOCALDOCTORS_DATA_DIR = dataDir;
    process.env.NODE_ENV = 'test';
    initDatabase(path.join(dataDir, 'localdoctors.db'), null);
  });

  afterEach(() => {
    closeDatabase();
    if (originalDataDir === undefined) {
      delete process.env.LOCALDOCTORS_DATA_DIR;
    } else {
      process.env.LOCALDOCTORS_DATA_DIR = originalDataDir;
    }
    if (originalNodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = originalNodeEnv;
    }

    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir && fs.existsSync(dir)) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it('sube plantillas .pdf y .docx válidas y rechaza archivos vacíos, extensiones prohibidas o corruptos', async () => {
    const app = createApp();
    const doc = await registerDoctor(app, {
      first_name: 'Ana',
      last_name: 'Mendoza',
      role_title: 'Internista',
      email: 'ana.mendoza@localdoctors.test',
      username: 'dra_mendoza',
    });

    const pdfBuf = await buildValidPdfTemplateBuffer();
    const resPdf = await request(app)
      .post('/api/recipe-templates')
      .set('Authorization', `Bearer ${doc.token}`)
      .field('name', 'Membrete PDF Principal')
      .field('margins', JSON.stringify({ top: 140, right: 40, bottom: 80, left: 40, fontSize: 11 }))
      .attach('file', pdfBuf, { filename: 'membrete.pdf', contentType: 'application/pdf' });

    expect(resPdf.status).toBe(201);
    expect(resPdf.body.template.file_type).toBe('pdf');
    expect(resPdf.body.template.is_active).toBe(true);
    expect(resPdf.body.template.margins.top).toBe(140);

    const docxBuf = await buildDocxTemplateBuffer({ withPlaceholders: true });
    const resDocx = await request(app)
      .post('/api/recipe-templates')
      .set('Authorization', `Bearer ${doc.token}`)
      .field('name', 'Membrete Word')
      .attach('file', docxBuf, {
        filename: 'membrete.docx',
        contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      });

    expect(resDocx.status).toBe(201);
    expect(resDocx.body.template.file_type).toBe('docx');
    expect(resDocx.body.template.is_active).toBe(true);

    // Al subir nueva plantilla activa, la anterior queda desactivada.
    const listRes = await request(app)
      .get('/api/recipe-templates')
      .set('Authorization', `Bearer ${doc.token}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.templates).toHaveLength(2);
    const activeOnes = listRes.body.templates.filter((t: { is_active: boolean }) => t.is_active);
    expect(activeOnes).toHaveLength(1);
    expect(activeOnes[0].id).toBe(resDocx.body.template.id);

    // Archivo vacío -> 400
    const emptyRes = await request(app)
      .post('/api/recipe-templates')
      .set('Authorization', `Bearer ${doc.token}`)
      .attach('file', Buffer.alloc(0), { filename: 'vacio.pdf', contentType: 'application/pdf' });
    expect(emptyRes.status).toBe(400);

    // Extensión .txt / .exe -> 400
    const txtRes = await request(app)
      .post('/api/recipe-templates')
      .set('Authorization', `Bearer ${doc.token}`)
      .attach('file', Buffer.from('texto plano'), { filename: 'notas.txt', contentType: 'text/plain' });
    expect(txtRes.status).toBe(400);

    const exeRes = await request(app)
      .post('/api/recipe-templates')
      .set('Authorization', `Bearer ${doc.token}`)
      .attach('file', Buffer.from('MZfakeexe'), {
        filename: 'malware.exe',
        contentType: 'application/x-msdownload',
      });
    expect(exeRes.status).toBe(400);

    // PDF corrupto (%PDF pero inválido) -> 400
    const corruptPdfRes = await request(app)
      .post('/api/recipe-templates')
      .set('Authorization', `Bearer ${doc.token}`)
      .attach('file', Buffer.from('%PDF-1.4\ncorrupt-payload'), {
        filename: 'roto.pdf',
        contentType: 'application/pdf',
      });
    expect(corruptPdfRes.status).toBe(400);

    // DOCX corrupto (ZIP sin word/document.xml) -> 400
    const fakeZip = new JSZip();
    fakeZip.file('hello.txt', 'not a docx');
    const badDocxBuf = await fakeZip.generateAsync({ type: 'nodebuffer' });
    const corruptDocxRes = await request(app)
      .post('/api/recipe-templates')
      .set('Authorization', `Bearer ${doc.token}`)
      .attach('file', badDocxBuf, {
        filename: 'roto.docx',
        contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      });
    expect(corruptDocxRes.status).toBe(400);
  });

  it('ajusta márgenes e is_active vía PATCH, sirve ?inline=1 y elimina plantilla', async () => {
    const app = createApp();
    const doc = await registerDoctor(app, {
      first_name: 'Carlos',
      last_name: 'Rivas',
      role_title: 'Pediatra',
      email: 'carlos.rivas@localdoctors.test',
      username: 'dr_rivas',
    });

    const pdf1 = await buildValidPdfTemplateBuffer('PLANTILLA 1');
    const pdf2 = await buildValidPdfTemplateBuffer('PLANTILLA 2');

    const t1 = await request(app)
      .post('/api/recipe-templates')
      .set('Authorization', `Bearer ${doc.token}`)
      .attach('file', pdf1, { filename: 'p1.pdf', contentType: 'application/pdf' });
    const t2 = await request(app)
      .post('/api/recipe-templates')
      .set('Authorization', `Bearer ${doc.token}`)
      .attach('file', pdf2, { filename: 'p2.pdf', contentType: 'application/pdf' });

    expect(t1.status).toBe(201);
    expect(t2.status).toBe(201);

    // Reactivar t1 y cambiar márgenes
    const patchRes = await request(app)
      .patch(`/api/recipe-templates/${t1.body.template.id}`)
      .set('Authorization', `Bearer ${doc.token}`)
      .send({
        name: 'Plantilla Pediatría Ajustada',
        is_active: true,
        margins: { top: 180, right: 50, bottom: 90, left: 55, fontSize: 12 },
      });

    expect(patchRes.status).toBe(200);
    expect(patchRes.body.template.name).toBe('Plantilla Pediatría Ajustada');
    expect(patchRes.body.template.is_active).toBe(true);
    expect(patchRes.body.template.margins).toEqual({
      top: 180,
      right: 50,
      bottom: 90,
      left: 55,
      fontSize: 12,
    });

    const listRes = await request(app)
      .get('/api/recipe-templates')
      .set('Authorization', `Bearer ${doc.token}`);
    const t2Row = listRes.body.templates.find(
      (item: { id: number }) => item.id === t2.body.template.id
    );
    expect(t2Row.is_active).toBe(false);

    // Vista inline=1
    const fileRes = await request(app)
      .get(`/api/recipe-templates/${t1.body.template.id}/file?inline=1`)
      .set('Authorization', `Bearer ${doc.token}`);
    expect(fileRes.status).toBe(200);
    expect(fileRes.headers['content-type']).toContain('application/pdf');
    expect(fileRes.headers['content-disposition']).toContain('inline');

    // Eliminar plantilla 2
    const delRes = await request(app)
      .delete(`/api/recipe-templates/${t2.body.template.id}`)
      .set('Authorization', `Bearer ${doc.token}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body.deleted).toBe(true);

    const fileAfterDel = path.join(dataDir, 'storage', t2.body.template.relative_path);
    expect(fs.existsSync(fileAfterDel)).toBe(false);
  });

  it('emite récipe sobre plantilla PDF, guarda en disco, registra historial y descarga con ?inline=1', async () => {
    const app = createApp();
    const doc = await registerDoctor(app, {
      first_name: 'Lucía',
      last_name: 'Herrera',
      role_title: 'Médico General',
      email: 'lucia.herrera@localdoctors.test',
      username: 'dra_herrera',
    });

    const patientId = await createPatient(app, doc.token, 'Juan Carlos Gómez');
    const appointmentId = await createAppointment(app, doc.token, patientId);

    const pdfTemplate = await buildValidPdfTemplateBuffer('CLÍNICA DEL VALLE');
    const tplRes = await request(app)
      .post('/api/recipe-templates')
      .set('Authorization', `Bearer ${doc.token}`)
      .field('margins', JSON.stringify({ top: 130, right: 48, bottom: 72, left: 48, fontSize: 11 }))
      .attach('file', pdfTemplate, { filename: 'clinica.pdf', contentType: 'application/pdf' });
    expect(tplRes.status).toBe(201);

    const longRecipe = Array.from(
      { length: 55 },
      (_, idx) => `Rp/${idx + 1}. Amoxicilina 500 mg cada 8 horas por 7 días con agua.`
    ).join('\n');

    const emitRes = await request(app)
      .post(`/api/patients/${patientId}/recipes`)
      .set('Authorization', `Bearer ${doc.token}`)
      .send({
        appointment_id: appointmentId,
        recipe_text: longRecipe,
        issue_date: '2026-12-16',
      });

    expect(emitRes.status).toBe(201);
    expect(emitRes.body.recipe.file_type).toBe('pdf');
    expect(emitRes.body.recipe.template_id).toBe(tplRes.body.template.id);
    expect(emitRes.body.recipe.appointment_id).toBe(appointmentId);
    expect(emitRes.body.recipe.issue_date).toBe('2026-12-16');
    expect(emitRes.body.recipe.relative_path).toMatch(
      new RegExp(`^doctor_${doc.doctorId}/patient_${patientId}/recipes/.+\\.pdf$`)
    );

    const diskPath = path.join(dataDir, 'storage', emitRes.body.recipe.relative_path);
    expect(fs.existsSync(diskPath)).toBe(true);
    const savedBytes = fs.readFileSync(diskPath);
    expect(savedBytes.subarray(0, 4).toString('ascii')).toBe('%PDF');

    const loadedPdf = await PDFDocument.load(savedBytes);
    expect(loadedPdf.getPageCount()).toBeGreaterThanOrEqual(2);

    // Historial en SQLite (cero BLOBs)
    const db = getDatabase();
    const row = db
      .prepare('SELECT id, relative_path FROM patient_recipes WHERE id = ?')
      .get(emitRes.body.recipe.id) as { id: number; relative_path: string };
    expect(row.relative_path).toBe(emitRes.body.recipe.relative_path);

    const historyRes = await request(app)
      .get(`/api/patients/${patientId}/recipes`)
      .set('Authorization', `Bearer ${doc.token}`);
    expect(historyRes.status).toBe(200);
    expect(historyRes.body.recipes).toHaveLength(1);
    expect(historyRes.body.recipes[0].id).toBe(emitRes.body.recipe.id);
    expect(historyRes.body.recipes[0].issue_date).toBe('2026-12-16');

    // Descarga con ?inline=1
    const dlRes = await request(app)
      .get(`/api/patients/${patientId}/recipes/${emitRes.body.recipe.id}/download?inline=1`)
      .set('Authorization', `Bearer ${doc.token}`);
    expect(dlRes.status).toBe(200);
    expect(dlRes.headers['content-type']).toContain('application/pdf');
    expect(dlRes.headers['content-disposition']).toContain('inline');
    expect(dlRes.body.subarray(0, 4).toString('ascii')).toBe('%PDF');
  });

  it('emite sobre plantilla .docx con marcadores divididos y sin marcadores preservando archivos internos', async () => {
    const app = createApp();
    const doc = await registerDoctor(app, {
      first_name: 'Pedro',
      last_name: 'Salazar',
      role_title: 'Neurólogo',
      email: 'pedro.salazar@localdoctors.test',
      username: 'dr_salazar',
    });

    const patientId = await createPatient(app, doc.token, 'Sofía & León <Prueba>');

    // Caso A: DOCX con marcadores (incluyendo {{PACIENTE}} dividido en runs)
    const docxWithMarkers = await buildDocxTemplateBuffer({ withPlaceholders: true });
    const tplMarkersRes = await request(app)
      .post('/api/recipe-templates')
      .set('Authorization', `Bearer ${doc.token}`)
      .attach('file', docxWithMarkers, {
        filename: 'con_marcadores.docx',
        contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      });
    expect(tplMarkersRes.status).toBe(201);

    const emitMarkersRes = await request(app)
      .post(`/api/patients/${patientId}/recipes`)
      .set('Authorization', `Bearer ${doc.token}`)
      .send({
        template_id: tplMarkersRes.body.template.id,
        recipe_text: '1. Acetaminofén 500mg <cada 8h>\n2. Reposo & hidratación',
        issue_date: '2026-12-16',
      });

    expect(emitMarkersRes.status).toBe(201);
    expect(emitMarkersRes.body.recipe.file_type).toBe('docx');

    const diskPathMarkers = path.join(dataDir, 'storage', emitMarkersRes.body.recipe.relative_path);
    const zipMarkers = await JSZip.loadAsync(fs.readFileSync(diskPathMarkers));
    expect(zipMarkers.file('word/styles.xml')).not.toBeNull();
    expect(await zipMarkers.file('word/header1.xml')?.async('string')).toContain(
      'MEMBRETE CLINICO INTACTO'
    );
    const xmlMarkers = await zipMarkers.file('word/document.xml')!.async('string');
    expect(xmlMarkers).not.toContain('{{PACIENTE}}');
    expect(xmlMarkers).not.toContain('{{RECETA}}');
    expect(xmlMarkers).toContain('Sofía &amp; León &lt;Prueba&gt;');
    expect(xmlMarkers).toContain('2026-12-16');
    expect(xmlMarkers).toContain('Pedro Salazar');
    expect(xmlMarkers).toContain('Acetaminofén 500mg &lt;cada 8h&gt;');
    expect(xmlMarkers).toContain('Reposo &amp; hidratación');

    // Caso B: DOCX sin marcadores -> inserta <w:p> antes de <w:sectPr>
    const docxNoMarkers = await buildDocxTemplateBuffer({ withPlaceholders: false });
    const tplNoMarkersRes = await request(app)
      .post('/api/recipe-templates')
      .set('Authorization', `Bearer ${doc.token}`)
      .attach('file', docxNoMarkers, {
        filename: 'sin_marcadores.docx',
        contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      });
    expect(tplNoMarkersRes.status).toBe(201);

    const emitNoMarkersRes = await request(app)
      .post(`/api/patients/${patientId}/recipes`)
      .set('Authorization', `Bearer ${doc.token}`)
      .send({
        recipe_text: 'Vitamina D 2000 UI diaria',
        issue_date: '2026-12-16',
      });

    expect(emitNoMarkersRes.status).toBe(201);
    const diskPathNoMarkers = path.join(
      dataDir,
      'storage',
      emitNoMarkersRes.body.recipe.relative_path
    );
    const zipNoMarkers = await JSZip.loadAsync(fs.readFileSync(diskPathNoMarkers));
    expect(zipNoMarkers.file('word/styles.xml')).not.toBeNull();
    expect(zipNoMarkers.file('word/header1.xml')).not.toBeNull();

    const xmlNoMarkers = await zipNoMarkers.file('word/document.xml')!.async('string');
    const recipeTextPos = xmlNoMarkers.indexOf('Vitamina D 2000 UI diaria');
    const sectPrPos = xmlNoMarkers.indexOf('<w:sectPr');
    expect(recipeTextPos).toBeGreaterThan(-1);
    expect(sectPrPos).toBeGreaterThan(recipeTextPos);
    expect(xmlNoMarkers).toContain('ENCABEZADO FIJO DE PLANTILLA');
    expect(xmlNoMarkers).not.toContain('Médico:');
  });

  it('emite récipe 2 columnas en plantilla PDF horizontal con medications_text + instructions_text y persiste issue_date', async () => {
    const app = createApp();
    const doc = await registerDoctor(app, {
      first_name: 'Elena',
      last_name: 'Vargas',
      role_title: 'Cardióloga',
      email: 'elena.vargas@localdoctors.test',
      username: 'dra_vargas',
    });

    const patientId = await createPatient(app, doc.token, 'María Fernanda Pérez');

    // Rechaza solicitud vacía sin recipe_text, medications_text ni instructions_text
    const emptyEmitRes = await request(app)
      .post(`/api/patients/${patientId}/recipes`)
      .set('Authorization', `Bearer ${doc.token}`)
      .send({ issue_date: '2026-12-16' });
    expect(emptyEmitRes.status).toBe(400);

    // Plantilla PDF horizontal (Carta apaisada: 792 x 612)
    const landscapeTemplate = await buildValidPdfTemplateBuffer('DRA. ELENA VARGAS', [792, 612]);
    const tplRes = await request(app)
      .post('/api/recipe-templates')
      .set('Authorization', `Bearer ${doc.token}`)
      .field('name', 'Récipe Doble Columna')
      .field('margins', JSON.stringify({ top: 120, right: 42, bottom: 60, left: 42, fontSize: 10.5 }))
      .attach('file', landscapeTemplate, {
        filename: 'doble_columna.pdf',
        contentType: 'application/pdf',
      });
    expect(tplRes.status).toBe(201);

    const medicationsText = Array.from(
      { length: 40 },
      (_, idx) => `${idx + 1}. Losartán 50 mg - Caja x 30 tabletas`
    ).join('\n');
    const instructionsText = Array.from(
      { length: 40 },
      (_, idx) => `${idx + 1}. Tomar 1 tableta vía oral cada 24 horas en la mañana.`
    ).join('\n');

    const emitRes = await request(app)
      .post(`/api/patients/${patientId}/recipes`)
      .set('Authorization', `Bearer ${doc.token}`)
      .send({
        template_id: tplRes.body.template.id,
        medications_text: medicationsText,
        instructions_text: instructionsText,
        issue_date: '2026-12-16',
      });

    expect(emitRes.status).toBe(201);
    expect(emitRes.body.recipe.file_type).toBe('pdf');
    expect(emitRes.body.recipe.issue_date).toBe('2026-12-16');
    expect(emitRes.body.recipe.medications_text).toBe(medicationsText);
    expect(emitRes.body.recipe.instructions_text).toBe(instructionsText);
    expect(emitRes.body.recipe.recipe_text).toContain('Losartán 50 mg');
    expect(emitRes.body.recipe.recipe_text).toContain('Tomar 1 tableta');

    const diskPath = path.join(dataDir, 'storage', emitRes.body.recipe.relative_path);
    const savedBytes = fs.readFileSync(diskPath);
    const loadedPdf = await PDFDocument.load(savedBytes);
    expect(loadedPdf.getPageCount()).toBeGreaterThanOrEqual(2);
    const page0Size = loadedPdf.getPage(0).getSize();
    expect(page0Size.width).toBeGreaterThan(page0Size.height);

    // Verifica fallback de issue_date cuando la columna es NULL en filas antiguas
    const db = getDatabase();
    db.prepare('UPDATE patient_recipes SET issue_date = NULL WHERE id = ?').run(
      emitRes.body.recipe.id
    );
    const historyRes = await request(app)
      .get(`/api/patients/${patientId}/recipes`)
      .set('Authorization', `Bearer ${doc.token}`);
    expect(historyRes.status).toBe(200);
    expect(historyRes.body.recipes[0].issue_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('emite PDF limpio estándar sin plantilla activa y garantiza aislamiento 404 entre doctores', async () => {
    const app = createApp();
    const docA = await registerDoctor(app, {
      first_name: 'Doctor',
      last_name: 'Uno',
      role_title: 'Médico',
      email: 'doca@localdoctors.test',
      username: 'doc_a',
    });
    const docB = await registerDoctor(app, {
      first_name: 'Doctor',
      last_name: 'Dos',
      role_title: 'Médico',
      email: 'docb@localdoctors.test',
      username: 'doc_b',
    });

    const patientA = await createPatient(app, docA.token, 'Paciente Exclusivo A');

    // Emisión sin plantilla activa -> PDF estándar con template_id = null
    const fallbackRes = await request(app)
      .post(`/api/patients/${patientA}/recipes`)
      .set('Authorization', `Bearer ${docA.token}`)
      .send({
        recipe_text: 'Ibuprofeno 400 mg cada 8 horas si hay dolor.',
      });

    expect(fallbackRes.status).toBe(201);
    expect(fallbackRes.body.recipe.template_id).toBeNull();
    expect(fallbackRes.body.recipe.file_type).toBe('pdf');

    const fallbackFile = path.join(dataDir, 'storage', fallbackRes.body.recipe.relative_path);
    expect(fs.existsSync(fallbackFile)).toBe(true);
    expect(fs.readFileSync(fallbackFile).subarray(0, 4).toString('ascii')).toBe('%PDF');

    // Doctor A sube una plantilla
    const pdfTemplate = await buildValidPdfTemplateBuffer('PRIVADA DOC A');
    const tplARes = await request(app)
      .post('/api/recipe-templates')
      .set('Authorization', `Bearer ${docA.token}`)
      .attach('file', pdfTemplate, { filename: 'privada_a.pdf', contentType: 'application/pdf' });
    expect(tplARes.status).toBe(201);
    const tplAId = tplARes.body.template.id;
    const recipeAId = fallbackRes.body.recipe.id;

    // Doctor B intenta acceder/modificar/eliminar recursos de Doctor A -> 404
    expect(
      (
        await request(app)
          .patch(`/api/recipe-templates/${tplAId}`)
          .set('Authorization', `Bearer ${docB.token}`)
          .send({ name: 'Robada' })
      ).status
    ).toBe(404);

    expect(
      (
        await request(app)
          .get(`/api/recipe-templates/${tplAId}/file`)
          .set('Authorization', `Bearer ${docB.token}`)
      ).status
    ).toBe(404);

    expect(
      (
        await request(app)
          .delete(`/api/recipe-templates/${tplAId}`)
          .set('Authorization', `Bearer ${docB.token}`)
      ).status
    ).toBe(404);

    expect(
      (
        await request(app)
          .get(`/api/patients/${patientA}/recipes`)
          .set('Authorization', `Bearer ${docB.token}`)
      ).status
    ).toBe(404);

    expect(
      (
        await request(app)
          .post(`/api/patients/${patientA}/recipes`)
          .set('Authorization', `Bearer ${docB.token}`)
          .send({ recipe_text: 'Intento no autorizado' })
      ).status
    ).toBe(404);

    expect(
      (
        await request(app)
          .get(`/api/patients/${patientA}/recipes/${recipeAId}/download`)
          .set('Authorization', `Bearer ${docB.token}`)
      ).status
    ).toBe(404);
  });
});

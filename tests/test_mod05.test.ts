import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import appointmentsRoutes from '../src/appointments/appointments.routes';
import authRoutes from '../src/auth/auth.routes';
import { closeDatabase, getDatabase, initDatabase } from '../src/database/connection';
import {
  MAX_FILE_SIZE_BYTES,
  PayloadTooLargeError,
  assertConfinedPath,
  validateUploadedFile,
} from '../src/files/file-validator';
import filesRoutes from '../src/files/files.routes';
import patientsRoutes from '../src/patients/patients.routes';
import searchRoutes from '../src/search/search.routes';

const tempDirs: string[] = [];
const originalDataDir = process.env.LOCALDOCTORS_DATA_DIR;
const originalNodeEnv = process.env.NODE_ENV;

function createTestApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRoutes);
  app.use('/api/patients', patientsRoutes);
  app.use('/api/appointments', appointmentsRoutes);
  app.use('/api', filesRoutes);
  app.use('/api/search', searchRoutes);
  return app;
}

async function registerTestDoctor(
  app: express.Express,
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

async function createTestPatient(
  app: express.Express,
  token: string,
  fullName: string
) {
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

function makePdfBuffer(content: string): Buffer {
  return Buffer.from(`%PDF-1.4\n% ${content}\n1 0 obj\n<<>>\nendobj\n%%EOF\n`, 'utf8');
}

function makeZipOfficeBuffer(tag: string): Buffer {
  const header = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]);
  return Buffer.concat([header, Buffer.from(tag, 'utf8')]);
}

function makePngBuffer(): Buffer {
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.from('IHDR-FAKE-PNG-DATA', 'ascii'),
  ]);
}

function makeOle2Buffer(tag: string): Buffer {
  return Buffer.concat([
    Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
    Buffer.from(tag, 'utf8'),
  ]);
}

function extractZipEntries(zipBuffer: Buffer): Map<string, Buffer> {
  const entries = new Map<string, Buffer>();
  let offset = 0;

  while (offset + 30 <= zipBuffer.length) {
    const signature = zipBuffer.readUInt32LE(offset);
    if (signature !== 0x04034b50) {
      break;
    }

    const flags = zipBuffer.readUInt16LE(offset + 6);
    const compressionMethod = zipBuffer.readUInt16LE(offset + 8);
    let compressedSize = zipBuffer.readUInt32LE(offset + 18);
    const fileNameLength = zipBuffer.readUInt16LE(offset + 26);
    const extraLength = zipBuffer.readUInt16LE(offset + 28);

    const nameStart = offset + 30;
    const nameEnd = nameStart + fileNameLength;
    const fileName = zipBuffer.subarray(nameStart, nameEnd).toString('utf8');
    const dataStart = nameEnd + extraLength;

    if ((flags & 0x08) !== 0 && compressedSize === 0) {
      const ddSigOffset = zipBuffer.indexOf(Buffer.from([0x50, 0x4b, 0x07, 0x08]), dataStart);
      if (ddSigOffset === -1) {
        throw new Error('Missing data descriptor in ZIP stream');
      }
      compressedSize = ddSigOffset - dataStart;
      const compressedData = zipBuffer.subarray(dataStart, dataStart + compressedSize);
      const rawData =
        compressionMethod === 0
          ? compressedData
          : compressionMethod === 8
            ? zlib.inflateRawSync(compressedData)
            : compressedData;
      entries.set(fileName, rawData);
      offset = ddSigOffset + 16;
    } else {
      const compressedData = zipBuffer.subarray(dataStart, dataStart + compressedSize);
      const rawData =
        compressionMethod === 0
          ? compressedData
          : compressionMethod === 8
            ? zlib.inflateRawSync(compressedData)
            : compressedData;
      entries.set(fileName, rawData);
      offset = dataStart + compressedSize;
    }
  }

  return entries;
}

describe('MOD-05: Expedientes Locales, Guías Personales, ZIP y Buscador Global', () => {
  let dataDir = '';

  beforeEach(() => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'localdoctors-mod05-'));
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

  it('sube PDF y DOCX válidos, renombra duplicados sin sobrescribir y persiste solo rutas en SQLite', async () => {
    const app = createTestApp();
    const doc = await registerTestDoctor(app, {
      first_name: 'Elena',
      last_name: 'Navarro',
      role_title: 'Cardióloga',
      email: 'elena.mod05@localdoctors.test',
      username: 'dr.elena05',
    });
    const patientId = await createTestPatient(app, doc.token, 'Carlos Mendoza');

    const firstPdf = makePdfBuffer('primera-receta');
    const secondPdf = makePdfBuffer('segunda-receta-actualizada');
    const docxBuffer = makeZipOfficeBuffer('contenido-docx-clinico');

    const res1 = await request(app)
      .post(`/api/patients/${patientId}/files`)
      .set('Authorization', `Bearer ${doc.token}`)
      .field('file_date', '2026-05-10')
      .attach('file', firstPdf, {
        filename: 'receta.pdf',
        contentType: 'application/pdf',
      });

    expect(res1.status).toBe(201);
    expect(res1.body.file.original_name).toBe('receta.pdf');
    expect(res1.body.file.stored_name).toBe('receta.pdf');
    expect(res1.body.file.file_date).toBe('2026-05-10');
    expect(res1.body.file.relative_path).toBe(
      `doctors/${doc.doctorId}/patients/${patientId}/receta.pdf`
    );

    const res2 = await request(app)
      .post(`/api/patients/${patientId}/files`)
      .set('Authorization', `Bearer ${doc.token}`)
      .field('file_date', '2026-05-11')
      .attach('file', secondPdf, {
        filename: 'receta.pdf',
        contentType: 'application/pdf',
      });

    expect(res2.status).toBe(201);
    expect(res2.body.file.original_name).toBe('receta.pdf');
    expect(res2.body.file.stored_name).toMatch(/^receta_\d{8}_\d{6}_1\.pdf$/);
    expect(res2.body.file.stored_name).not.toBe(res1.body.file.stored_name);

    const resDocx = await request(app)
      .post(`/api/patients/${patientId}/files`)
      .set('Authorization', `Bearer ${doc.token}`)
      .attach('file', docxBuffer, {
        filename: 'informe.docx',
        contentType:
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      });

    expect(resDocx.status).toBe(201);
    expect(resDocx.body.file.extension).toBe('.docx');

    // Verificar en SQLite que solo existen columnas de metadatos/rutas (cero BLOBs)
    const db = getDatabase();
    const columns = db.prepare('PRAGMA table_info(patient_files)').all() as Array<{
      name: string;
      type: string;
    }>;
    expect(columns.some((col) => col.type.toUpperCase() === 'BLOB')).toBe(false);

    // Verificar archivos físicos intactos en disco
    const diskPath1 = path.join(dataDir, 'storage', res1.body.file.relative_path);
    const diskPath2 = path.join(dataDir, 'storage', res2.body.file.relative_path);
    expect(fs.readFileSync(diskPath1)).toEqual(firstPdf);
    expect(fs.readFileSync(diskPath2)).toEqual(secondPdf);

    // Verificar descarga y eliminación
    const downloadRes = await request(app)
      .get(`/api/patients/${patientId}/files/${res1.body.file.id}/download`)
      .set('Authorization', `Bearer ${doc.token}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(downloadRes.status).toBe(200);
    expect(downloadRes.body).toEqual(firstPdf);

    const deleteRes = await request(app)
      .delete(`/api/patients/${patientId}/files/${res2.body.file.id}`)
      .set('Authorization', `Bearer ${doc.token}`);
    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body.deleted).toBe(true);
    expect(fs.existsSync(diskPath2)).toBe(false);
  });

  it('rechaza archivos vacíos (400), extensiones/magic bytes inválidos (400) y tamaño > 25 MB (413)', async () => {
    const app = createTestApp();
    const doc = await registerTestDoctor(app, {
      first_name: 'Mateo',
      last_name: 'Vega',
      role_title: 'Internista',
      email: 'mateo.mod05@localdoctors.test',
      username: 'dr.mateo05',
    });
    const patientId = await createTestPatient(app, doc.token, 'Lucía Paredes');

    // 1. Archivo vacío -> 400
    const emptyRes = await request(app)
      .post(`/api/patients/${patientId}/files`)
      .set('Authorization', `Bearer ${doc.token}`)
      .attach('file', Buffer.alloc(0), {
        filename: 'vacio.pdf',
        contentType: 'application/pdf',
      });
    expect(emptyRes.status).toBe(400);

    // 2. Extensión prohibida (.exe y .js) -> 400
    const exeRes = await request(app)
      .post(`/api/patients/${patientId}/files`)
      .set('Authorization', `Bearer ${doc.token}`)
      .attach('file', Buffer.from('MZ\x90\x00binary', 'binary'), {
        filename: 'malware.exe',
        contentType: 'application/x-msdownload',
      });
    expect(exeRes.status).toBe(400);

    const jsRes = await request(app)
      .post(`/api/patients/${patientId}/files`)
      .set('Authorization', `Bearer ${doc.token}`)
      .attach('file', Buffer.from('console.log("x")', 'utf8'), {
        filename: 'script.js',
        contentType: 'application/javascript',
      });
    expect(jsRes.status).toBe(400);

    // 3. Extensión .pdf pero magic bytes falsos -> 400
    const spoofedRes = await request(app)
      .post(`/api/patients/${patientId}/files`)
      .set('Authorization', `Bearer ${doc.token}`)
      .attach('file', Buffer.from('NOT-A-PDF-HEADER', 'utf8'), {
        filename: 'falso.pdf',
        contentType: 'application/pdf',
      });
    expect(spoofedRes.status).toBe(400);

    // 4. Tamaño > 25 MB -> 413 vía HTTP (Multer LIMIT_FILE_SIZE) y vía validador directo
    const overLimit = Buffer.concat([
      Buffer.from('%PDF-1.4\n'),
      Buffer.alloc(MAX_FILE_SIZE_BYTES + 1 - 9, 0x41),
    ]);
    const oversizedRes = await request(app)
      .post(`/api/patients/${patientId}/files`)
      .set('Authorization', `Bearer ${doc.token}`)
      .attach('file', overLimit, {
        filename: 'pesado.pdf',
        contentType: 'application/pdf',
      });
    expect(oversizedRes.status).toBe(413);

    expect(() => validateUploadedFile('pesado.pdf', overLimit, 'application/pdf')).toThrow(
      PayloadTooLargeError
    );

    // 5. Prevención de path traversal
    expect(() => assertConfinedPath(dataDir, path.join(dataDir, '..', 'escape.pdf'))).toThrow();
  });

  it('exporta expediente completo en streaming .zip y retorna 404 EMPTY_PATIENT_FOLDER si está vacío', async () => {
    const app = createTestApp();
    const doc = await registerTestDoctor(app, {
      first_name: 'Sofía',
      last_name: 'Herrera',
      role_title: 'Pediatra',
      email: 'sofia.mod05@localdoctors.test',
      username: 'dr.sofia05',
    });
    const patientWithFiles = await createTestPatient(app, doc.token, 'Bruno Ríos');
    const emptyPatient = await createTestPatient(app, doc.token, 'Paciente Sin Archivos');

    // Paciente sin archivos -> 404 EMPTY_PATIENT_FOLDER
    const emptyZipRes = await request(app)
      .get(`/api/patients/${emptyPatient}/files/export-zip`)
      .set('Authorization', `Bearer ${doc.token}`);
    expect(emptyZipRes.status).toBe(404);
    expect(emptyZipRes.body.code).toBe('EMPTY_PATIENT_FOLDER');

    // Subir 2 archivos válidos (PDF + PNG)
    const pdfPayload = makePdfBuffer('laboratorio-sangre');
    const pngPayload = makePngBuffer();

    const up1 = await request(app)
      .post(`/api/patients/${patientWithFiles}/files`)
      .set('Authorization', `Bearer ${doc.token}`)
      .attach('file', pdfPayload, { filename: 'lab.pdf', contentType: 'application/pdf' });
    expect(up1.status).toBe(201);

    const up2 = await request(app)
      .post(`/api/patients/${patientWithFiles}/files`)
      .set('Authorization', `Bearer ${doc.token}`)
      .attach('file', pngPayload, { filename: 'placa.png', contentType: 'image/png' });
    expect(up2.status).toBe(201);

    const zipRes = await request(app)
      .get(`/api/patients/${patientWithFiles}/files/export-zip`)
      .set('Authorization', `Bearer ${doc.token}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });

    expect(zipRes.status).toBe(200);
    expect(zipRes.headers['content-type']).toContain('application/zip');

    const zipBuffer = zipRes.body as Buffer;
    expect(zipBuffer.subarray(0, 4)).toEqual(Buffer.from([0x50, 0x4b, 0x03, 0x04]));

    const extracted = extractZipEntries(zipBuffer);
    expect(extracted.size).toBe(2);
    expect(extracted.get('lab.pdf')).toEqual(pdfPayload);
    expect(extracted.get('placa.png')).toEqual(pngPayload);
  });

  it('garantiza aislamiento total entre doctores en expedientes, descargas, export-zip y guías', async () => {
    const app = createTestApp();
    const docA = await registerTestDoctor(app, {
      first_name: 'Andrés',
      last_name: 'Morales',
      role_title: 'Neurólogo',
      email: 'andres.mod05@localdoctors.test',
      username: 'dr.andres05',
    });
    const docB = await registerTestDoctor(app, {
      first_name: 'Laura',
      last_name: 'Campos',
      role_title: 'Médica General',
      email: 'laura.mod05@localdoctors.test',
      username: 'dr.laura05',
    });

    const patientA = await createTestPatient(app, docA.token, 'Paciente Exclusivo A');
    const uploadA = await request(app)
      .post(`/api/patients/${patientA}/files`)
      .set('Authorization', `Bearer ${docA.token}`)
      .attach('file', makePdfBuffer('privado-doc-a'), {
        filename: 'historia.pdf',
        contentType: 'application/pdf',
      });
    expect(uploadA.status).toBe(201);
    const fileIdA = uploadA.body.file.id;

    const guideA = await request(app)
      .post('/api/guides')
      .set('Authorization', `Bearer ${docA.token}`)
      .field('title', 'Protocolo Privado Doc A')
      .field('category', 'Neurología')
      .attach('file', makeOle2Buffer('ole2-doc-a'), {
        filename: 'protocolo.doc',
        contentType: 'application/msword',
      });
    expect(guideA.status).toBe(201);
    const guideIdA = guideA.body.guide.id;

    // Doctor B intenta acceder a los archivos y ZIP de Doctor A -> 404
    const listAsB = await request(app)
      .get(`/api/patients/${patientA}/files`)
      .set('Authorization', `Bearer ${docB.token}`);
    expect(listAsB.status).toBe(404);

    const downloadAsB = await request(app)
      .get(`/api/patients/${patientA}/files/${fileIdA}/download`)
      .set('Authorization', `Bearer ${docB.token}`);
    expect(downloadAsB.status).toBe(404);

    const zipAsB = await request(app)
      .get(`/api/patients/${patientA}/files/export-zip`)
      .set('Authorization', `Bearer ${docB.token}`);
    expect(zipAsB.status).toBe(404);

    const deleteFileAsB = await request(app)
      .delete(`/api/patients/${patientA}/files/${fileIdA}`)
      .set('Authorization', `Bearer ${docB.token}`);
    expect(deleteFileAsB.status).toBe(404);

    // Doctor B intenta descargar o borrar guía de Doctor A -> 404
    const guideDownloadAsB = await request(app)
      .get(`/api/guides/${guideIdA}/download`)
      .set('Authorization', `Bearer ${docB.token}`);
    expect(guideDownloadAsB.status).toBe(404);

    const guideDeleteAsB = await request(app)
      .delete(`/api/guides/${guideIdA}`)
      .set('Authorization', `Bearer ${docB.token}`);
    expect(guideDeleteAsB.status).toBe(404);
  });

  it('gestiona guías personales del doctor y ejecuta buscador global GET /api/search?q= aislado por doctor', async () => {
    const app = createTestApp();
    const docA = await registerTestDoctor(app, {
      first_name: 'Carlos',
      last_name: 'Serrano',
      role_title: 'Endocrinólogo',
      email: 'carlos.mod05@localdoctors.test',
      username: 'dr.carlos05',
    });
    const docB = await registerTestDoctor(app, {
      first_name: 'Valeria',
      last_name: 'Pinto',
      role_title: 'Dermatóloga',
      email: 'valeria.mod05@localdoctors.test',
      username: 'dr.valeria05',
    });

    // Datos del Doctor A con término "hipertension"
    const patientA = await createTestPatient(app, docA.token, 'Rosa Hipertension');
    const apptA = await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${docA.token}`)
      .send({
        patient_id: patientA,
        date_time: new Date(Date.now() + 3600_000).toISOString(),
        reason: 'Control de hipertension arterial',
      });
    expect(apptA.status).toBe(201);

    const fileA = await request(app)
      .post(`/api/patients/${patientA}/files`)
      .set('Authorization', `Bearer ${docA.token}`)
      .attach('file', Buffer.from('fecha,sistolica\n2026-05-01,130\n', 'utf8'), {
        filename: 'bitacora_hipertension.csv',
        contentType: 'text/csv',
      });
    expect(fileA.status).toBe(201);

    const guideA = await request(app)
      .post('/api/guides')
      .set('Authorization', `Bearer ${docA.token}`)
      .field('title', 'Guía Clínica de Hipertension 2026')
      .field('category', 'Cardiometabólico')
      .attach('file', makePdfBuffer('guia-hipertension'), {
        filename: 'guia_hta.pdf',
        contentType: 'application/pdf',
      });
    expect(guideA.status).toBe(201);

    // Datos del Doctor B con el mismo término "hipertension" (no deben aparecer al Doctor A)
    const patientB = await createTestPatient(app, docB.token, 'Paciente B Hipertension');
    await request(app)
      .post('/api/guides')
      .set('Authorization', `Bearer ${docB.token}`)
      .field('title', 'Guía Secreta B Hipertension')
      .field('category', 'Cardiometabólico')
      .attach('file', makePdfBuffer('guia-b'), {
        filename: 'guia_b.pdf',
        contentType: 'application/pdf',
      });

    // Listar guías de Doctor A con filtro de categoría
    const listGuidesRes = await request(app)
      .get('/api/guides?category=Cardiometab%C3%B3lico')
      .set('Authorization', `Bearer ${docA.token}`);
    expect(listGuidesRes.status).toBe(200);
    expect(listGuidesRes.body.guides).toHaveLength(1);
    expect(listGuidesRes.body.guides[0].id).toBe(guideA.body.guide.id);

    // Descargar guía de Doctor A
    const dlGuideRes = await request(app)
      .get(`/api/guides/${guideA.body.guide.id}/download`)
      .set('Authorization', `Bearer ${docA.token}`);
    expect(dlGuideRes.status).toBe(200);

    // Búsqueda global como Doctor A
    const searchRes = await request(app)
      .get('/api/search?q=hipertension')
      .set('Authorization', `Bearer ${docA.token}`);
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.patients).toHaveLength(1);
    expect(searchRes.body.patients[0].id).toBe(patientA);
    expect(searchRes.body.patients.some((p: { id: number }) => p.id === patientB)).toBe(false);
    expect(searchRes.body.appointments).toHaveLength(1);
    expect(searchRes.body.files).toHaveLength(1);
    expect(searchRes.body.guides).toHaveLength(1);
    expect(searchRes.body.guides[0].id).toBe(guideA.body.guide.id);
    expect(Array.isArray(searchRes.body.actions)).toBe(true);

    // Eliminar guía de Doctor A
    const delGuideRes = await request(app)
      .delete(`/api/guides/${guideA.body.guide.id}`)
      .set('Authorization', `Bearer ${docA.token}`);
    expect(delGuideRes.status).toBe(200);
    expect(delGuideRes.body.deleted).toBe(true);
  });
});

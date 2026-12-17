import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { assertSafeZipEntryPath } from '../src/backup/backup.service';
import { closeDatabase, getDatabase, initDatabase } from '../src/database/connection';

const tempDirs: string[] = [];
const originalDataDir = process.env.LOCALDOCTORS_DATA_DIR;
const originalNodeEnv = process.env.NODE_ENV;

interface WorkspaceContext {
  dataDir: string;
  storageDir: string;
  app: ReturnType<typeof createApp>;
}

function createWorkspace(): WorkspaceContext {
  closeDatabase();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'localdoctors-mod10-'));
  tempDirs.push(dataDir);
  process.env.LOCALDOCTORS_DATA_DIR = dataDir;
  process.env.NODE_ENV = 'test';
  const db = initDatabase();
  const storageDir = path.join(dataDir, 'storage');
  const app = createApp({ db, storageDir });
  return { dataDir, storageDir, app };
}

function parseBinaryResponse(
  res: NodeJS.ReadableStream,
  callback: (err: Error | null, body: Buffer) => void
): void {
  const chunks: Buffer[] = [];
  res.on('data', (chunk: Buffer) => chunks.push(chunk));
  res.on('end', () => callback(null, Buffer.concat(chunks)));
  res.on('error', (err: Error) => callback(err, Buffer.alloc(0)));
}

async function buildSamplePdfBuffer(titleText: string): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([612, 792]);
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  page.drawText(titleText, { x: 48, y: 720, size: 16, font });
  const bytes = await doc.save();
  return Buffer.from(bytes);
}

async function registerDoctor(
  app: ReturnType<typeof createApp>,
  seed: {
    first_name: string;
    last_name: string;
    role_title: string;
    email: string;
    username: string;
    password: string;
  }
): Promise<{ token: string; doctorId: number }> {
  const res = await request(app).post('/api/auth/register').send(seed);
  expect(res.status).toBe(201);
  return {
    token: res.body.token as string,
    doctorId: Number(res.body.doctor.id),
  };
}

describe('MOD-10: Copia de Seguridad Portátil (.zip) y Restauración', () => {
  beforeEach(() => {
    process.env.NODE_ENV = 'test';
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

  it('exporta .zip de Doctor A con todos sus registros/archivos y excluye totalmente a Doctor B', async () => {
    const ws = createWorkspace();

    const unauthRes = await request(ws.app).get('/api/backup/export');
    expect(unauthRes.status).toBe(401);

    const docA = await registerDoctor(ws.app, {
      first_name: 'Elena',
      last_name: 'Vargas',
      role_title: 'Cardióloga',
      email: 'elena.vargas@localdoctors.test',
      username: 'dra_elena',
      password: 'PasswordA123!',
    });

    const docB = await registerDoctor(ws.app, {
      first_name: 'Marco',
      last_name: 'Rojas',
      role_title: 'Pediatra',
      email: 'marco.rojas@localdoctors.test',
      username: 'dr_marco',
      password: 'PasswordB123!',
    });

    const patientARes = await request(ws.app)
      .post('/api/patients')
      .set('Authorization', `Bearer ${docA.token}`)
      .send({
        full_name: 'Lucía Mendoza',
        blood_type: 'A+',
        allergies: 'Penicilina',
        clinical_summary: 'Hipertensión leve',
      });
    expect(patientARes.status).toBe(201);
    const patientAId = Number(patientARes.body.patient.id);

    const apptARes = await request(ws.app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${docA.token}`)
      .send({
        patient_id: patientAId,
        reason: 'Control cardiológico',
        date_time: '2026-12-22T09:30:00.000Z',
        notes: 'Presión estable',
      });
    expect(apptARes.status).toBe(201);
    const apptAId = Number(apptARes.body.appointment.id);

    const templatePdf = await buildSamplePdfBuffer('PLANTILLA DRA ELENA');
    const tplRes = await request(ws.app)
      .post('/api/recipe-templates')
      .set('Authorization', `Bearer ${docA.token}`)
      .attach('file', templatePdf, 'plantilla-elena.pdf')
      .field('name', 'Recetario Elena');
    expect(tplRes.status).toBe(201);

    const recipeRes = await request(ws.app)
      .post(`/api/patients/${patientAId}/recipes`)
      .set('Authorization', `Bearer ${docA.token}`)
      .send({
        appointment_id: apptAId,
        recipe_text: 'Losartán 50mg cada 24 horas',
        issue_date: '2026-12-22',
      });
    expect(recipeRes.status).toBe(201);

    const patientFilePdf = await buildSamplePdfBuffer('ELECTROCARDIOGRAMA LUCIA');
    const pfRes = await request(ws.app)
      .post(`/api/patients/${patientAId}/files`)
      .set('Authorization', `Bearer ${docA.token}`)
      .attach('file', patientFilePdf, 'ecg-lucia.pdf')
      .field('file_date', '2026-12-20');
    expect(pfRes.status).toBe(201);

    const guidePdf = await buildSamplePdfBuffer('GUIA HIPERTENSION');
    const guideRes = await request(ws.app)
      .post('/api/guides')
      .set('Authorization', `Bearer ${docA.token}`)
      .attach('file', guidePdf, 'guia-hta.pdf')
      .field('title', 'Guía HTA 2026')
      .field('category', 'Cardiología')
      .field('file_date', '2026-12-19');
    expect(guideRes.status).toBe(201);

    // Doctor B isolated data that must NOT appear in Doctor A's backup
    const patientBRes = await request(ws.app)
      .post('/api/patients')
      .set('Authorization', `Bearer ${docB.token}`)
      .send({ full_name: 'Paciente Secreto Doctor B' });
    expect(patientBRes.status).toBe(201);

    const guideBRes = await request(ws.app)
      .post('/api/guides')
      .set('Authorization', `Bearer ${docB.token}`)
      .attach('file', await buildSamplePdfBuffer('GUIA SECRETA B'), 'guia-secreta-b.pdf')
      .field('title', 'Guía Privada B');
    expect(guideBRes.status).toBe(201);

    const exportRes = await request(ws.app)
      .get('/api/backup/export')
      .set('Authorization', `Bearer ${docA.token}`)
      .buffer(true)
      .parse(parseBinaryResponse);

    expect(exportRes.status).toBe(200);
    expect(exportRes.headers['content-type']).toContain('application/zip');
    expect(exportRes.headers['content-disposition']).toContain('attachment');
    expect(exportRes.headers['content-disposition']).toContain('dra_elena');

    const zip = await JSZip.loadAsync(exportRes.body as Buffer);
    const manifestObj = zip.file('manifest.json');
    expect(manifestObj).toBeTruthy();

    const manifest = JSON.parse(await manifestObj!.async('string'));
    expect(manifest.format_version).toBe('localdoctors-backup-v1');
    expect(manifest.format).toBe('localdoctors-backup');
    expect(manifest.version).toBe('2.1');
    expect(manifest.doctor.email).toBe('elena.vargas@localdoctors.test');
    expect(manifest.doctor.password_hash).toMatch(/^\$2[aby]\$/);
    expect(manifest.patients).toHaveLength(1);
    expect(manifest.patients[0].full_name).toBe('Lucía Mendoza');
    expect(manifest.appointments).toHaveLength(1);
    expect(manifest.recipe_templates).toHaveLength(1);
    expect(manifest.patient_recipes).toHaveLength(1);
    expect(manifest.patient_files).toHaveLength(1);
    expect(manifest.doctor_guides).toHaveLength(1);

    const serializedManifest = JSON.stringify(manifest);
    expect(serializedManifest).not.toContain('Paciente Secreto Doctor B');
    expect(serializedManifest).not.toContain('Guía Privada B');
    expect(serializedManifest).not.toContain('marco.rojas@localdoctors.test');

    const zipEntries = Object.keys(zip.files);
    expect(zipEntries).toContain(`files/${manifest.recipe_templates[0].relative_path}`);
    expect(zipEntries).toContain(`files/${manifest.patient_recipes[0].relative_path}`);
    expect(zipEntries).toContain(`files/${manifest.patient_files[0].relative_path}`);
    expect(zipEntries).toContain(`files/${manifest.doctor_guides[0].relative_path}`);
    expect(zipEntries.some((name) => name.includes('guia-secreta-b'))).toBe(false);
    expect(zipEntries.some((name) => name.includes('.jwt_secret'))).toBe(false);
  });

  it('restaura en una BD virgen con Doctor C preexistente sin JWT previo, remapea IDs y preserva datos de Doctor C', async () => {
    // 1. Seed & export Doctor A in workspace 1
    const ws1 = createWorkspace();
    const docA = await registerDoctor(ws1.app, {
      first_name: 'Elena',
      last_name: 'Vargas',
      role_title: 'Cardióloga',
      email: 'elena.vargas@localdoctors.test',
      username: 'dra_elena',
      password: 'PasswordA123!',
    });

    const pARes = await request(ws1.app)
      .post('/api/patients')
      .set('Authorization', `Bearer ${docA.token}`)
      .send({ full_name: 'Lucía Mendoza', blood_type: 'O+' });
    const pAId = Number(pARes.body.patient.id);

    const aARes = await request(ws1.app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${docA.token}`)
      .send({
        patient_id: pAId,
        reason: 'Chequeo anual',
        date_time: '2026-12-23T11:00:00.000Z',
        notes: 'Todo normal',
      });
    const aAId = Number(aARes.body.appointment.id);

    await request(ws1.app)
      .post('/api/recipe-templates')
      .set('Authorization', `Bearer ${docA.token}`)
      .attach('file', await buildSamplePdfBuffer('PLANTILLA A'), 'plantilla-a.pdf')
      .field('name', 'Plantilla A');

    await request(ws1.app)
      .post(`/api/patients/${pAId}/recipes`)
      .set('Authorization', `Bearer ${docA.token}`)
      .send({
        appointment_id: aAId,
        recipe_text: 'Paracetamol 500mg cada 8 horas',
        issue_date: '2026-12-23',
      });

    const originalPatientFileBytes = await buildSamplePdfBuffer('EXPEDIENTE LUCIA ORIGINAL');
    await request(ws1.app)
      .post(`/api/patients/${pAId}/files`)
      .set('Authorization', `Bearer ${docA.token}`)
      .attach('file', originalPatientFileBytes, 'laboratorio.pdf')
      .field('file_date', '2026-12-20');

    const originalGuideBytes = await buildSamplePdfBuffer('GUIA CLINICA ORIGINAL');
    await request(ws1.app)
      .post('/api/guides')
      .set('Authorization', `Bearer ${docA.token}`)
      .attach('file', originalGuideBytes, 'guia-clinica.pdf')
      .field('title', 'Guía Clínica');

    const exportRes = await request(ws1.app)
      .get('/api/backup/export')
      .set('Authorization', `Bearer ${docA.token}`)
      .buffer(true)
      .parse(parseBinaryResponse);
    expect(exportRes.status).toBe(200);
    const backupZipBuffer = exportRes.body as Buffer;

    // 2. Fresh workspace 2 with pre-existing Doctor C
    const ws2 = createWorkspace();
    const docC = await registerDoctor(ws2.app, {
      first_name: 'Carlos',
      last_name: 'Méndez',
      role_title: 'Internista',
      email: 'carlos.mendez@localdoctors.test',
      username: 'dr_carlos',
      password: 'PasswordC123!',
    });

    const pCRes = await request(ws2.app)
      .post('/api/patients')
      .set('Authorization', `Bearer ${docC.token}`)
      .send({ full_name: 'Paciente Preexistente C' });
    const pCId = Number(pCRes.body.patient.id);

    const gCRes = await request(ws2.app)
      .post('/api/guides')
      .set('Authorization', `Bearer ${docC.token}`)
      .attach('file', await buildSamplePdfBuffer('GUIA C INTACTA'), 'guia-c.pdf')
      .field('title', 'Guía Doctor C');
    const gCId = Number(gCRes.body.guide.id);

    // 3. Restore Doctor A WITHOUT Authorization header
    const restoreRes = await request(ws2.app)
      .post('/api/backup/restore')
      .attach('backup', backupZipBuffer, 'backup-elena.zip')
      .field('password', 'PasswordA123!');

    expect(restoreRes.status).toBe(200);
    expect(restoreRes.body.token).toBeTypeOf('string');
    expect(restoreRes.body.doctor.email).toBe('elena.vargas@localdoctors.test');
    expect(Number(restoreRes.body.doctor.id)).not.toBe(docC.doctorId);
    expect(restoreRes.body.summary).toEqual({
      patients_restored: 1,
      appointments_restored: 1,
      recipe_templates_restored: 1,
      patient_recipes_restored: 1,
      patient_files_restored: 1,
      doctor_guides_restored: 1,
    });

    const restoredToken = restoreRes.body.token as string;

    // Verify restored Doctor A can query all restored entities & download intact physical files
    const restoredPatientsRes = await request(ws2.app)
      .get('/api/patients')
      .set('Authorization', `Bearer ${restoredToken}`);
    expect(restoredPatientsRes.status).toBe(200);
    expect(restoredPatientsRes.body.patients).toHaveLength(1);
    const restoredPatientId = Number(restoredPatientsRes.body.patients[0].id);
    expect(restoredPatientId).not.toBe(pCId);

    const restoredFilesRes = await request(ws2.app)
      .get(`/api/patients/${restoredPatientId}/files`)
      .set('Authorization', `Bearer ${restoredToken}`);
    expect(restoredFilesRes.status).toBe(200);
    expect(restoredFilesRes.body.files).toHaveLength(1);
    const restoredFileId = Number(restoredFilesRes.body.files[0].id);

    const downloadPatientFileRes = await request(ws2.app)
      .get(`/api/patients/${restoredPatientId}/files/${restoredFileId}/download`)
      .set('Authorization', `Bearer ${restoredToken}`)
      .buffer(true)
      .parse(parseBinaryResponse);
    expect(downloadPatientFileRes.status).toBe(200);
    expect((downloadPatientFileRes.body as Buffer).equals(originalPatientFileBytes)).toBe(true);

    const restoredGuidesRes = await request(ws2.app)
      .get('/api/guides')
      .set('Authorization', `Bearer ${restoredToken}`);
    expect(restoredGuidesRes.status).toBe(200);
    expect(restoredGuidesRes.body.guides).toHaveLength(1);
    const restoredGuideId = Number(restoredGuidesRes.body.guides[0].id);

    const downloadGuideRes = await request(ws2.app)
      .get(`/api/guides/${restoredGuideId}/download`)
      .set('Authorization', `Bearer ${restoredToken}`)
      .buffer(true)
      .parse(parseBinaryResponse);
    expect(downloadGuideRes.status).toBe(200);
    expect((downloadGuideRes.body as Buffer).equals(originalGuideBytes)).toBe(true);

    const restoredRecipesRes = await request(ws2.app)
      .get(`/api/patients/${restoredPatientId}/recipes`)
      .set('Authorization', `Bearer ${restoredToken}`);
    expect(restoredRecipesRes.status).toBe(200);
    expect(restoredRecipesRes.body.recipes).toHaveLength(1);
    expect(restoredRecipesRes.body.recipes[0].recipe_text).toBe('Paracetamol 500mg cada 8 horas');

    // Verify recent_sessions updated with restored Doctor A
    const sessionsRes = await request(ws2.app).get('/api/auth/recent-sessions');
    expect(sessionsRes.status).toBe(200);
    expect(
      sessionsRes.body.sessions.some(
        (s: { doctor_id: number }) => s.doctor_id === Number(restoreRes.body.doctor.id)
      )
    ).toBe(true);

    // Verify Doctor C remains 100% intact
    const docCPatientsRes = await request(ws2.app)
      .get('/api/patients')
      .set('Authorization', `Bearer ${docC.token}`);
    expect(docCPatientsRes.status).toBe(200);
    expect(docCPatientsRes.body.patients).toHaveLength(1);
    expect(docCPatientsRes.body.patients[0].full_name).toBe('Paciente Preexistente C');

    const docCGuideRes = await request(ws2.app)
      .get(`/api/guides/${gCId}/download`)
      .set('Authorization', `Bearer ${docC.token}`)
      .buffer(true)
      .parse(parseBinaryResponse);
    expect(docCGuideRes.status).toBe(200);
  });

  it('rechaza con 401 si la contraseña de la copia es incorrecta sin modificar BD ni disco', async () => {
    const ws1 = createWorkspace();
    const docA = await registerDoctor(ws1.app, {
      first_name: 'Elena',
      last_name: 'Vargas',
      role_title: 'Cardióloga',
      email: 'elena.vargas@localdoctors.test',
      username: 'dra_elena',
      password: 'PasswordA123!',
    });
    await request(ws1.app)
      .post('/api/patients')
      .set('Authorization', `Bearer ${docA.token}`)
      .send({ full_name: 'Paciente Test' });

    const exportRes = await request(ws1.app)
      .get('/api/backup/export')
      .set('Authorization', `Bearer ${docA.token}`)
      .buffer(true)
      .parse(parseBinaryResponse);
    const backupBuffer = exportRes.body as Buffer;

    const ws2 = createWorkspace();
    const restoreRes = await request(ws2.app)
      .post('/api/backup/restore')
      .attach('backup', backupBuffer, 'backup.zip')
      .field('password', 'WrongPassword!');

    expect(restoreRes.status).toBe(401);

    const db = getDatabase();
    const usersCount = db.prepare('SELECT COUNT(*) AS cnt FROM users').get() as { cnt: number };
    const patientsCount = db.prepare('SELECT COUNT(*) AS cnt FROM patients').get() as { cnt: number };
    expect(usersCount.cnt).toBe(0);
    expect(patientsCount.cnt).toBe(0);
    expect(fs.existsSync(ws2.storageDir) ? fs.readdirSync(ws2.storageDir) : []).toHaveLength(0);
  });

  it('rechaza con 400 archivo no-ZIP, manifest manipulado y Zip-Slip (../escape.txt) con rollback total', async () => {
    expect(() => assertSafeZipEntryPath('../escape.txt')).toThrow();
    expect(() => assertSafeZipEntryPath('files/../../evil.txt')).toThrow();
    expect(() => assertSafeZipEntryPath('/etc/passwd')).toThrow();
    expect(() => assertSafeZipEntryPath('C:evil.txt')).toThrow();
    expect(() => assertSafeZipEntryPath('evil.txt')).toThrow();
    expect(assertSafeZipEntryPath('manifest.json')).toBe('manifest.json');
    expect(assertSafeZipEntryPath('files/doctors/1/test.pdf')).toBe('files/doctors/1/test.pdf');

    const ws = createWorkspace();

    // 1. Non-ZIP file
    const nonZipRes = await request(ws.app)
      .post('/api/backup/restore')
      .attach('backup', Buffer.from('NOT A ZIP FILE AT ALL'), 'fake.zip')
      .field('password', 'PasswordA123!');
    expect(nonZipRes.status).toBe(400);

    // 2. Corrupt manifest.json inside valid ZIP
    const badManifestZip = new JSZip();
    badManifestZip.file('manifest.json', JSON.stringify({ format: 'wrong', version: '0.0' }));
    const badManifestBuf = await badManifestZip.generateAsync({ type: 'nodebuffer' });

    const badManifestRes = await request(ws.app)
      .post('/api/backup/restore')
      .attach('backup', badManifestBuf, 'bad-manifest.zip')
      .field('password', 'PasswordA123!');
    expect(badManifestRes.status).toBe(400);

    // 3. Zip-Slip attack (../escape.txt)
    const wsSeed = createWorkspace();
    const docA = await registerDoctor(wsSeed.app, {
      first_name: 'Elena',
      last_name: 'Vargas',
      role_title: 'Cardióloga',
      email: 'elena.vargas@localdoctors.test',
      username: 'dra_elena',
      password: 'PasswordA123!',
    });
    const exportRes = await request(wsSeed.app)
      .get('/api/backup/export')
      .set('Authorization', `Bearer ${docA.token}`)
      .buffer(true)
      .parse(parseBinaryResponse);

    const zipSlipZip = await JSZip.loadAsync(exportRes.body as Buffer);
    zipSlipZip.file('../escape.txt', 'pwned');
    const zipSlipBuf = await zipSlipZip.generateAsync({ type: 'nodebuffer' });

    const wsTarget = createWorkspace();
    const zipSlipRes = await request(wsTarget.app)
      .post('/api/backup/restore')
      .attach('backup', zipSlipBuf, 'zip-slip.zip')
      .field('password', 'PasswordA123!');
    expect(zipSlipRes.status).toBe(400);

    // 4. Transactional rollback when manifest has invalid reference after inserting patient & template file
    const brokenRefZip = await JSZip.loadAsync(exportRes.body as Buffer);
    brokenRefZip.file('files/doctor_1/recipe_templates/rollback_tpl.pdf', await buildSamplePdfBuffer('ROLLBACK'));
    const manifestJson = JSON.parse(await brokenRefZip.file('manifest.json')!.async('string'));
    manifestJson.patients = [
      {
        id: 10,
        full_name: 'Paciente Parcial',
        created_at: '2026-12-20T00:00:00.000Z',
      },
    ];
    manifestJson.appointments = [];
    manifestJson.recipe_templates = [
      {
        id: 30,
        name: 'Plantilla Rollback',
        file_type: 'pdf',
        original_name: 'rollback_tpl.pdf',
        relative_path: 'doctor_1/recipe_templates/rollback_tpl.pdf',
        margins_json: '{"top":120,"right":48,"bottom":72,"left":48,"fontSize":11}',
        is_active: 1,
      },
    ];
    manifestJson.patient_recipes = [
      {
        id: 40,
        patient_id: 9999, // nonexistent patient -> forces rollback AFTER recipe_templates wrote a file
        appointment_id: null,
        template_id: 30,
        patient_name: 'Inexistente',
        recipe_text: 'Test',
        file_type: 'pdf',
        original_name: 'receta.pdf',
        relative_path: 'doctor_1/patient_9999/recipes/receta.pdf',
      },
    ];
    brokenRefZip.file('manifest.json', JSON.stringify(manifestJson));
    const brokenRefBuf = await brokenRefZip.generateAsync({ type: 'nodebuffer' });

    const brokenRefRes = await request(wsTarget.app)
      .post('/api/backup/restore')
      .attach('file', brokenRefBuf, 'broken-ref.zip')
      .field('password', 'PasswordA123!');
    expect(brokenRefRes.status).toBe(400);

    const db = getDatabase();
    const usersCount = db.prepare('SELECT COUNT(*) AS cnt FROM users').get() as { cnt: number };
    const patientsCount = db.prepare('SELECT COUNT(*) AS cnt FROM patients').get() as { cnt: number };
    const templatesCount = db.prepare('SELECT COUNT(*) AS cnt FROM recipe_templates').get() as { cnt: number };
    expect(usersCount.cnt).toBe(0);
    expect(patientsCount.cnt).toBe(0);
    expect(templatesCount.cnt).toBe(0);
    const doctor1Dir = path.join(wsTarget.storageDir, 'doctor_1', 'recipe_templates');
    expect(fs.existsSync(doctor1Dir) ? fs.readdirSync(doctor1Dir) : []).toHaveLength(0);
    expect(fs.existsSync(path.join(wsTarget.dataDir, 'escape.txt'))).toBe(false);
  });
});

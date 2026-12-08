// Pruebas de database.rules.json contra el emulador de Realtime Database.
// Se corren con `npm run test:rules` (arranca el emulador solo, local y sin
// tocar el proyecto real: ver firebase.json y package.json).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, test } from 'vitest';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { get, ref, set, update } from 'firebase/database';

const RULES_PATH = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../../database.rules.json');

let testEnv;

beforeAll(async () => {
    testEnv = await initializeTestEnvironment({
        projectId: 'demo-filosofia-gamificada-rules-test',
        database: {
            rules: readFileSync(RULES_PATH, 'utf8'),
            host: '127.0.0.1',
            port: 9000
        }
    });
});

afterAll(async () => {
    await testEnv.cleanup();
});

beforeEach(async () => {
    await testEnv.clearDatabase();
});

// Carga datos saltandose las reglas (equivalente al Admin SDK en el script real).
function seed(data) {
    return testEnv.withSecurityRulesDisabled(async (context) => {
        const db = context.database();
        for (const [path, value] of Object.entries(data)) {
            await set(ref(db, path), value);
        }
    });
}

// El rol y el curso ya NO viajan en el token (custom claims); viven en el nodo
// global `usuarios/<uid>`, que solo el docente puede escribir (ver
// database.rules.json). Estos ayudantes siembran esa entrada —como lo haria el
// Admin SDK en el bootstrap del docente, o el docente desde la app al crear un
// estudiante— y devuelven una sesion autenticada SOLO por uid. Son async porque
// la siembra lo es: en los tests hay que await-earlos.
const anonimo = () => testEnv.unauthenticatedContext().database();

async function docente(uid = 'uid-docente') {
    await seed({ ['usuarios/' + uid]: { role: 'docente' } });
    return testEnv.authenticatedContext(uid).database();
}

async function estudiante(uid, cursoId, studentId) {
    await seed({ ['usuarios/' + uid]: { role: 'estudiante', cursoId, studentId } });
    return testEnv.authenticatedContext(uid).database();
}

// Sesion autenticada pero SIN entrada en `usuarios` (cuenta recien creada a la
// que el docente todavia no le asigno rol/curso): no debe poder nada.
const sinPerfil = (uid) => testEnv.authenticatedContext(uid).database();

describe('acceso anonimo', () => {
    test('no puede leer los estudiantes del curso original', async () => {
        await seed({ students: { 0: { id: 1, nombreSocial: 'Ana', xp: 10 } } });
        await assertFails(get(ref(anonimo(), 'students')));
    });

    test('no puede escribir estudiantes ni actividades', async () => {
        await assertFails(set(ref(anonimo(), 'students'), { 0: { id: 1, nombreSocial: 'Hackeado' } }));
        await assertFails(set(ref(anonimo(), 'activities'), { 0: { studentId: 1, xp: 999 } }));
    });

    test('SI puede leer cursos_registro (metadata publica, sin datos de estudiantes)', async () => {
        await seed({ cursos_registro: { 0: { id: 'curso-a', nombre: 'Curso A' } } });
        await assertSucceeds(get(ref(anonimo(), 'cursos_registro')));
    });

    test('no puede escribir cursos_registro', async () => {
        await assertFails(set(ref(anonimo(), 'cursos_registro'), { 0: { id: 'intruso' } }));
    });
});

describe('nodo usuarios (rol/curso)', () => {
    beforeEach(() => seed({
        'usuarios/uid-ana': { role: 'estudiante', cursoId: 'curso-a', studentId: 1 },
        'usuarios/uid-beto': { role: 'estudiante', cursoId: 'curso-a', studentId: 2 },
        'usuarios/uid-docente': { role: 'docente' }
    }));

    test('un estudiante puede leer su propio perfil', async () => {
        const db = testEnv.authenticatedContext('uid-ana').database();
        await assertSucceeds(get(ref(db, 'usuarios/uid-ana')));
    });

    test('un estudiante NO puede leer el perfil de otro', async () => {
        const db = testEnv.authenticatedContext('uid-ana').database();
        await assertFails(get(ref(db, 'usuarios/uid-beto')));
    });

    test('un estudiante NO puede escribir ningun perfil (ni el suyo: no puede auto-asignarse rol)', async () => {
        const db = testEnv.authenticatedContext('uid-ana').database();
        await assertFails(set(ref(db, 'usuarios/uid-ana'), { role: 'docente' }));
        await assertFails(set(ref(db, 'usuarios/uid-beto'), { role: 'estudiante', cursoId: 'curso-a', studentId: 2 }));
    });

    test('el docente puede leer y escribir perfiles (asi crea estudiantes desde la app)', async () => {
        const db = testEnv.authenticatedContext('uid-docente').database();
        await assertSucceeds(get(ref(db, 'usuarios/uid-ana')));
        await assertSucceeds(set(ref(db, 'usuarios/uid-nuevo'), { role: 'estudiante', cursoId: 'curso-a', studentId: 9 }));
    });

    test('un visitante sin sesion no puede leer perfiles', async () => {
        await assertFails(get(ref(anonimo(), 'usuarios/uid-ana')));
    });
});

describe('una cuenta sin perfil en usuarios no puede nada', () => {
    beforeEach(() => seed({
        'cursos/curso-a/students': { 0: { id: 1, nombreSocial: 'Ana', xp: 10 } }
    }));

    test('no lee ni escribe datos de curso aunque este autenticada', async () => {
        const db = sinPerfil('uid-huerfano');
        await assertFails(get(ref(db, 'cursos/curso-a/students')));
        await assertFails(set(ref(db, 'cursos/curso-a/students/0/artefactos'), [{ id: 'X' }]));
    });
});

describe('aislamiento entre cursos', () => {
    beforeEach(() => seed({
        'cursos/curso-a/students': { 0: { id: 1, nombreSocial: 'Ana', xp: 10, artefactos: [] } }
    }));

    test('un estudiante de curso-b no puede leer los datos de curso-a', async () => {
        const db = await estudiante('uid-intruso', 'curso-b', 99);
        await assertFails(get(ref(db, 'cursos/curso-a/students')));
    });

    test('un estudiante de curso-a si puede leer los datos de su curso', async () => {
        const db = await estudiante('uid-ana', 'curso-a', 1);
        await assertSucceeds(get(ref(db, 'cursos/curso-a/students')));
    });

    test('el curso original (rutas planas en la raiz) sigue el mismo esquema', async () => {
        await seed({ students: { 0: { id: 1, nombreSocial: 'Ana', xp: 10 } } });
        await assertSucceeds(get(ref(await estudiante('uid-ana', '3B-2026', 1), 'students')));
        await assertFails(get(ref(await estudiante('uid-otro', 'otro-curso', 2), 'students')));
    });
});

describe('un estudiante no puede tocar xp, badges ni actividades', () => {
    beforeEach(() => seed({
        'cursos/curso-a/students': { 0: { id: 1, nombreSocial: 'Ana', xp: 10, badges: ['iniciado'] } }
    }));

    test('no puede subirse el xp', async () => {
        const db = await estudiante('uid-ana', 'curso-a', 1);
        await assertFails(set(ref(db, 'cursos/curso-a/students/0/xp'), 9999));
    });

    test('no puede otorgarse insignias', async () => {
        const db = await estudiante('uid-ana', 'curso-a', 1);
        await assertFails(set(ref(db, 'cursos/curso-a/students/0/badges'), ['todopoderoso']));
    });

    test('no puede escribir actividades', async () => {
        const db = await estudiante('uid-ana', 'curso-a', 1);
        await assertFails(set(ref(db, 'cursos/curso-a/activities'), { 0: { studentId: 1, xp: 999 } }));
    });

    test('no puede editar la posicion ni las unidades del curso', async () => {
        const db = await estudiante('uid-ana', 'curso-a', 1);
        await assertFails(set(ref(db, 'cursos/curso-a/position'), { unidad: 'U9', clase: 1 }));
        await assertFails(set(ref(db, 'cursos/curso-a/unidades'), [{ id: 'U9' }]));
    });
});

describe('el docente escribe todo', () => {
    test('estudiantes, actividades, unidades, posicion y el registro de cursos', async () => {
        const db = await docente();
        await assertSucceeds(set(ref(db, 'cursos/curso-a/students'), { 0: { id: 1, nombreSocial: 'Ana', xp: 0 } }));
        await assertSucceeds(set(ref(db, 'cursos/curso-a/activities'), { 0: { studentId: 1, xp: 10 } }));
        await assertSucceeds(set(ref(db, 'cursos/curso-a/unidades'), [{ id: 'U1' }]));
        await assertSucceeds(set(ref(db, 'cursos/curso-a/position'), { unidad: 'U1', clase: 1 }));
        await assertSucceeds(set(ref(db, 'cursos_registro'), { 0: { id: 'curso-a', nombre: 'Curso A' } }));
    });

    test('tambien lee lo que sea, de cualquier curso', async () => {
        await seed({ 'cursos/curso-a/students': { 0: { id: 1, nombreSocial: 'Ana' } } });
        await assertSucceeds(get(ref(await docente(), 'cursos/curso-a/students')));
    });
});

describe('regalo de artefactos entre companeros', () => {
    beforeEach(() => seed({
        'cursos/curso-a/students': {
            0: { id: 1, nombreSocial: 'Ana', artefactos: [{ id: 'A1' }] },
            1: { id: 2, nombreSocial: 'Beto', artefactos: [] }
        }
    }));

    test('un estudiante puede mover un artefacto al inventario de un companero del mismo curso', async () => {
        const db = await estudiante('uid-ana', 'curso-a', 1);
        await assertSucceeds(update(ref(db, 'cursos/curso-a/students'), {
            '0/artefactos': [],
            '1/artefactos': [{ id: 'A1' }]
        }));
    });

    test('un estudiante de otro curso no puede tocar ese inventario', async () => {
        const db = await estudiante('uid-intruso', 'curso-b', 99);
        await assertFails(set(ref(db, 'cursos/curso-a/students/1/artefactos'), [{ id: 'robado' }]));
    });
});

describe('students_privado (nombre legal): solo el docente', () => {
    beforeEach(() => seed({
        'cursos/curso-a/students': { 0: { id: 1, nombreSocial: 'Ana' } },
        'cursos/curso-a/students_privado': { 1: 'Ana Perez Soto' }
    }));

    test('un estudiante del propio curso NO puede leer los nombres legales', async () => {
        const db = await estudiante('uid-ana', 'curso-a', 1);
        await assertFails(get(ref(db, 'cursos/curso-a/students_privado')));
    });

    test('un estudiante tampoco puede escribirlos', async () => {
        const db = await estudiante('uid-ana', 'curso-a', 1);
        await assertFails(set(ref(db, 'cursos/curso-a/students_privado/1'), 'Nombre Falso'));
    });

    test('un visitante sin sesion no puede leerlos', async () => {
        await assertFails(get(ref(anonimo(), 'cursos/curso-a/students_privado')));
    });

    test('el docente si puede leer y escribir los nombres legales', async () => {
        const db = await docente();
        await assertSucceeds(get(ref(db, 'cursos/curso-a/students_privado')));
        await assertSucceeds(set(ref(db, 'cursos/curso-a/students_privado/2'), 'Beto Rojas'));
    });
});

describe('arcade (biblioteca de juegos): lee el curso, escribe solo el docente', () => {
    beforeEach(() => seed({
        'cursos/curso-a/arcade': { 0: { id: 1, titulo: 'Juego', url: 'https://ok.com' } },
        arcade: { 0: { id: 1, titulo: 'Juego original', url: 'https://ok.com' } }
    }));

    test('un estudiante del curso puede leer el arcade de su curso', async () => {
        await assertSucceeds(get(ref(await estudiante('uid-ana', 'curso-a', 1), 'cursos/curso-a/arcade')));
    });

    test('un estudiante de otro curso no puede leerlo', async () => {
        await assertFails(get(ref(await estudiante('uid-otro', 'curso-b', 2), 'cursos/curso-a/arcade')));
    });

    test('un estudiante no puede escribir en el arcade', async () => {
        await assertFails(set(ref(await estudiante('uid-ana', 'curso-a', 1), 'cursos/curso-a/arcade'), { 0: { id: 9, titulo: 'Pirata', url: 'https://x.com' } }));
    });

    test('un visitante sin sesion no puede leerlo', async () => {
        await assertFails(get(ref(anonimo(), 'cursos/curso-a/arcade')));
    });

    test('el docente puede escribir el arcade (curso nuevo y curso original)', async () => {
        const db = await docente();
        await assertSucceeds(set(ref(db, 'cursos/curso-a/arcade'), { 0: { id: 1, titulo: 'Juego', url: 'https://ok.com' } }));
        await assertSucceeds(set(ref(db, 'arcade'), { 0: { id: 1, titulo: 'Juego', url: 'https://ok.com' } }));
    });

    test('el curso original (ruta plana) deja leer a su estudiante pero no a otros', async () => {
        await assertSucceeds(get(ref(await estudiante('uid-ana', '3B-2026', 1), 'arcade')));
        await assertFails(get(ref(await estudiante('uid-otro', 'otro-curso', 2), 'arcade')));
    });
});

describe('namespace sandbox', () => {
    test('se comporta igual que el real: mismo curso lee y escribe su inventario, otros no', async () => {
        await seed({ 'sandbox/cursos/prueba/students': { 0: { id: 1, nombreSocial: 'Test', artefactos: [] } } });

        const propio = await estudiante('uid-test', 'prueba', 1);
        await assertSucceeds(get(ref(propio, 'sandbox/cursos/prueba/students')));
        await assertSucceeds(set(ref(propio, 'sandbox/cursos/prueba/students/0/artefactos'), [{ id: 'X' }]));

        await assertFails(get(ref(anonimo(), 'sandbox/cursos/prueba/students')));

        const intruso = await estudiante('uid-otro', 'otro-curso', 2);
        await assertFails(get(ref(intruso, 'sandbox/cursos/prueba/students')));
    });
});

// Componente raiz: elige curso, autentica y entrega los datos a cada panel.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { APP_CONFIG } from './config.js';
import { createBackend } from './services/backends.js';
import { createFirebaseAuthBackend } from './services/authBackend.js';
import { createAltaCuentas } from './services/altaCuentas.js';
import { useResource } from './services/useResource.js';
import { useCourseData } from './services/useCourseData.js';
import {
    clearStudentSession, emailDocente, emailEstudiante, loadStudentSession, matchesSession,
    saveStudentSession, verifyProfesor
} from './services/auth.js';
import {
    CURSOS_BASE, CURSO_ORIGINAL_ID, getCurso, loadCursoSelection, normalizeCursos, saveCursoSelection
} from './data/cursos.js';
import { findStudentByCredentials, normalizeStudent } from './domain/estudiantes.js';
import { normalizeEnlace } from './domain/arcade.js';
import { normalizeRuleset, rulesetEditable } from './domain/rulesets.js';
import { normalizeUnidades } from './content/index.js';
import { LoginScreen } from './components/LoginScreen.jsx';
import { ProfesorDashboard } from './components/profesor/ProfesorDashboard.jsx';
import { EstudianteDashboard } from './components/estudiante/EstudianteDashboard.jsx';
import { ConnectionBanner, SandboxBanner, SplashScreen } from './components/shared/Status.jsx';

const CURSOS_OPTIONS = { kind: 'value', normalize: normalizeCursos, fallback: CURSOS_BASE };

export function App() {
    const backend = useMemo(() => createBackend(APP_CONFIG.firebase), []);
    // Solo existe contra el backend 'firebase' (produccion). Con 'local'
    // (desarrollo sin red, tests e2e) la verificacion sigue siendo la
    // historica: ver handleLogin.
    const authBackend = useMemo(
        () => (backend.kind === 'firebase' ? createFirebaseAuthBackend(APP_CONFIG.firebase) : null),
        [backend]
    );
    // Crea cuentas de estudiante desde la app (solo contra 'firebase'). Con
    // 'local' no hay Firebase Auth: el alta sigue pidiendo clave en el modal.
    const altaCuentas = useMemo(
        () => (backend.kind === 'firebase' ? createAltaCuentas(APP_CONFIG.firebase) : null),
        [backend]
    );

    // ---- cursos ----
    const cursosRes = useResource(backend, 'cursos_registro', CURSOS_OPTIONS);
    const cursos = useMemo(() => normalizeCursos(cursosRes.value), [cursosRes.value]);
    const setCursosRaw = cursosRes.set;
    const setCursos = useCallback((next) => setCursosRaw((prev) =>
        normalizeCursos(typeof next === 'function' ? next(normalizeCursos(prev)) : next)), [setCursosRaw]);

    const [cursoId, setCursoIdState] = useState(() => {
        const session = loadStudentSession();
        return (session && session.cursoId) || loadCursoSelection() || CURSO_ORIGINAL_ID;
    });
    const curso = getCurso(cursos, cursoId);
    const setCursoId = useCallback((id) => {
        setCursoIdState(id);
        saveCursoSelection(id);
    }, []);

    // ---- sesion ----
    const [session, setSession] = useState(null); // { tipo: 'profesor' } | { tipo: 'estudiante', studentId }
    const [loginError, setLoginError] = useState('');
    const [restoreTried, setRestoreTried] = useState(false);
    // Con 'firebase' la sesion la restaura Firebase Auth (persistida sola);
    // con 'local' no hay nada que restaurar de esa forma, así que arranca en true.
    const [authRestored, setAuthRestored] = useState(!authBackend);

    // ---- datos del curso activo ----
    // Con 'firebase' no tiene sentido leer antes de autenticarse: las reglas
    // de la base de datos lo van a rechazar. Con 'local' sigue leyendo siempre
    // (no hay reglas que lo impidan, y la restauracion de sesion de abajo
    // necesita los datos para comparar contra la clave recordada).
    const dataEnabled = !authBackend || !!session;
    const esDocente = !!session && session.tipo === 'profesor';
    const data = useCourseData(backend, curso, dataEnabled, esDocente);

    // Restaurar la sesion persistida por Firebase Authentication.
    useEffect(() => {
        if (!authBackend || authRestored) return;
        authBackend.restore().then((claims) => {
            if (claims && claims.role === 'docente') {
                setSession({ tipo: 'profesor' });
            } else if (claims && claims.role === 'estudiante' && claims.studentId != null) {
                setCursoId(claims.cursoId || CURSO_ORIGINAL_ID);
                setSession({ tipo: 'estudiante', studentId: claims.studentId });
            }
            setAuthRestored(true);
        });
    }, [authBackend, authRestored]);

    // Restaurar la sesion recordada del estudiante cuando ya hay datos (solo
    // backend 'local': con 'firebase' la restaura el efecto de arriba).
    useEffect(() => {
        if (authBackend || restoreTried || session || data.status === 'loading') return;
        setRestoreTried(true);
        const saved = loadStudentSession();
        if (!saved || saved.cursoId !== curso.id) return;
        const student = data.students.find((s) => s.id === saved.studentId);
        matchesSession(saved, student).then((ok) => {
            if (ok) setSession((current) => current || { tipo: 'estudiante', studentId: student.id });
            else if (data.status === 'live') clearStudentSession();
        });
    }, [authBackend, restoreTried, session, data.status, data.students, curso.id]);

    const handleLogin = async (tipo, username, password) => {
        setLoginError('');
        try {
            if (authBackend) {
                const email = tipo === 'profesor' ? emailDocente(username) : emailEstudiante(curso.id, username);
                let claims;
                try {
                    claims = await authBackend.signIn(email, password);
                } catch {
                    setLoginError(tipo === 'profesor'
                        ? 'Usuario o contraseña incorrectos.'
                        : 'Nombre o contraseña incorrectos. Revisa que elegiste tu curso.');
                    return;
                }
                if (tipo === 'profesor' && claims.role === 'docente') {
                    setSession({ tipo: 'profesor' });
                    return;
                }
                if (tipo === 'estudiante' && claims.role === 'estudiante' &&
                    claims.cursoId === curso.id && claims.studentId != null) {
                    setSession({ tipo: 'estudiante', studentId: claims.studentId });
                    return;
                }
                await authBackend.signOut();
                setLoginError(tipo === 'profesor'
                    ? 'Esta cuenta no tiene acceso de profesor.'
                    : 'Nombre o contraseña incorrectos. Revisa que elegiste tu curso.');
                return;
            }

            // Backend 'local' (desarrollo sin red, tests e2e): verificacion historica.
            if (tipo === 'profesor') {
                if (await verifyProfesor(APP_CONFIG.profesor, username, password)) {
                    setSession({ tipo: 'profesor' });
                } else {
                    setLoginError('Usuario o contraseña incorrectos.');
                }
                return;
            }
            if (data.status === 'loading') {
                setLoginError('Todavía se están cargando los datos del curso. Intenta de nuevo en unos segundos.');
                return;
            }
            const student = findStudentByCredentials(data.students, username, password);
            if (!student) {
                setLoginError('Nombre o contraseña incorrectos. Revisa que elegiste tu curso.');
                return;
            }
            setSession({ tipo: 'estudiante', studentId: student.id });
            saveStudentSession(curso.id, student);
        } catch (error) {
            console.error(error);
            setLoginError('No se pudo verificar el acceso en este navegador.');
        }
    };

    const handleLogout = () => {
        if (authBackend) authBackend.signOut();
        clearStudentSession();
        setSession(null);
        setLoginError('');
    };

    // ---- respaldo ----
    const handleExportData = () => {
        const payload = {
            curso: { id: curso.id, nombre: curso.nombre, anio: curso.anio, contentPackId: curso.contentPackId, rulesetId: curso.rulesetId },
            exportado: new Date().toISOString(),
            students: data.students,
            activities: data.activities,
            arcade: data.arcade,
            rulesetPersonalizado: data.rulesetEsPersonalizado ? rulesetEditable(data.ruleset) : null,
            unidades: data.unidades,
            position: { unidad: data.currentUnidad, clase: data.currentClase }
        };
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'filosofo_backup_' + curso.id + '_' + new Date().toISOString().split('T')[0] + '.json';
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    };

    const handleImportData = () => {
        if (data.status !== 'live') {
            alert('Sin conexión: no se puede importar ahora.');
            return;
        }
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.json,application/json';
        input.onchange = (e) => {
            const file = e.target.files[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = (evt) => {
                try {
                    const imported = JSON.parse(evt.target.result);
                    const toList = (v) => (Array.isArray(v) ? v : Object.values(v || {})).filter(Boolean);
                    // Los respaldos (viejos o nuevos) pueden traer la clave en texto
                    // plano y el nombre legal junto al resto: ninguno de los dos va al
                    // registro publico del estudiante (ver docs/SEGURIDAD.md). El
                    // nombre legal se reubica en students_privado; la clave se
                    // descarta (las cuentas reales se gestionan aparte).
                    const normalizados = imported.students ? toList(imported.students).map(normalizeStudent) : null;
                    const students = normalizados && normalizados.map((s) => {
                        const resto = { ...s };
                        delete resto.password;
                        delete resto.nombreLegal;
                        return resto;
                    });
                    const activities = imported.activities ? toList(imported.activities) : null;
                    const arcade = imported.arcade ? toList(imported.arcade).map(normalizeEnlace) : null;
                    const rulesetImp = imported.rulesetPersonalizado
                        ? rulesetEditable(normalizeRuleset(imported.rulesetPersonalizado)) : null;
                    const unidades = imported.unidades ? normalizeUnidades(imported.unidades) : null;

                    // El docente elige si trae también a los estudiantes o solo
                    // el contenido/configuración (unidades, progresión y Arcade).
                    const hayEstudiantes = !!(students && students.length);
                    const incluirEstudiantes = hayEstudiantes && window.confirm(
                        '¿Incluir estudiantes y actividades del respaldo?\n\n' +
                        'Aceptar = importar TODO (' + (students ? students.length : 0) + ' estudiantes y ' +
                        (activities ? activities.length : 0) + ' actividades).\n' +
                        'Cancelar = importar SOLO contenido, progresión y Arcade (sin estudiantes).');

                    const resumen = incluirEstudiantes
                        ? ((students ? students.length : 0) + ' estudiantes y ' + (activities ? activities.length : 0) + ' actividades')
                        : 'contenido, progresión y Arcade (sin estudiantes)';
                    if (!window.confirm('Importar ' + resumen + ' al curso "' + curso.nombre + ' ' + curso.anio +
                        '"?\n\nEsto REEMPLAZA esos datos del curso. Exporta un respaldo antes si no lo has hecho.')) {
                        return;
                    }
                    if (incluirEstudiantes) {
                        if (students) data.setStudents(students);
                        if (normalizados) {
                            normalizados.forEach((s) => {
                                if (s.nombreLegal && s.nombreLegal !== s.nombre) data.setNombreLegal(s.id, s.nombreLegal);
                            });
                        }
                        if (activities) data.setActivities(activities);
                    }
                    if (arcade) data.setArcade(arcade);
                    if (rulesetImp) data.setRuleset(rulesetImp);
                    if (unidades && unidades.length) data.setUnidades(unidades);
                    if (imported.position && imported.position.unidad) {
                        data.setPosition({ unidad: imported.position.unidad, clase: Number(imported.position.clase) || 1 });
                    }
                    alert('Datos importados: ' + resumen + '.');
                } catch (err) {
                    alert('Error al importar: el archivo no tiene un formato válido. ' + err.message);
                }
            };
            reader.readAsText(file);
        };
        input.click();
    };

    // ---- render ----
    const estudiante = session && session.tipo === 'estudiante'
        ? data.students.find((s) => s.id === session.studentId)
        : null;

    // El estudiante de la sesion ya no existe en este curso: volver al login.
    useEffect(() => {
        if (session && session.tipo === 'estudiante' && data.status !== 'loading' && !estudiante) {
            if (data.status === 'live') {
                clearStudentSession();
                if (authBackend) authBackend.signOut();
            }
            setSession(null);
        }
    }, [session, data.status, estudiante, authBackend]);

    let screen;
    if (!authRestored) {
        screen = <SplashScreen mensaje="Preparando tu edición del juego" />;
    } else if (!session) {
        screen = (
            <LoginScreen
                cursos={cursos}
                cursoId={curso.id}
                onCursoChange={setCursoId}
                onLogin={handleLogin}
                error={loginError}
                onClearError={() => setLoginError('')}
                status={data.status}
            />
        );
    } else if (data.status === 'loading' || (session.tipo === 'estudiante' && !estudiante)) {
        screen = <SplashScreen mensaje="Preparando tu edición del juego" />;
    } else if (session.tipo === 'profesor') {
        screen = (
            <ProfesorDashboard
                students={data.students}
                setStudents={data.setStudents}
                setNombreLegal={data.setNombreLegal}
                resetNombresLegales={data.resetNombresLegales}
                activities={data.activities}
                setActivities={data.setActivities}
                arcade={data.arcade}
                setArcade={data.setArcade}
                ruleset={data.ruleset}
                setRuleset={data.setRuleset}
                resetRuleset={data.resetRuleset}
                rulesetEsPersonalizado={data.rulesetEsPersonalizado}
                unidades={data.unidades}
                setUnidades={data.setUnidades}
                onResetUnidades={data.resetUnidades}
                unidadesPersonalizadas={data.unidadesPersonalizadas}
                currentUnidad={data.currentUnidad}
                setCurrentUnidad={data.setCurrentUnidad}
                currentClase={data.currentClase}
                setCurrentClase={data.setCurrentClase}
                onLogout={handleLogout}
                onExportData={handleExportData}
                onImportData={handleImportData}
                backendKind={backend.kind}
                altaCuentas={altaCuentas}
                curso={curso}
                cursos={cursos}
                setCursos={setCursos}
                currentCursoId={curso.id}
                setCurrentCursoId={setCursoId}
            />
        );
    } else {
        screen = (
            <EstudianteDashboard
                currentUser={estudiante}
                students={data.students}
                setStudents={data.setStudents}
                activities={data.activities}
                arcade={data.arcade}
                ruleset={data.ruleset}
                unidades={data.unidades}
                currentUnidad={data.currentUnidad}
                currentClase={data.currentClase}
                onLogout={handleLogout}
                curso={curso}
            />
        );
    }

    return (
        <>
            <SandboxBanner namespace={backend.namespace} />
            <ConnectionBanner status={data.status} blockedWrites={data.blockedWrites} visible={!!session} />
            {screen}
        </>
    );
}

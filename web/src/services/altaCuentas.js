// Alta de cuentas de estudiante DESDE LA APP (solo backend 'firebase'), sin
// pasar por una terminal. Reemplaza el flujo viejo en que el docente copiaba un
// comando y corria scripts/gestionar-cuentas.mjs por cada estudiante.
//
// Como funciona (ver docs/SEGURIDAD.md):
//   1. Crea la cuenta de Firebase Authentication en una APP SECUNDARIA con
//      nombre propio. Si usaramos la app por defecto, createUser dejaria la
//      sesion iniciada como el estudiante recien creado y expulsaria al docente.
//      Con una app aparte, la sesion del docente (app por defecto) no se toca.
//   2. Con la app por DEFECTO (donde el docente esta autenticado) escribe el
//      perfil de autorizacion en `usuarios/<uid>`. Las reglas solo dejan
//      escribir ahi a un docente, asi que un estudiante no puede auto-asignarse
//      rol/curso.
//   3. Cierra la sesion de la app secundaria.
//
// La clave se genera al azar (services/clave.js), se devuelve para mostrarla UNA
// vez y NUNCA se guarda en la base de datos (la custodia Firebase Auth).
import firebase from 'firebase/compat/app';
import 'firebase/compat/auth';
import 'firebase/compat/database';
import { emailEstudiante } from './auth.js';
import { generarClave } from './clave.js';

const NOMBRE_APP_SECUNDARIA = 'alta-cuentas';

export function createAltaCuentas(config) {
    // App por defecto: la que ya inicializo authBackend/backends (docente).
    const appPrincipal = firebase.apps.length ? firebase.app() : firebase.initializeApp(config);
    // App secundaria aislada: su auth no interfiere con la sesion del docente.
    const appSecundaria = firebase.apps.find((a) => a.name === NOMBRE_APP_SECUNDARIA)
        || firebase.initializeApp(config, NOMBRE_APP_SECUNDARIA);

    // Crea (o detecta ya-existente) la cuenta de un estudiante que YA tiene
    // registro en el roster (studentId). Devuelve:
    //   { estado: 'creada', nombreSocial, email, clave }
    //   { estado: 'existia', nombreSocial, email }   (no se pudo fijar clave nueva)
    async function crearCuentaEstudiante({ cursoId, studentId, nombreSocial }) {
        const email = emailEstudiante(cursoId, nombreSocial);
        const clave = generarClave();
        let uid;
        try {
            const cred = await appSecundaria.auth().createUserWithEmailAndPassword(email, clave);
            uid = cred.user.uid;
        } catch (error) {
            if (error && error.code === 'auth/email-already-in-use') {
                return { estado: 'existia', nombreSocial, email };
            }
            throw error;
        } finally {
            // Nunca dejar la app secundaria con sesion abierta.
            await appSecundaria.auth().signOut().catch(() => {});
        }
        // El docente (app por defecto) fija el perfil de autorizacion.
        await appPrincipal.database().ref('usuarios/' + uid).set({
            role: 'estudiante',
            cursoId,
            studentId
        });
        return { estado: 'creada', nombreSocial, email, clave };
    }

    return { crearCuentaEstudiante };
}

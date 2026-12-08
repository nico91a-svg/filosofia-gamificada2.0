// Autenticacion real contra Firebase (produccion). El backend 'local'
// (desarrollo sin red, tests e2e: ver VITE_DB_BACKEND en docs/DEPLOY.md) no
// usa este modulo: sigue verificando con verifyProfesor/findStudentByCredentials
// de auth.js, igual que antes de este cambio.
//
// Firebase Authentication responde SOLO por "quien eres" (el uid). El rol, el
// curso y (para estudiantes) el id dentro del curso NO viajan en el token:
// viven en el nodo `usuarios/<uid>` de la base de datos, que solo el docente
// puede escribir (ver database.rules.json y services/altaCuentas.js). Esta app
// nunca se auto-asigna un rol: solo lee el perfil que corresponde a su uid.
// Ver docs/SEGURIDAD.md.
import firebase from 'firebase/compat/app';
import 'firebase/compat/auth';
import 'firebase/compat/database';

// Lee el perfil de autorizacion del usuario desde `usuarios/<uid>`. Devuelve
// siempre la misma forma que consumia App.jsx cuando esto venia de los custom
// claims; si no hay perfil (cuenta recien creada sin rol asignado), role queda
// en null y App lo rechaza igual que antes.
function perfilDe(app, user) {
    return app.database().ref('usuarios/' + user.uid).once('value').then((snap) => {
        const perfil = snap.val() || {};
        return {
            role: perfil.role || null,
            cursoId: perfil.cursoId || null,
            studentId: perfil.studentId !== undefined && perfil.studentId !== null ? perfil.studentId : null
        };
    });
}

export function createFirebaseAuthBackend(config) {
    const app = firebase.apps.length ? firebase.app() : firebase.initializeApp(config);
    const auth = app.auth();

    return {
        kind: 'firebase',

        signIn(email, password) {
            return auth.signInWithEmailAndPassword(email, password).then(({ user }) => perfilDe(app, user));
        },

        signOut() {
            return auth.signOut();
        },

        // Sesion persistida por Firebase (sobrevive a recargar la pagina).
        // Se resuelve una sola vez, con la sesion que haya en ese momento.
        restore() {
            return new Promise((resolve) => {
                const unsubscribe = auth.onAuthStateChanged((user) => {
                    unsubscribe();
                    if (!user) return resolve(null);
                    perfilDe(app, user).then(resolve);
                });
            });
        }
    };
}

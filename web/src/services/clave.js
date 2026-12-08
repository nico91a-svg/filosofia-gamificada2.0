// Generador de claves al azar para las cuentas de estudiante. Modulo PURO
// (solo depende de la Web Crypto API, disponible en el navegador y en Node),
// separado para poder probarlo sin arrastrar Firebase.
//
// Alfabeto sin 0/O/1/l/I ni caracteres ambiguos: se pueden copiar/dictar a mano
// sin errores. Mismo criterio que scripts/gestionar-cuentas.mjs.
export const ALFABETO_CLAVE = 'abcdefghjkmnpqrstuvwxyz23456789';

// Usa rechazo para no sesgar hacia los primeros caracteres del alfabeto
// (crypto.getRandomValues da bytes 0..255; 256 no es multiplo de 31).
export function generarClave(longitud = 10) {
    const crypto = globalThis.crypto;
    const limite = Math.floor(256 / ALFABETO_CLAVE.length) * ALFABETO_CLAVE.length;
    let clave = '';
    const buffer = new Uint8Array(1);
    while (clave.length < longitud) {
        crypto.getRandomValues(buffer);
        if (buffer[0] < limite) clave += ALFABETO_CLAVE[buffer[0] % ALFABETO_CLAVE.length];
    }
    return clave;
}

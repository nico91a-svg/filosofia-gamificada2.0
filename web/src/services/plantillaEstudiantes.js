// Plantilla CSV para dar de alta estudiantes en masa. Modulo PURO (sin DOM ni
// Firebase) para poder probarlo: la UI (components/profesor/ImportarEstudiantes)
// se encarga de descargar el texto y de recorrer las filas creando cuentas.
import { CLASES_FILOSOFICAS } from '../domain/clases-filosoficas.js';

export const GENEROS_VALIDOS = ['femenino', 'masculino', 'no-binario'];
export const CLASES_VALIDAS = CLASES_FILOSOFICAS.map((c) => c.id); // ['C1'..'C5']

export const COLUMNAS = ['nombreSocial', 'nombreLegal', 'genero', 'clase'];

// Texto de la plantilla que descarga el docente. Las lineas que empiezan con
// '#' son ayuda y el parser las ignora, asi que puede rellenar directamente
// bajo la cabecera.
export function generarPlantillaCSV() {
    const clases = CLASES_FILOSOFICAS.map((c) => c.id + ' ' + c.nombre).join(' | ');
    return [
        '# Plantilla de estudiantes — Filosofo en Formacion',
        '# Rellena una fila por estudiante y guarda el archivo como .csv (UTF-8).',
        '# genero: ' + GENEROS_VALIDOS.join(' | '),
        '# clase:  ' + clases,
        '# El nombre legal es opcional: si lo dejas vacio se usa el nombre social.',
        COLUMNAS.join(','),
        'Ada,Ada Lovelace,femenino,C1'
    ].join('\n') + '\n';
}

// Divide una linea CSV respetando comillas dobles ("a,b" -> un solo campo) y
// las comillas escapadas ("") dentro de un campo entrecomillado.
function partirLinea(linea) {
    const campos = [];
    let actual = '';
    let entreComillas = false;
    for (let i = 0; i < linea.length; i++) {
        const c = linea[i];
        if (entreComillas) {
            if (c === '"') {
                if (linea[i + 1] === '"') { actual += '"'; i++; }
                else entreComillas = false;
            } else {
                actual += c;
            }
        } else if (c === '"') {
            entreComillas = true;
        } else if (c === ',') {
            campos.push(actual);
            actual = '';
        } else {
            actual += c;
        }
    }
    campos.push(actual);
    return campos.map((s) => s.trim());
}

function normalizarGenero(valor) {
    const v = String(valor || '').trim().toLowerCase().replace(/\s+/g, '-');
    if (v === 'no-binario' || v === 'nobinario') return 'no-binario';
    return GENEROS_VALIDOS.includes(v) ? v : null;
}

function normalizarClase(valor) {
    // Acepta "C1" o "C1 El Analitico" (se queda con el codigo inicial).
    const codigo = String(valor || '').trim().toUpperCase().split(/\s+/)[0];
    return CLASES_VALIDAS.includes(codigo) ? codigo : null;
}

// Parsea el texto de un CSV y devuelve { filas, errores }.
//   filas:   [{ nombreSocial, nombreLegal, genero, clase, linea }]  (validas)
//   errores: [{ linea, mensaje }]
// Ignora lineas en blanco y comentarios ('#'). Tolera cabecera ausente o con
// las columnas en otro orden mientras incluya al menos nombreSocial/genero/clase.
export function parsearCSV(texto) {
    const errores = [];
    const filas = [];
    const lineas = String(texto || '').replace(/^\uFEFF/, '').split(/\r?\n/);

    // Localiza la cabecera (primera linea util); si no es cabecera, asume el
    // orden por defecto de COLUMNAS y trata esa misma linea como dato.
    let indices = null;
    let empiezaDatosEn = 0;
    for (let i = 0; i < lineas.length; i++) {
        const cruda = lineas[i].trim();
        if (!cruda || cruda.startsWith('#')) continue;
        const campos = partirLinea(lineas[i]).map((c) => c.toLowerCase());
        if (campos.includes('nombresocial')) {
            indices = {
                nombreSocial: campos.indexOf('nombresocial'),
                nombreLegal: campos.indexOf('nombrelegal'),
                genero: campos.indexOf('genero'),
                clase: campos.indexOf('clase')
            };
            empiezaDatosEn = i + 1;
        } else {
            indices = { nombreSocial: 0, nombreLegal: 1, genero: 2, clase: 3 };
            empiezaDatosEn = i;
        }
        break;
    }
    if (!indices) return { filas, errores };

    const campoDe = (campos, pos) => (pos >= 0 && pos < campos.length ? campos[pos] : '');

    for (let i = empiezaDatosEn; i < lineas.length; i++) {
        const cruda = lineas[i].trim();
        if (!cruda || cruda.startsWith('#')) continue;
        const campos = partirLinea(lineas[i]);
        const nLinea = i + 1;

        const nombreSocial = campoDe(campos, indices.nombreSocial);
        const nombreLegal = campoDe(campos, indices.nombreLegal);
        const generoRaw = campoDe(campos, indices.genero);
        const claseRaw = campoDe(campos, indices.clase);

        if (!nombreSocial) {
            errores.push({ linea: nLinea, mensaje: 'falta el nombre social' });
            continue;
        }
        const genero = normalizarGenero(generoRaw);
        if (!genero) {
            errores.push({ linea: nLinea, mensaje: '"' + nombreSocial + '": genero invalido (' + GENEROS_VALIDOS.join('/') + ')' });
            continue;
        }
        const clase = normalizarClase(claseRaw);
        if (!clase) {
            errores.push({ linea: nLinea, mensaje: '"' + nombreSocial + '": clase invalida (' + CLASES_VALIDAS.join('/') + ')' });
            continue;
        }
        filas.push({ nombreSocial, nombreLegal: nombreLegal || nombreSocial, genero, clase, linea: nLinea });
    }

    return { filas, errores };
}

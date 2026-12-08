import React from 'react';
import { generarPlantillaCSV, parsearCSV } from '../../services/plantillaEstudiantes.js';

const { useState } = React;

// Descarga un texto como archivo (plantilla CSV / credenciales).
function descargarTexto(nombreArchivo, texto) {
    const blob = new Blob([texto], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = nombreArchivo;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 0);
}

// Escapa un campo para CSV (comillas si trae coma/comilla/salto).
function csvCampo(valor) {
    const s = String(valor == null ? '' : valor);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

// Importa estudiantes desde una plantilla CSV: crea el registro de cada uno
// (onAdd) y su cuenta de Firebase (altaCuentas), y muestra las claves generadas
// para entregarlas. Todo desde la app, sin terminal (ver docs/SEGURIDAD.md).
export const ImportarEstudiantes = ({ onClose, onAdd, altaCuentas, cursoId }) => {
    const [fase, setFase] = useState('cargar'); // cargar | procesando | hecho
    const [filas, setFilas] = useState([]);
    const [errores, setErrores] = useState([]);
    const [nombreArchivo, setNombreArchivo] = useState('');
    const [progreso, setProgreso] = useState(0);
    const [resultados, setResultados] = useState([]);

    const leerArchivo = (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        setNombreArchivo(file.name);
        file.text().then((texto) => {
            const parsed = parsearCSV(texto);
            setFilas(parsed.filas);
            setErrores(parsed.errores);
        }).catch(() => {
            setFilas([]);
            setErrores([{ linea: 0, mensaje: 'No se pudo leer el archivo.' }]);
        });
    };

    const procesar = async () => {
        setFase('procesando');
        const res = [];
        for (let i = 0; i < filas.length; i++) {
            const fila = filas[i];
            setProgreso(i + 1);
            try {
                const nuevo = onAdd({
                    nombre: fila.nombreSocial,
                    nombreSocial: fila.nombreSocial,
                    nombreLegal: fila.nombreLegal,
                    genero: fila.genero,
                    clase: fila.clase
                });
                const r = await altaCuentas.crearCuentaEstudiante({
                    cursoId,
                    studentId: nuevo.id,
                    nombreSocial: fila.nombreSocial
                });
                res.push(r);
            } catch (err) {
                res.push({ estado: 'error', nombreSocial: fila.nombreSocial, error: err && err.message ? err.message : 'error' });
            }
        }
        setResultados(res);
        setFase('hecho');
    };

    const descargarCredenciales = () => {
        const creadas = resultados.filter((r) => r.estado === 'creada');
        const lineas = ['nombreSocial,clave'].concat(
            creadas.map((r) => csvCampo(r.nombreSocial) + ',' + csvCampo(r.clave))
        );
        descargarTexto('credenciales-' + cursoId + '.csv', lineas.join('\n') + '\n');
    };

    const creadas = resultados.filter((r) => r.estado === 'creada');
    const conProblema = resultados.filter((r) => r.estado !== 'creada');

    return (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-3 sm:p-4 overflow-y-auto">
            <div className="panel-pixel-dark p-5 sm:p-6 max-w-lg w-full my-4">
                <h3 className="text-xl font-bold mb-4">Importar estudiantes</h3>

                {fase === 'cargar' && (
                    <>
                        <ol className="text-sm text-arcane list-decimal list-inside space-y-1 mb-4">
                            <li>Descarga la plantilla y rellena una fila por estudiante.</li>
                            <li>Guárdala como <strong>.csv</strong> y vuelve a subirla aquí.</li>
                            <li>Se crean las cuentas y te mostramos las claves para entregar.</li>
                        </ol>
                        <button onClick={() => descargarTexto('plantilla-estudiantes.csv', generarPlantillaCSV())}
                            className="w-full bg-arcane hover:bg-arcane/80 text-white py-2 rounded-none mb-4">
                            Descargar plantilla CSV
                        </button>

                        <label className="block text-sm font-semibold mb-1">Subir plantilla rellenada</label>
                        <input type="file" accept=".csv,text/csv" onChange={leerArchivo}
                            className="input-pixel w-full px-3 py-2 mb-3 text-sm" />

                        {nombreArchivo && (
                            <div className="text-xs text-arcane mb-3">
                                <p className="text-parchment mb-1">
                                    {filas.length} estudiante{filas.length !== 1 ? 's' : ''} válido{filas.length !== 1 ? 's' : ''} en <em>{nombreArchivo}</em>.
                                </p>
                                {errores.length > 0 && (
                                    <div className="bg-ruby/20 border border-ruby text-parchment rounded-none p-2 mt-1 max-h-32 overflow-y-auto">
                                        <p className="font-semibold mb-1">{errores.length} fila(s) con problemas (se omitirán):</p>
                                        <ul className="list-disc list-inside">
                                            {errores.map((er, i) => <li key={i}>Línea {er.linea}: {er.mensaje}</li>)}
                                        </ul>
                                    </div>
                                )}
                            </div>
                        )}

                        <div className="flex gap-2 mt-2">
                            <button onClick={procesar} disabled={filas.length === 0}
                                className="flex-1 bg-emerald hover:bg-emerald/80 disabled:opacity-50 text-white py-2 rounded-none">
                                Crear {filas.length} cuenta{filas.length !== 1 ? 's' : ''}
                            </button>
                            <button onClick={onClose} className="px-6 bg-dungeon-600 hover:bg-stone text-parchment py-2 rounded-none">Cancelar</button>
                        </div>
                    </>
                )}

                {fase === 'procesando' && (
                    <div className="text-center py-8">
                        <p className="text-lg text-parchment mb-2">Creando cuentas…</p>
                        <p className="text-arcane">{progreso} / {filas.length}</p>
                    </div>
                )}

                {fase === 'hecho' && (
                    <>
                        <p className="text-sm text-arcane mb-3">
                            Listo: {creadas.length} cuenta{creadas.length !== 1 ? 's' : ''} creada{creadas.length !== 1 ? 's' : ''}
                            {conProblema.length > 0 && <> · {conProblema.length} con aviso</>}.
                        </p>
                        {creadas.length > 0 && (
                            <>
                                <div className="max-h-56 overflow-y-auto border border-stone-dark rounded-none mb-3">
                                    <table className="w-full text-sm">
                                        <thead className="bg-dungeon-800 text-parchment/90 sticky top-0">
                                            <tr><th className="text-left px-3 py-2">Estudiante</th><th className="text-left px-3 py-2">Clave</th></tr>
                                        </thead>
                                        <tbody>
                                            {creadas.map((r, i) => (
                                                <tr key={i} className="border-t border-stone-dark">
                                                    <td className="px-3 py-1.5 text-parchment">{r.nombreSocial}</td>
                                                    <td className="px-3 py-1.5"><code className="text-emerald select-all">{r.clave}</code></td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                                <button onClick={descargarCredenciales}
                                    className="w-full bg-arcane hover:bg-arcane/80 text-white py-2 rounded-none mb-2">
                                    Descargar credenciales (CSV)
                                </button>
                                <p className="text-gold text-xs mb-3">
                                    ⚠️ Las claves no se vuelven a mostrar. Entrégalas y borra el archivo descargado;
                                    no lo subas al repositorio.
                                </p>
                            </>
                        )}
                        {conProblema.length > 0 && (
                            <div className="bg-gold/10 border border-gold-dark text-parchment text-xs rounded-none p-2 mb-3 max-h-32 overflow-y-auto">
                                <ul className="list-disc list-inside">
                                    {conProblema.map((r, i) => (
                                        <li key={i}>{r.nombreSocial}: {r.estado === 'existia' ? 'ya tenía cuenta (sin clave nueva)' : (r.error || 'error')}</li>
                                    ))}
                                </ul>
                            </div>
                        )}
                        <button onClick={onClose} className="w-full bg-emerald hover:bg-emerald/80 text-white py-2 rounded-none">Listo</button>
                    </>
                )}
            </div>
        </div>
    );
};

import { describe, expect, it } from 'vitest';
import {
    CLASES_VALIDAS,
    GENEROS_VALIDOS,
    generarPlantillaCSV,
    parsearCSV
} from '../src/services/plantillaEstudiantes.js';
import { ALFABETO_CLAVE, generarClave } from '../src/services/clave.js';

describe('plantilla de estudiantes (CSV)', () => {
    it('la plantilla generada se vuelve a parsear sin error (fila de ejemplo valida)', () => {
        const { filas, errores } = parsearCSV(generarPlantillaCSV());
        expect(errores).toEqual([]);
        expect(filas).toHaveLength(1);
        expect(filas[0]).toMatchObject({ nombreSocial: 'Ada', genero: 'femenino', clase: 'C1' });
    });

    it('ignora comentarios y lineas en blanco, y usa el nombre social si falta el legal', () => {
        const csv = [
            '# comentario',
            'nombreSocial,nombreLegal,genero,clase',
            '',
            'Beto,,masculino,C2'
        ].join('\n');
        const { filas, errores } = parsearCSV(csv);
        expect(errores).toEqual([]);
        expect(filas[0]).toMatchObject({ nombreSocial: 'Beto', nombreLegal: 'Beto', genero: 'masculino', clase: 'C2' });
    });

    it('acepta la clase con descripcion ("C3 El Dialectico") y normaliza "no binario"', () => {
        const { filas, errores } = parsearCSV('nombreSocial,nombreLegal,genero,clase\nCari,Cari Luna,No Binario,C3 El Dialectico');
        expect(errores).toEqual([]);
        expect(filas[0]).toMatchObject({ clase: 'C3', genero: 'no-binario' });
    });

    it('respeta campos entrecomillados con comas', () => {
        const { filas } = parsearCSV('nombreSocial,nombreLegal,genero,clase\n"De la O, Juan","Juan, de la O",masculino,C1');
        expect(filas[0].nombreSocial).toBe('De la O, Juan');
        expect(filas[0].nombreLegal).toBe('Juan, de la O');
    });

    it('reporta errores por fila sin abortar el resto', () => {
        const csv = [
            'nombreSocial,nombreLegal,genero,clase',
            ',,femenino,C1',           // falta nombre
            'Eva,,alienigena,C1',      // genero invalido
            'Iris,,femenino,C9',       // clase invalida
            'Zoe,,femenino,C5'         // valida
        ].join('\n');
        const { filas, errores } = parsearCSV(csv);
        expect(filas).toHaveLength(1);
        expect(filas[0].nombreSocial).toBe('Zoe');
        expect(errores).toHaveLength(3);
        expect(errores.map((e) => e.linea)).toEqual([2, 3, 4]);
    });

    it('sin cabecera, asume el orden por defecto de columnas', () => {
        const { filas, errores } = parsearCSV('Nico,Nicolas,masculino,C4');
        expect(errores).toEqual([]);
        expect(filas[0]).toMatchObject({ nombreSocial: 'Nico', nombreLegal: 'Nicolas', genero: 'masculino', clase: 'C4' });
    });

    it('expone las clases validas C1..C5 y los tres generos', () => {
        expect(CLASES_VALIDAS).toEqual(['C1', 'C2', 'C3', 'C4', 'C5']);
        expect(GENEROS_VALIDOS).toContain('no-binario');
    });
});

describe('generarClave', () => {
    it('tiene la longitud pedida y solo usa el alfabeto seguro', () => {
        const clave = generarClave(10);
        expect(clave).toHaveLength(10);
        for (const ch of clave) expect(ALFABETO_CLAVE).toContain(ch);
    });

    it('no contiene caracteres ambiguos (0 O 1 l I)', () => {
        const muestra = Array.from({ length: 50 }, () => generarClave(12)).join('');
        expect(/[0O1lI]/.test(muestra)).toBe(false);
    });

    it('genera claves distintas', () => {
        const a = generarClave();
        const b = generarClave();
        expect(a).not.toBe(b);
    });
});

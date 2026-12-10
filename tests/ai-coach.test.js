/**
 * Tests del resumen para la IA (js/core/ai-coach.js).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { aiCoach, constants } = require('./load-core');

const config = { teamA: 'Brasil', teamB: 'España', pA1: 'Ana', pA2: 'Bea', pB1: 'Carlos', pB2: 'Dani', maxSets: 3, ptsNormal: 21, ptsTiebreak: 15 };

const point = (overrides) => ({
    equipo: 'A',
    jugadorId: 'A1',
    tipoAccion: 'punto',
    actionDetail: 'Ataque',
    coordenadas: { x: 25, y: 95 },
    marcadorMomento: '1-0',
    setNumber: 1,
    matchSecond: 10,
    ...overrides
});

const match = {
    config,
    sets: [{ scoreA: 2, scoreB: 1, timeoutsA: 0, timeoutsB: 0 }],
    matchTimeSeconds: 125,
    points: [
        point({}),
        point({ jugadorId: 'A2', actionDetail: 'Saque', tipoAccion: 'error', coordenadas: { x: 50, y: 110 }, marcadorMomento: '1-1' }),
        point({ tipoAccion: 'timeout', jugadorId: 'Eq.B', equipo: 'B', marcadorMomento: '1-1' }),
        point({ equipo: 'B', jugadorId: 'B1', tipoAccion: 'error', coordenadas: { x: 50, y: 70 }, marcadorMomento: '2-1' })
    ]
};

test('el resumen trae marcador, totales por equipo y jugadores (sin tiempos muertos)', () => {
    const digest = aiCoach.buildMatchDigest(match);
    assert.equal(digest.partido.rallies, 3);
    assert.equal(digest.partido.duracionMin, 2);
    assert.equal(digest.partido.scoutDetallado, true);
    assert.deepEqual(digest.partido.sets, [{ set: 1, marcador: '2-1', ganador: null }]);
    assert.equal(digest.equipos.A.puntosGanados, 2);
    assert.equal(digest.equipos.A.erroresPropios, 1);
    assert.equal(digest.equipos.A.erroresSaque, 1);
    const ana = digest.jugadores.find((p) => p.id === 'A1');
    assert.deepEqual(ana.puntosPorGesto, { Ataque: 1 });
    assert.equal(ana.eficaciaPct, 100);
    assert.deepEqual(digest.jugadores.find((p) => p.id === 'A2').erroresPorGesto, { Saque: 1 });
});

test('zonas de caída: columnas vistas desde quien golpea y errores fuera / en su campo', () => {
    // A juega arriba mirando hacia abajo: x baja es SU derecha
    assert.deepEqual(aiCoach.landingZone({ x: 10, y: 95 }, 'A'), { row: 'fondo', col: 'der' });
    assert.deepEqual(aiCoach.landingZone({ x: 10, y: 5 }, 'B'), { row: 'fondo', col: 'izq' });
    assert.deepEqual(aiCoach.landingZone({ x: 50, y: 55 }, 'A'), { row: 'red', col: 'centro' });
    assert.equal(aiCoach.landingZone({ x: 50, y: 110 }, 'A'), 'fuera');
    assert.equal(aiCoach.landingZone({ x: -5, y: 70 }, 'A'), 'fuera');
    assert.equal(aiCoach.landingZone({ x: 50, y: 70 }, 'B'), 'enSuCampo');

    const { zonasDeCaida } = aiCoach.buildMatchDigest(match);
    assert.equal(zonasDeCaida.A.fondo.der, '1/0', 'cada celda es «puntos/errores»');
    assert.equal(zonasDeCaida.A.fuera, '0/1');
    assert.equal(zonasDeCaida.B.enSuCampo, '0/1');
});

test('un partido del Marcador Vivo (sin jugadores ni coordenadas) no inventa datos', () => {
    const fast = {
        config,
        sets: [{ scoreA: 1, scoreB: 0 }],
        points: [point({ jugadorId: 'Fast_A', actionDetail: 'FastScore', coordenadas: { x: 50, y: 50 } })]
    };
    const digest = aiCoach.buildMatchDigest(fast);
    assert.equal(digest.partido.scoutDetallado, false);
    assert.deepEqual(digest.jugadores, []);
    assert.equal(digest.equipos.A.puntosGanados, 1);
    assert.equal(digest.equipos.A.puntosDirectos, 0);
    assert.equal(digest.zonasDeCaida.A.red.centro, '0/0');
});

test('el enlace lleva el prompt en ?q= y, si es demasiado largo, abre la IA sin texto', () => {
    const short = aiCoach.buildAssistantUrl('Hola & adiós #1');
    assert.equal(short.prefilled, true);
    assert.equal(short.url, `${constants.AI_ASSISTANT.url}?q=${encodeURIComponent('Hola & adiós #1')}`);

    const long = aiCoach.buildAssistantUrl('x'.repeat(constants.AI_ASSISTANT.maxUrlLength));
    assert.deepEqual(long, { url: constants.AI_ASSISTANT.url, prefilled: false });
});

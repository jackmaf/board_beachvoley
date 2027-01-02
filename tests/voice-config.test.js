/**
 * Tests de core/voice-config.js: frase en lenguaje natural → campos del formulario de Config.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { voiceConfig } = require('./load-core');

const read = (text, options = {}) => voiceConfig.parse(text, { modality: 'beach-2', ...options });
const codes = (result) => result.warnings.map((w) => w.code);

test('la frase completa, como sale del dictado (sin comas ni mayúsculas)', () => {
    const result = read(
        'el equipo a es tiburones el jugador 1 es ana garcía el jugador 2 es lucía el equipo b es delfines ' +
            'el jugador 1 es juan el jugador 2 es sara a 21 puntos por set 3 sets el mejor de 2'
    );
    assert.equal(result.teamA, 'Tiburones');
    assert.equal(result.teamB, 'Delfines');
    assert.deepEqual(result.players, { A1: 'Ana García', A2: 'Lucía', B1: 'Juan', B2: 'Sara' });
    assert.equal(result.ptsNormal, 21);
    assert.equal(result.maxSets, 3);
    // «el mejor de 2» es «gana quien gane 2 sets»: se explica
    assert.deepEqual(result.notes, [{ code: 'setsFromWins', params: { wins: 2, sets: 3 } }]);
    assert.deepEqual(result.warnings, []);
    assert.equal(result.empty, false);
});

test('otras formas de nombrar equipos y jugadores', () => {
    const versus = read('Tiburones con Ana y Lucía contra Delfines con Juan y Sara');
    assert.equal(versus.teamA, 'Tiburones');
    assert.equal(versus.teamB, 'Delfines');
    assert.deepEqual(versus.players, { A1: 'Ana', A2: 'Lucía', B1: 'Juan', B2: 'Sara' });

    const between = read('Partido entre Brasil y España');
    assert.deepEqual([between.teamA, between.teamB], ['Brasil', 'España']);

    const commas = read('el equipo A es Tiburones, Ana y Lucía; el equipo B es Delfines, Juan y Sara.');
    assert.deepEqual(commas.players, { A1: 'Ana', A2: 'Lucía', B1: 'Juan', B2: 'Sara' });

    const ids = read('A1 es Ana, A2 Lucía, b1 Juan, B 2 Sara');
    assert.deepEqual(ids.players, { A1: 'Ana', A2: 'Lucía', B1: 'Juan', B2: 'Sara' });

    // Sin decir el equipo: «jugador 1» repetido pasa al B; «jugador 3» en 2×2 es el primero del B
    assert.deepEqual(read('jugador 1 ana jugador 2 lucía jugador 1 juan jugador 2 sara').players, { A1: 'Ana', A2: 'Lucía', B1: 'Juan', B2: 'Sara' });
    assert.deepEqual(read('el jugador 3 es Juan').players, { B1: 'Juan' });

    assert.deepEqual(read('los jugadores del equipo B son Juan y Sara').players, { B1: 'Juan', B2: 'Sara' });
    assert.deepEqual([read('el equipo A es Arena Club y el B es Playa Blanca').teamB], ['Playa Blanca']);
    assert.equal(read('el equipo local es Tiburones y el otro equipo es Delfines').teamB, 'Delfines');
});

test('lo que no es nombre se queda fuera (relleno, conectores) y se respetan las mayúsculas dichas', () => {
    const result = read('Hola, configura un partido de tiburones contra los Delfines de Cali');
    assert.equal(result.teamA, 'Tiburones');
    assert.equal(result.teamB, 'Los Delfines de Cali'); // la primera palabra en minúscula se capitaliza
    assert.deepEqual(result.warnings, []);
    assert.equal(read('equipo a tiburones y equipo b delfines').teamA, 'Tiburones');
    assert.ok(read(`equipo a ${'muy largo '.repeat(10)}`).teamA.length <= voiceConfig.MAX_NAME);
});

test('sets y puntos en sus distintas formas', () => {
    const cases = [
        ['al mejor de 3 a 21, el tercero a 15', { maxSets: 3, ptsNormal: 21, ptsTiebreak: 15 }],
        ['a 25 puntos, 5 sets, tie break a 15', { maxSets: 5, ptsNormal: 25, ptsTiebreak: 15 }],
        ['tres sets de 21 y el último de 15', { maxSets: 3, ptsNormal: 21, ptsTiebreak: 15 }],
        ['un solo set a 21', { maxSets: 1, ptsNormal: 21, ptsTiebreak: null }],
        ['el partido es a un set de 15', { maxSets: 1, ptsNormal: 15, ptsTiebreak: null }],
        ['2 de 3 sets, sets a 25', { maxSets: 3, ptsNormal: 25, ptsTiebreak: null }],
        ['al mejor de tres a veintiuno, tie break a quince', { maxSets: 3, ptsNormal: 21, ptsTiebreak: 15 }],
        ['ganan los primeros en llegar a 2 sets', { maxSets: 3, ptsNormal: null, ptsTiebreak: null }],
        ['best of 5 to 25, fifth set to 15', { maxSets: 5, ptsNormal: 25, ptsTiebreak: 15 }],
        ['first to 2 sets, 15 points in the tiebreak', { maxSets: 3, ptsNormal: null, ptsTiebreak: 15 }]
    ];
    cases.forEach(([text, expected]) => {
        const result = read(text);
        assert.deepEqual({ maxSets: result.maxSets, ptsNormal: result.ptsNormal, ptsTiebreak: result.ptsTiebreak }, expected, text);
    });
    // Lo último que se dice manda
    assert.equal(read('a 3 sets, no, mejor a 5 sets').maxSets, 5);
    assert.deepEqual(read('a 3 sets, no, mejor a 5 sets').warnings, []);
});

test('sets o puntos imposibles: aviso y no se tocan', () => {
    const result = read('a 4 sets a 80 puntos');
    assert.equal(result.maxSets, null);
    assert.equal(result.ptsNormal, null);
    assert.deepEqual(codes(result), ['badSets', 'badPoints']);
});

test('quién saca primero: por el equipo, su nombre o el de un jugador', () => {
    const current = { teamA: 'Tiburones', teamB: 'Delfines', players: { A1: 'Ana', B1: 'Juan Pérez' } };
    assert.equal(read('saca primero Delfines', { current }).firstServer, 'B');
    assert.equal(read('el saque es para el equipo A', { current }).firstServer, 'A');
    assert.equal(read('saca el equipo b').firstServer, 'B');
    assert.equal(read('Juan saca primero', { current }).firstServer, 'B');
    assert.equal(read('Dolphins serve first, team A is Sharks, team B is Dolphins').firstServer, 'B');
    // Sin decir quién: el equipo del que se hablaba
    assert.equal(read('el equipo B es Delfines y saca primero').firstServer, 'B');
    // Lo dictado manda sobre el formulario
    assert.equal(read('Pumas contra Leones, saca primero Leones', { current }).firstServer, 'B');

    const unknown = read('saca primero Pumas', { current });
    assert.equal(unknown.firstServer, null);
    assert.deepEqual(unknown.warnings, [{ code: 'unknownServer', params: { text: 'Pumas' } }]);
});

test('aviso de cambio de cancha: con, sin y «cada 7 puntos» no son los puntos del set', () => {
    assert.equal(read('con aviso de cambio de cancha').sideChangeEnabled, true);
    assert.equal(read('avisa el cambio de lado').sideChangeEnabled, true);
    assert.equal(read('quiero que avise cuando haya cambio de cancha').sideChangeEnabled, true);
    assert.equal(read('sin aviso de cambio de cancha').sideChangeEnabled, false);
    assert.equal(read('no avises el cambio de lado').sideChangeEnabled, false);
    assert.equal(read('no side changes').sideChangeEnabled, false);
    assert.equal(read('with side change alerts').sideChangeEnabled, true);

    const every = read('a un set de 15 con cambio de cancha cada 5 puntos');
    assert.equal(every.ptsNormal, 15);
    assert.equal(every.sideChangeEnabled, true);
    // «con» delante de los jugadores no se confunde con el del aviso
    const both = read('Delfines con Juan y Sara con aviso de cambio de cancha');
    assert.deepEqual(both.players, { A1: 'Juan', A2: 'Sara' });
    assert.equal(both.sideChangeEnabled, true);
});

test('modalidad y jugadores por equipo', () => {
    assert.equal(read('cuatro por cuatro').modality, 'beach-4');
    assert.equal(read('vóley playa 3x3').modality, 'beach-3');
    assert.equal(read('dos contra dos en playa').modality, 'beach-2');
    assert.equal(read('voleibol de piso').modality, 'indoor-6');
    assert.equal(read('6 x 6').modality, 'indoor-6');
    // «Playa» o «Arena» en un nombre no cambian la modalidad
    assert.equal(read('el equipo A es Playa Blanca').modality, null);

    // Lista sin comas: si las palabras son justo los huecos, una por jugador
    const four = read('4 por 4, equipo uno Brasil jugadores Ana Lucía Marta y Sofía');
    assert.deepEqual(four.players, { A1: 'Ana', A2: 'Lucía', A3: 'Marta', A4: 'Sofía' });
    assert.deepEqual(read('con Ana García y Lucía').players, { A1: 'Ana García', A2: 'Lucía' });

    // Con la modalidad bloqueada (partido en curso) se cuenta con la del formulario
    const locked = read('4 por 4 con Ana, Lucía, Marta y Sofía', { lockModality: true });
    assert.equal(locked.modality, 'beach-4');
    assert.deepEqual(locked.players, { A1: 'Ana', A2: 'Lucía' });
    assert.deepEqual(locked.warnings, [{ code: 'extraPlayers', params: { team: 'A', size: 2 } }]);

    assert.deepEqual(codes(read('jugador 7 es Pedro')), ['badPlayer']);
});

test('dorsales (piso): del jugador que se acaba de nombrar', () => {
    const list = read('equipo A Leones con Ana dorsal 7, Lucía dorsal 9 y Marta con el dorsal 11', { modality: 'indoor-6' });
    assert.deepEqual(list.players, { A1: 'Ana', A2: 'Lucía', A3: 'Marta' });
    assert.deepEqual(list.jerseys, { A1: '7', A2: '9', A3: '11' });

    const slots = read('jugador 1 es Ana con el dorsal 7 jugador 2 Lucía con la camiseta 12', { modality: 'indoor-6' });
    assert.deepEqual(slots.jerseys, { A1: '7', A2: '12' });
});

test('en inglés, sea cual sea el idioma de la app', () => {
    const result = read(
        'Team A is Sharks with Ana and Lucy, team B is Dolphins with John and Sara, best of 3 to 21, ' +
            'tiebreak to 15, Dolphins serve first, with side change alerts'
    );
    assert.equal(result.teamA, 'Sharks');
    assert.equal(result.teamB, 'Dolphins');
    assert.deepEqual(result.players, { A1: 'Ana', A2: 'Lucy', B1: 'John', B2: 'Sara' });
    assert.deepEqual([result.maxSets, result.ptsNormal, result.ptsTiebreak], [3, 21, 15]);
    assert.equal(result.firstServer, 'B');
    assert.equal(result.sideChangeEnabled, true);
    assert.deepEqual(result.warnings, []);
});

test('lo que no se entiende se avisa; sin nada útil queda vacío', () => {
    assert.equal(read('').empty, true);
    assert.equal(read('hola').empty, true);
    assert.deepEqual(read('hola').warnings, []);
    const odd = read('jugador 1 es Ana, la capitana del equipo');
    assert.equal(odd.players.A1, 'Ana');
    assert.deepEqual(codes(odd), ['ignored']);
});

test('resolveTeamRef: por lado, nombre de equipo o de jugador', () => {
    const parsed = { teamA: 'Tiburones', teamB: 'Delfines Dorados', players: { A1: 'Ana García', B1: 'Juan' } };
    assert.equal(voiceConfig.resolveTeamRef('el equipo b', parsed), 'B');
    assert.equal(voiceConfig.resolveTeamRef('a', parsed), 'A');
    assert.equal(voiceConfig.resolveTeamRef('los delfines', parsed), 'B');
    assert.equal(voiceConfig.resolveTeamRef('dorados', parsed), 'B');
    assert.equal(voiceConfig.resolveTeamRef('ana', parsed), 'A');
    assert.equal(voiceConfig.resolveTeamRef('pumas', parsed), null);
});

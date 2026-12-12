/**
 * Tests de los nombres aleatorios del botón 🎲 (js/core/random-names.js).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomNames } = require('./load-core');

/** Generador determinista: recorre la secuencia dada en bucle. */
const sequence = (...values) => {
    let i = 0;
    return () => values[i++ % values.length];
};

test('un jugador recibe nombre y apellido', () => {
    const name = randomNames.randomPlayerName({ rng: sequence(0.1, 0.3, 0.7) });
    assert.match(name, /^\S+ \S+$/);
});

test('si el compañero tiene un nombre conocido se elige del mismo género', () => {
    for (let i = 0; i < 20; i++) {
        const name = randomNames.randomPlayerName({ partner: 'Lucía Herrera' });
        assert.equal(randomNames.genderOf(name), 'F');
        const male = randomNames.randomPlayerName({ partner: 'mateo' });
        assert.equal(randomNames.genderOf(male), 'M');
    }
});

test('un nombre desconocido no condiciona el género', () => {
    assert.equal(randomNames.genderOf('Xiomara'), null);
    assert.equal(randomNames.genderOf(''), null);
});

test('nunca repite un nombre que ya está en el formulario', () => {
    // El generador siempre propone lo mismo: tiene que acabar numerándolo
    const rng = () => 0;
    const first = randomNames.randomPlayerName({ rng });
    const second = randomNames.randomPlayerName({ rng, exclude: [first.toUpperCase()] });
    assert.notEqual(second.toLowerCase(), first.toLowerCase());
    assert.equal(second, `${first} 2`);
});

test('el nombre de dupla concuerda con el idioma', () => {
    const rng = () => 0;
    assert.equal(randomNames.randomTeamName({ rng, lang: 'es' }), 'Tiburones Dorados');
    assert.equal(randomNames.randomTeamName({ rng, lang: 'en' }), 'Golden Sharks');
    assert.equal(randomNames.randomTeamName({ rng, lang: 'fr' }), 'Tiburones Dorados');
});

test('dos duplas al azar no se llaman igual', () => {
    const a = randomNames.randomTeamName();
    const b = randomNames.randomTeamName({ exclude: [a] });
    assert.notEqual(a, b);
});

test('si se indica género explícito (rama de torneo F/M), manda sobre el compañero', () => {
    for (let i = 0; i < 15; i++) {
        assert.equal(randomNames.genderOf(randomNames.randomPlayerName({ gender: 'F', partner: 'Mateo Rojas' })), 'F');
        assert.equal(randomNames.genderOf(randomNames.randomPlayerName({ gender: 'M', partner: 'Lucía Herrera' })), 'M');
    }
});

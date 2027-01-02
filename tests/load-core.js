/**
 * Carga los módulos puros del núcleo en Node, en el mismo orden que index.html.
 * Cada módulo se cuelga de `globalThis.VP`, igual que en el navegador.
 */
require('../js/core/constants.js');
require('../js/core/modality.js');
require('../js/core/utils.js');
require('../js/core/avatars.js');
require('../js/core/rules.js');
require('../js/core/kotc-engine.js');
require('../js/core/tournament-engine.js');
require('../js/core/prize-engine.js');
require('../js/core/stats-engine.js');
require('../js/core/swipe-scout.js');
require('../js/core/random-names.js');
require('../js/core/board.js');
require('../js/core/plays.js');
require('../js/core/rally-replay.js');
require('../js/core/custom-plays.js');
require('../js/core/ai-coach.js');
require('../js/core/rally-patterns.js');
require('../js/core/ai-plays.js');
require('../js/core/voice-scout.js');
require('../js/core/voice-config.js');

module.exports = globalThis.VP;

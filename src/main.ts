/* Entry point: imports the modules in the original demo's load order, then starts the app. */
import { I18N, $t } from './legacy/i18n';
import { U } from './legacy/util';
import { DATA } from './legacy/data';
import { Engine } from './legacy/engine';
import { Store } from './legacy/store';
import { Charts } from './legacy/charts';
import { Room } from './legacy/room';
import { Cards } from './legacy/cards';
import { Coach } from './legacy/coach';
import { Panel } from './legacy/panel';
import { App, UI } from './legacy/app';
import { Agent } from './agent';
import { getFinancialSnapshot } from './legacy/financial-snapshot';

// For debugging and smoke tests: LM.App.render(), LM.Store.s and so on in the console.
// Kept under LM rather than on window, so a missing import fails instead of being hidden by a global.
Object.assign(window, { LM: { I18N, $t, U, DATA, Engine, Store, Charts, Room, Cards, Coach, Panel, App, UI, Agent, getFinancialSnapshot } });

App.init();
// Ask the server whether a model is on; only then does composer text go to it
Agent.init();

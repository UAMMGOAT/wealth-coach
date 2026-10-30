/* 入口：按原 demo 的加载顺序导入各模块，然后启动。 */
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

// 调试和冒烟测试用：控制台里可以直接用 App.render()、Store.s、I18N.check() 等
Object.assign(window, { I18N, $t, U, DATA, Engine, Store, Charts, Room, Cards, Coach, Panel, App, UI });

App.init();

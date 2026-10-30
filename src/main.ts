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
import { Agent } from './agent';
import { getFinancialSnapshot } from './legacy/financial-snapshot';

// 调试和冒烟测试用：控制台里用 LM.App.render()、LM.Store.s、LM.I18N.check() 等。
// 放在 LM 下面而不是直接挂到 window，漏写的 import 才会报错，不会被全局变量掩盖。
Object.assign(window, { LM: { I18N, $t, U, DATA, Engine, Store, Charts, Room, Cards, Coach, Panel, App, UI, Agent, getFinancialSnapshot } });

App.init();
// 问一下服务端模型开了没有；开了以后输入框的文字才交给模型
Agent.init();

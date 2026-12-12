/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/
// Entry point of the cockpit bundle: exposes `window.ShiloCockpit` to the panel script.
import { Cockpit } from "./cockpit.js";
window.ShiloCockpit = { mount: (header, main, host) => new Cockpit(header, main, host) };
window.dispatchEvent(new Event('shilo-cockpit-ready'));

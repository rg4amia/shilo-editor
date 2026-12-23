/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// HTML of the Shilo side panel (chat, history, configuration). No dependency on `vscode`.
// Security: strict CSP (no eval, no remote content, scripts only with a nonce); all dynamic
// text is inserted with textContent; the webview never receives the API key.

import type { SlashCommand } from './chatOptions';
import { ICONS, iconSvg, shiloGlyphSvg } from './chatIcons.ts';
import { TOKENS_CSS } from './chatTokens.ts';
import { TOOL_META } from './chatToolMeta.ts';

export function buildCsp(cspSource: string, nonce: string): string {
	return [
		`default-src 'none'`,
		`style-src ${cspSource} 'nonce-${nonce}'`,
		`font-src ${cspSource}`,
		// cspSource: the cockpit is loaded as ES modules, whose imports are not covered by the nonce.
		`script-src 'nonce-${nonce}' ${cspSource}`,
		`img-src ${cspSource} data:`,
		`connect-src 'none'`,
		`form-action 'none'`,
	].join('; ');
}

const STYLE = String.raw`
	body { margin: 0; padding: 0; height: 100vh; display: flex; flex-direction: column; font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); color: var(--vscode-foreground); }
	button:focus-visible, textarea:focus-visible, select:focus-visible, input:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: -1px; }
	.view-head { display: flex; align-items: center; gap: var(--shilo-spa<<<<<e-2); min-height: 40px; box-sizing: border-box; padding: var(--shilo-space-2) var(--shilo-space-3); }
	.view-head:has(> h3) { border-bottom: 1px solid var(--shilo-border); }
	.view-head h3 { flex: 1; min-width: 0; margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 1.05em; font-weight: 500; color: var(--vscode-foreground); }
	.view-head .icon-btn { min-width: 28px; height: 28px; border-radius: var(--shilo-radius-md); }
	.view-head .icon-btn .ico { width: 18px; height: 18px; }
	.muted { color: var(--vscode-descriptionForeground); }
	.home { min-height: 100%; display: flex; flex-direction: column; }
	.home .section-title { font-size: 0.85em; padding: 0 6px 4px; }
	.home .watermark { flex: 1; display: flex; align-items: center; justify-content: center; min-height: 120px; }
	.brand-glyph { display: block; color: var(--vscode-foreground); }
	.brand-glyph .glyph-s { stroke-dasharray: 1; stroke-dashoffset: 0; }
	.brand-glyph .glyph-spark { transform-box: fill-box; transform-origin: center; }
	.home .watermark .brand-glyph { width: 48px; height: 48px; opacity: 0.3; }
	.home .watermark .brand-glyph.intro .glyph-s { animation: glyph-draw var(--shilo-dur-draw) var(--shilo-ease-out) both; }
	.home .watermark .brand-glyph.intro .glyph-spark { animation: glyph-spark var(--shilo-dur-fast) var(--shilo-ease-out) var(--shilo-delay-spark) both; }
	.msg.assistant .thinking { position: absolute; left: -2px; top: 2px; width: 18px; height: 18px; color: var(--shilo-accent); animation: glyph-glow var(--shilo-dur-pulse) ease-in-out infinite; }
	.msg.assistant.live:has(> .thinking) { min-height: 1.75em; }
	.msg.assistant.live:has(> .thinking)::before { display: none; }
	.msg.assistant .thinking .glyph-s { animation: glyph-breathe var(--shilo-dur-pulse) ease-in-out infinite; }
	.msg.assistant .thinking .glyph-spark { animation: glyph-pulse var(--shilo-dur-pulse) ease-in-out infinite; }
	@keyframes glyph-draw { 0% { stroke-dashoffset: 1; opacity: 0; } 8% { opacity: 1; } 100% { stroke-dashoffset: 0; } } /* the fade hides the round cap of the empty dash */
	@keyframes glyph-spark { from { opacity: 0; transform: scale(0.4); } }
	@keyframes glyph-pulse { 0%, 100% { opacity: 1; transform: scale(1); } 50% { opacity: 0.6; transform: scale(1.45); } }
	@keyframes glyph-breathe { 0%, 100% { opacity: 0.65; } 50% { opacity: 1; } }
	@keyframes glyph-glow { 0%, 100% { filter: drop-shadow(0 0 1px color-mix(in srgb, var(--shilo-accent) 40%, transparent)); } 50% { filter: drop-shadow(0 0 5px color-mix(in srgb, var(--shilo-accent) 100%, transparent)); } }
	body.vscode-high-contrast .brand-glyph, body.vscode-high-contrast-light .brand-glyph, body.vscode-high-contrast .home .watermark .brand-glyph, body.vscode-high-contrast-light .home .watermark .brand-glyph, body.vscode-high-contrast .msg.assistant .thinking, body.vscode-high-contrast-light .msg.assistant .thinking { color: var(--vscode-foreground); opacity: 1; filter: none; animation: none; }
	@media (prefers-reduced-motion: reduce) { .brand-glyph, .brand-glyph * { animation: none !important; } }
	.session { display: flex; align-items: center; gap: 4px; border-radius: 4px; padding: 0 2px 0 0; }
	.session:hover, .session:focus-within { background: var(--vscode-list-hoverBackground); }
	.session button.open { flex: 1; min-width: 0; display: flex; gap: 8px; align-items: baseline; padding: 5px 6px; text-align: left; background: none; border: none; color: var(--vscode-foreground); cursor: pointer; font: inherit; }
	.session .title { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.session .age { flex: none; color: var(--vscode-descriptionForeground); font-size: 0.9em; }
	.session.current .title { font-weight: 600; }
	.session .pin-mark { flex: none; width: 12px; height: 12px; align-self: center; color: var(--vscode-descriptionForeground); }
	.session .row-action { display: none; }
	.session:hover .row-action, .session:focus-within .row-action { display: inline-block; }
	.session.with-actions:hover .age, .session.with-actions:focus-within .age { display: none; }
	.show-all { align-self: flex-start; margin: 2px 0 0; padding: 4px 6px; background: none; border: none; color: var(--vscode-descriptionForeground); cursor: pointer; font: inherit; font-size: 0.9em; }
	.show-all:hover { color: var(--vscode-foreground); }
	#search { flex: 1; min-width: 0; padding: 4px 6px; border: 1px solid var(--vscode-input-border, var(--vscode-panel-border)); border-radius: 4px; background: var(--vscode-input-background); color: var(--vscode-input-foreground); font: inherit; }
	#env { align-self: flex-start; display: inline-flex; align-items: center; gap: var(--shilo-space-1); max-width: calc(100% - 20px); box-sizing: border-box; margin: 0 10px var(--shilo-space-1); padding: 2px var(--shilo-space-2); border: 1px solid transparent; border-radius: var(--shilo-radius-pill); background: var(--shilo-fill-subtle); color: var(--shilo-fg-muted); font-size: var(--shilo-font-size-xs); white-space: nowrap; overflow: hidden; }
	body.vscode-high-contrast #env, body.vscode-high-contrast-light #env { border-color: var(--shilo-border); }
	#env svg { flex: none; width: 13px; height: 13px; }
	#env .muted { overflow: hidden; text-overflow: ellipsis; }
	section[hidden] { display: none !important; }
	#chat { flex: 1; display: flex; flex-direction: column; min-height: 0; position: relative; }
	#log { flex: 1; overflow-y: auto; padding: 12px 12px 4px; }
	.time { text-align: right; font-size: 0.8em; opacity: 0.6; margin: 0 0 4px; }
	.msg.user { margin: 0 0 var(--shilo-space-4); padding: var(--shilo-space-2) var(--shilo-space-3); border: 1px solid var(--shilo-border); border-radius: var(--shilo-radius-lg); background: var(--shilo-fill-subtle); line-height: 1.5; white-space: pre-wrap; overflow-wrap: break-word; animation: rise var(--shilo-dur-base) var(--shilo-ease-out); }
	.msg.user { position: relative; }
	.msg.user .rewind { position: absolute; top: 4px; right: 4px; opacity: 0; transition: opacity var(--shilo-dur-base) var(--shilo-ease-out); background: var(--shilo-fill-subtle); }
	.msg.user:hover .rewind, .msg.user .rewind:focus-visible { opacity: 1; }
	.msg.user .thumbs { display: flex; gap: 4px; margin-top: 6px; flex-wrap: wrap; }
	.msg.user .thumbs img { max-height: 80px; max-width: 140px; border-radius: 4px; border: 1px solid var(--vscode-panel-border); }
	.msg.assistant { position: relative; padding-left: 18px; margin: 0 0 var(--shilo-space-1); overflow-wrap: break-word; line-height: 1.5; }
	.msg.assistant::before { content: ''; position: absolute; left: 3px; top: 0.62em; width: 6px; height: 6px; border-radius: 50%; background: var(--shilo-fg-muted); opacity: 0.6; }
	.msg.assistant.live::before { left: 2px; top: 0.55em; width: 8px; height: 8px; background: var(--shilo-accent); opacity: 1; box-shadow: 0 0 0 0 color-mix(in srgb, var(--shilo-accent) 60%, transparent); animation: live-dot 1.2s ease-in-out infinite; }
	.msg.assistant.live > div:last-child:not(.codeblock):not(.gap)::after { content: ''; display: inline-block; width: 0.45em; height: 1.05em; margin-left: 2px; vertical-align: text-bottom; background: currentColor; opacity: 0.7; animation: blink 1s steps(1) infinite; }
	.msg.stale { opacity: 0.5; }
	@keyframes pulse { 50% { opacity: 0.3; } }
	@keyframes live-dot { 0%, 100% { transform: scale(0.85); box-shadow: 0 0 0 0 color-mix(in srgb, var(--shilo-accent) 55%, transparent); } 50% { transform: scale(1.1); box-shadow: 0 0 8px 3px color-mix(in srgb, var(--shilo-accent) 55%, transparent); } }
	@keyframes breathe { 0%, 100% { opacity: 0.45; } 50% { opacity: 1; } }
	@keyframes blink { 50% { opacity: 0; } }
	@keyframes spin { to { transform: rotate(360deg); } }
	@keyframes rise { from { opacity: 0; transform: translateY(3px); } }
	@keyframes pop { 0% { opacity: 0; transform: scale(0.4); } 60% { opacity: 1; transform: scale(1.15); } 100% { transform: scale(1); } }
	@keyframes popup-in { from { opacity: 0; transform: translateY(4px); } }
	.static, .static * { animation: none !important; }
	.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
	.ico { display: block; flex: none; width: 16px; height: 16px; }
	.ico.sm { width: 14px; height: 14px; }
	.spin { animation: spin 1s linear infinite; }
	.msg div { white-space: pre-wrap; }
	.msg .gap { height: 0.3em; }
	.msg h3, .msg h4, .msg h5 { margin: var(--shilo-space-4) 0 var(--shilo-space-1); font-weight: 600; line-height: 1.3; }
	.msg h3 { font-size: 1.25em; padding-bottom: 4px; border-bottom: 1px solid var(--shilo-border); }
	.msg h4 { font-size: 1.1em; }
	.msg h5 { font-size: 1em; color: var(--shilo-fg-muted); text-transform: none; }
	.msg h3:first-child, .msg h4:first-child, .msg h5:first-child { margin-top: 0; }
	.msg .lead { margin: var(--shilo-space-3) 0 var(--shilo-space-1); font-weight: 600; }
	.msg .lead:first-child { margin-top: 0; }
	.msg .key { font-weight: 600; }
	.msg .li > .key, .msg .lead { color: var(--vscode-foreground); }
	.msg em { font-style: italic; }
	.msg hr { border: none; border-top: 1px solid var(--shilo-border); margin: var(--shilo-space-3) 0; }
	.msg .quote { margin: var(--shilo-space-2) 0; padding: 2px 0 2px 10px; border-left: 3px solid color-mix(in srgb, var(--shilo-accent) 55%, transparent); color: var(--shilo-fg-muted); }
	.msg .mdlink { color: var(--shilo-link); cursor: pointer; text-decoration: underline; text-decoration-color: color-mix(in srgb, var(--shilo-link) 40%, transparent); text-underline-offset: 2px; }
	.msg .mdlink:hover { text-decoration-color: currentColor; }
	.msg .mdlink:focus-visible { outline: 1px solid var(--shilo-focus); outline-offset: 1px; border-radius: 2px; }
	.msg .tablewrap { margin: var(--shilo-space-2) 0; overflow-x: auto; border: 1px solid var(--shilo-border); border-radius: var(--shilo-radius-md); }
	.msg table { border-collapse: collapse; width: 100%; font-size: var(--shilo-font-size-sm); }
	.msg th, .msg td { padding: 5px 10px; text-align: left; vertical-align: top; white-space: normal; border-bottom: 1px solid var(--shilo-border); }
	.msg th { font-weight: 600; background: var(--shilo-fill-subtle); white-space: nowrap; }
	.msg tr:last-child td { border-bottom: none; }
	.msg td + td, .msg th + th { border-left: 1px solid var(--shilo-border); }
	.msg .li + div:not(.li):not(.gap) { margin-top: var(--shilo-space-2); }
	.msg div:not(.li):not(.gap):not(.lead):not(.codeblock):not(.quote) + .li { margin-top: var(--shilo-space-1); }
	.msg .li + .li { margin-top: 3px; }
	.msg .li > .marker { color: var(--shilo-accent); opacity: 0.8; }
	.msg .li { position: relative; padding-left: 1.3em; }
	.msg .li > .marker { position: absolute; left: 0.25em; top: 0; white-space: nowrap; }
	.msg .li.ordered { padding-left: 1.9em; }
	.msg .li.ordered > .marker { left: 0; min-width: 1.5em; text-align: right; font-variant-numeric: tabular-nums; }
	.codeblock { margin: var(--shilo-space-2) 0; border: 1px solid var(--shilo-border); border-radius: var(--shilo-radius-md); background: var(--vscode-textCodeBlock-background); overflow: hidden; }
	.codeblock .cb-bar { display: flex; align-items: center; gap: 2px; padding: 2px 4px 2px 10px; border-bottom: 1px solid var(--shilo-border); font-size: var(--shilo-font-size-xs); }
	.codeblock .cb-bar .lang { flex: 1; color: var(--shilo-fg-muted); font-family: var(--shilo-font-code); }
	.msg pre { white-space: pre; overflow-x: auto; margin: 0; padding: var(--shilo-space-2) 10px; font-size: 0.92em; line-height: 1.45; }
	.msg code { font-family: var(--shilo-font-code); font-size: 0.88em; padding: 0.06em 0.4em; border: 1px solid color-mix(in srgb, var(--vscode-foreground) 9%, transparent); border-radius: 5px; background: var(--shilo-fill-code); }
	.msg code.link { display: inline-flex; max-width: 100%; box-sizing: border-box; white-space: nowrap; vertical-align: baseline; color: var(--shilo-link); cursor: pointer; }
	.msg code.link .dir { min-width: 0; overflow: hidden; text-overflow: ellipsis; opacity: 0.75; }
	.msg code.link .base { flex: none; }
	.msg code.link:focus-visible { outline: 1px solid var(--shilo-focus); outline-offset: 1px; }
	.msg code.link:hover .base { text-decoration: underline; }
	.msg pre code { padding: 0; border: none; background: none; font-size: inherit; }
	.msg td code, .msg th code { white-space: nowrap; }
	/* Under the answer, never over its last line: the row keeps its height even while hidden. */
	.msg-actions { display: flex; justify-content: flex-end; gap: 2px; margin: -6px 0 var(--shilo-space-3); opacity: 0; transition: opacity var(--shilo-dur-fast) var(--shilo-ease-out); }
	.msg.assistant:hover + .msg-actions, .msg-actions:hover, .msg-actions:focus-within, .msg-actions.latest { opacity: 1; }
	.icon-btn { display: inline-flex; align-items: center; justify-content: center; gap: 4px; min-width: 22px; height: 22px; box-sizing: border-box; padding: 0 4px; border: none; border-radius: var(--shilo-radius-sm); background: none; color: var(--shilo-fg-muted); cursor: pointer; font: inherit; }
	.icon-btn .ico { width: 14px; height: 14px; }
	.icon-btn.done { color: var(--shilo-ok); }
	.icon-btn.done .ico { animation: pop var(--shilo-dur-base) var(--shilo-ease-out); }
	.icon-btn:hover { background: var(--vscode-toolbar-hoverBackground); color: var(--vscode-foreground); }
	.msg.error { display: flex; gap: var(--shilo-space-2); margin: 0 0 var(--shilo-space-3); padding: var(--shilo-space-2) var(--shilo-space-3); border: 1px solid color-mix(in srgb, var(--shilo-error) 40%, transparent); border-radius: var(--shilo-radius-md); background: color-mix(in srgb, var(--shilo-error) 8%, transparent); line-height: 1.5; animation: rise var(--shilo-dur-base) var(--shilo-ease-out); }
	.msg.error .err-ico { width: 14px; height: 14px; margin-top: 0.2em; color: var(--shilo-error); }
	.msg.error .err-body { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; gap: var(--shilo-space-2); overflow-wrap: break-word; }
	body.vscode-high-contrast .msg.error, body.vscode-high-contrast-light .msg.error { border-color: var(--shilo-error); background: none; }
	.empty { margin: 0 0 10px; opacity: 0.7; font-size: 0.9em; white-space: pre-wrap; }
	.empty.compacted { white-space: normal; }
	.empty.compacted summary { cursor: pointer; }
	.compacted-body { margin-top: 6px; max-height: 240px; overflow-y: auto; white-space: pre-wrap; }
	.card { margin: 0 0 var(--shilo-space-3) 18px; padding: var(--shilo-space-2) var(--shilo-space-3); border: 1px solid var(--shilo-border); border-radius: var(--shilo-radius-md); font-size: var(--shilo-font-size-sm); animation: rise var(--shilo-dur-base) var(--shilo-ease-out); }
	.card .title { font-weight: 600; margin-bottom: 4px; }
	.plan-head { display: flex; align-items: center; gap: var(--shilo-space-2); width: 100%; padding: 2px 0; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; border-radius: var(--shilo-radius-sm); }
	.plan-head:hover { background: var(--shilo-fill-hover); }
	.plan-chev { flex: none; width: 14px; height: 14px; color: var(--shilo-fg-muted); transition: transform var(--shilo-dur-fast) var(--shilo-ease-out); transform: rotate(90deg); }
	.plan.collapsed .plan-chev { transform: none; }
	.plan-now { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--shilo-fg-muted); font-size: var(--shilo-font-size-sm); }
	.plan.collapsed .plan-steps { display: none; }
	.plan-head .title { margin: 0; }
	.plan-head .plan-now:empty { display: none; }
	.plan-head:has(.plan-now:empty) .title { flex: 1; }
	.plan-count { color: var(--shilo-fg-muted); font-size: var(--shilo-font-size-xs); font-variant-numeric: tabular-nums; }
	.plan-track { height: 2px; margin: 6px 0; border-radius: 1px; background: var(--shilo-fill-hover); overflow: hidden; }
	.plan-bar { height: 100%; background: var(--shilo-ok); transform-origin: left center; transition: transform var(--shilo-dur-slow) var(--shilo-ease-out); }
	body.vscode-high-contrast .plan-track, body.vscode-high-contrast-light .plan-track { height: 4px; border: 1px solid var(--shilo-border); }
	.plan-steps { list-style: none; margin: 0; padding: 0; }
	.plan .step { display: flex; align-items: flex-start; gap: var(--shilo-space-2); margin: 0 -4px; padding: 2px 4px; border-radius: var(--shilo-radius-sm); line-height: 1.45; }
	.plan .step-mark { flex: none; display: flex; align-items: center; height: 1.45em; color: var(--shilo-fg-muted); }
	.plan .step-mark .ico { width: 14px; height: 14px; }
	.plan .step.completed .step-mark { color: var(--shilo-ok); }
	.plan .step.completed .step-text { opacity: 0.6; }
	.plan .step.in_progress { background: var(--shilo-fill-subtle); }
	.plan .step.in_progress .step-mark { color: var(--shilo-link); }
	.plan .step.in_progress .step-text { font-weight: 500; }
	.plan .step.just-added, .plan.moved { animation: rise var(--shilo-dur-base) var(--shilo-ease-out); }
	.plan.complete .plan-count { color: var(--shilo-ok); }
	.plan.paused .plan-count::after { content: ' · en pause'; }
	/* The live plan stays pinned at the top of the conversation while it scrolls, until its last step is done. */
	#log > .card.plan.pinned { position: sticky; top: -12px; z-index: 4; margin-top: -12px; margin-left: -12px; margin-right: -12px; padding-left: calc(12px + var(--shilo-space-3)); padding-right: calc(12px + var(--shilo-space-3)); border-width: 0 0 1px; border-radius: 0; background: var(--vscode-sideBar-background, var(--vscode-editor-background)); }
	#log > .card.plan.pinned .plan-steps { max-height: 30vh; overflow-y: auto; }
	/* Harness HUD: progress ring with a rotating sheen, drifting aurora, burst on completion. */
	@property --shilo-sweep { syntax: '<angle>'; inherits: false; initial-value: 0deg; }
	.hud { position: relative; isolation: isolate; overflow: hidden; display: flex; align-items: center; gap: var(--shilo-space-4); padding: var(--shilo-space-3) var(--shilo-space-4); border-color: color-mix(in srgb, var(--shilo-glow-2) 35%, var(--shilo-border)); }
	.hud-aurora { position: absolute; inset: -30%; z-index: -1; pointer-events: none; filter: blur(22px); opacity: 0.22; }
	.hud-aurora span { position: absolute; width: 55%; height: 70%; border-radius: 50%; animation: aurora var(--shilo-dur-aurora) ease-in-out infinite alternate; }
	.hud-aurora span:nth-child(1) { left: 0; top: 10%; background: var(--shilo-glow-1); }
	.hud-aurora span:nth-child(2) { right: 0; top: 0; background: var(--shilo-glow-2); animation-delay: calc(var(--shilo-dur-aurora) / -3); }
	.hud-aurora span:nth-child(3) { left: 25%; bottom: 0; background: var(--shilo-glow-3); animation-delay: calc(var(--shilo-dur-aurora) / -1.5); }
	@keyframes aurora { 0% { transform: translate(0, 0) scale(1); } 50% { transform: translate(12%, -8%) scale(1.15); } 100% { transform: translate(-10%, 10%) scale(0.9); } }
	.hud-ring { position: relative; flex: none; width: 64px; height: 64px; }
	.hud-ring > svg { width: 100%; height: 100%; transform: rotate(-90deg); overflow: visible; }
	.hud-ring > svg circle { fill: none; stroke-width: 5; stroke-linecap: round; }
	.hud-ring .track { stroke: var(--shilo-fill-hover); }
	.hud-ring .fill { stroke-dasharray: 100; stroke-dashoffset: 100; filter: drop-shadow(0 0 3px color-mix(in srgb, var(--shilo-glow-2) 70%, transparent)); transition: stroke-dashoffset 900ms var(--shilo-ease-out); }
	.hud-ring .sheen { stroke: color-mix(in srgb, #fff 80%, transparent); stroke-width: 2; stroke-dasharray: 6 94; opacity: 0; transform-origin: 50% 50%; transition: opacity var(--shilo-dur-base) var(--shilo-ease-out); }
	body.busy .hud:not(.complete) .hud-ring .sheen { opacity: 0.55; animation: spin var(--shilo-dur-sweep) linear infinite; }
	.hud-center { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; font-variant-numeric: tabular-nums; }
	.hud-pct { font-size: 1.25em; font-weight: 600; }
	.hud-pct small { font-size: 0.6em; font-weight: 500; opacity: 0.7; }
	.hud-check { position: absolute; width: 26px; height: 26px; color: var(--shilo-ok); opacity: 0; }
	.hud-check path { fill: none; stroke: currentColor; stroke-width: 3; stroke-linecap: round; stroke-linejoin: round; stroke-dasharray: 1; stroke-dashoffset: 1; }
	.hud.complete .hud-pct { opacity: 0; transform: scale(0.6); transition: opacity var(--shilo-dur-base), transform var(--shilo-dur-base) var(--shilo-ease-out); }
	.hud.complete .hud-check { opacity: 1; }
	.hud.complete .hud-check path { animation: hud-draw 500ms var(--shilo-ease-out) 250ms forwards; }
	.hud.complete .hud-ring { animation: hud-pulse 900ms var(--shilo-ease-out); }
	@keyframes hud-draw { to { stroke-dashoffset: 0; } }
	@keyframes hud-pulse { 0% { transform: scale(1); } 35% { transform: scale(1.12); } 100% { transform: scale(1); } }
	.hud-burst { position: absolute; left: 50%; top: 50%; width: 5px; height: 5px; margin: -2.5px; border-radius: 50%; background: var(--c); pointer-events: none; animation: hud-burst 850ms var(--shilo-ease-out) forwards; }
	@keyframes hud-burst { from { opacity: 1; transform: rotate(var(--a)) translateY(0) scale(1); } to { opacity: 0; transform: rotate(var(--a)) translateY(calc(-1 * var(--d))) scale(0.3); } }
	.hud-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
	.hud-title { font-weight: 600; }
	.hud-phases { display: flex; gap: 4px; margin: 0; padding: 0; list-style: none; }
	.hud-phases li { flex: 1; height: 3px; border-radius: 2px; background: var(--shilo-fill-hover); overflow: hidden; }
	.hud-phases li::after { content: ''; display: block; height: 100%; background: linear-gradient(90deg, var(--shilo-glow-1), var(--shilo-glow-2)); transform: scaleX(0); transform-origin: left; transition: transform 600ms var(--shilo-ease-out); }
	.hud-phases li.on::after { transform: scaleX(1); }
	body.busy .hud-phases li.active::after { transform: scaleX(1); animation: breathe var(--shilo-dur-pulse) ease-in-out infinite; }
	.hud-task { color: var(--shilo-fg-muted); font-size: var(--shilo-font-size-sm); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
	.hud-task.swap { animation: rise var(--shilo-dur-slow) var(--shilo-ease-out); }
	/* Composer: a light sweeps around the border while the agent works. */
	#composer::before { content: ''; position: absolute; inset: -1px; z-index: 1; padding: 1px; border-radius: inherit; background: conic-gradient(from var(--shilo-sweep), transparent 0deg, var(--shilo-glow-1) 60deg, var(--shilo-glow-2) 120deg, var(--shilo-glow-3) 170deg, transparent 220deg); mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0); opacity: 0; pointer-events: none; transition: opacity var(--shilo-dur-slow) var(--shilo-ease-out); }
	#composer.busy::before { opacity: 1; animation: sweep var(--shilo-dur-sweep) linear infinite; }
	@keyframes sweep { to { --shilo-sweep: 360deg; } }
	body.vscode-high-contrast .hud-aurora, body.vscode-high-contrast-light .hud-aurora, body.vscode-high-contrast #composer::before, body.vscode-high-contrast-light #composer::before, body.vscode-high-contrast .hud-burst, body.vscode-high-contrast-light .hud-burst { display: none; }
	body.vscode-high-contrast .hud-ring .fill, body.vscode-high-contrast-light .hud-ring .fill { stroke: var(--vscode-foreground); filter: none; }
	@media (prefers-reduced-motion: reduce) { .hud-aurora span, #composer.busy::before, .hud-burst { animation: none !important; } .hud-burst { display: none; } }
	.plan .step.just-done .step-mark .ico { animation: pop var(--shilo-dur-slow) var(--shilo-ease-out); }
	.shot { display: block; box-sizing: border-box; margin: 6px 0 6px 22px; max-width: calc(100% - 22px); max-height: 240px; object-fit: cover; object-position: top; border: 1px solid var(--shilo-border); border-radius: var(--shilo-radius-md); cursor: zoom-in; }
	.shot.big { max-height: none; object-fit: contain; cursor: zoom-out; }
	.followups { display: flex; flex-wrap: wrap; gap: 6px; margin: var(--shilo-space-1) 0 var(--shilo-space-3) 18px; animation: rise var(--shilo-dur-base) var(--shilo-ease-out); }
	.followups button { max-width: 100%; padding: 3px 10px; border: 1px solid color-mix(in srgb, var(--vscode-foreground) 22%, transparent); border-radius: 999px; background: color-mix(in srgb, var(--vscode-foreground) 6%, transparent); color: var(--vscode-foreground); font: inherit; font-size: var(--shilo-font-size-sm); line-height: 1.35; cursor: pointer; text-align: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; transition: background var(--shilo-dur-fast) var(--shilo-ease-out), border-color var(--shilo-dur-fast) var(--shilo-ease-out); }
	.followups button:hover { background: color-mix(in srgb, var(--vscode-foreground) 13%, transparent); border-color: color-mix(in srgb, var(--vscode-foreground) 38%, transparent); }
	.followups button:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: 2px; }
	body.vscode-high-contrast .followups button, body.vscode-high-contrast-light .followups button { border-color: var(--vscode-contrastBorder); background: none; }
	.card .actions { display: flex; gap: 6px; margin-top: 6px; flex-wrap: wrap; }
	.activity { margin: 0 0 var(--shilo-space-1) 18px; padding: 1px; border: 1px solid var(--shilo-border); border-radius: var(--shilo-radius-lg); background: var(--shilo-fill-subtle); transition: border-color var(--shilo-dur-base) var(--shilo-ease-out), background var(--shilo-dur-base) var(--shilo-ease-out); animation: rise var(--shilo-dur-base) var(--shilo-ease-out); }
	.activity.running { border-color: color-mix(in srgb, var(--shilo-link) 45%, var(--shilo-border)); }
	.activity.has-error:not(.running) { border-color: color-mix(in srgb, var(--shilo-error) 45%, var(--shilo-border)); }
	.act-head { display: flex; align-items: center; gap: 6px; width: 100%; box-sizing: border-box; margin: 0; padding: 3px 8px; border: none; border-radius: var(--shilo-radius-md); background: none; color: var(--shilo-fg-muted); font: inherit; font-size: var(--shilo-font-size-sm); text-align: left; cursor: pointer; }
	.act-head:hover { background: var(--shilo-fill-hover); color: var(--vscode-foreground); }
	.act-head .chev { width: 12px; height: 12px; transition: transform var(--shilo-dur-fast) var(--shilo-ease-out); }
	.activity.open > .act-head .chev { transform: rotate(90deg); }
	.act-status { flex: none; display: flex; }
	.act-status .ico { width: 14px; height: 14px; }
	.activity:not(.running):not(.has-error) .act-status { color: var(--shilo-ok); }
	.activity.has-error:not(.running) .act-status, .act-fail { color: var(--shilo-error); }
	.activity.running .act-status { color: var(--shilo-link); }
	.activity.running .act-summary { color: var(--vscode-foreground); }
	.act-summary { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.act-time { flex: none; opacity: 0.7; font-variant-numeric: tabular-nums; }
	.act-body, .act-detail { display: grid; grid-template-rows: 0fr; transition: grid-template-rows var(--shilo-dur-base) var(--shilo-ease-out); }
	.activity.open > .act-body, .act-row.open > .act-detail { grid-template-rows: 1fr; }
	.act-list { min-height: 0; overflow: hidden; margin: 0 8px; padding: 0; list-style: none; }
	.activity.open > .act-body > .act-list { border-top: 1px solid var(--shilo-border); }
	.act-row + .act-row { border-top: 1px dashed color-mix(in srgb, var(--shilo-border) 60%, transparent); }
	.act-row { display: grid; grid-template-columns: minmax(0, 1fr) 24px; align-items: center; animation: rise var(--shilo-dur-base) var(--shilo-ease-out); }
	.act-line { grid-column: 1; display: flex; align-items: center; gap: 8px; min-width: 0; padding: 3px 6px; border: none; border-radius: var(--shilo-radius-sm); background: none; color: var(--vscode-foreground); font: inherit; font-size: var(--shilo-font-size-sm); text-align: left; cursor: pointer; }
	.act-line:hover { background: var(--shilo-fill-hover); }
	.act-line .kind { width: 14px; height: 14px; color: var(--shilo-fg-muted); }
	.act-label { flex: none; color: var(--shilo-fg-muted); }
	.act-target { display: flex; min-width: 0; font-family: var(--shilo-font-code); font-size: 0.92em; white-space: nowrap; }
	.act-target .dir { min-width: 0; overflow: hidden; text-overflow: ellipsis; color: var(--shilo-fg-muted); }
	.act-target .base { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
	.act-target .dir + .base { flex: none; max-width: 75%; }
	.act-why { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--shilo-error); }
	.act-state { flex: none; display: flex; margin-left: auto; padding-left: var(--shilo-space-1); }
	.act-state .ico { width: 12px; height: 12px; }
	.act-row.ok .act-state { color: var(--shilo-ok); opacity: 0.75; }
	.act-row.ko .act-state { color: var(--shilo-error); }
	.act-open { grid-column: 2; grid-row: 1; opacity: 0; transition: opacity var(--shilo-dur-fast) var(--shilo-ease-out); }
	.act-row:hover .act-open, .act-open:focus-visible { opacity: 1; }
	.act-detail { grid-column: 1 / -1; }
	.act-detail-inner { min-height: 0; overflow: hidden; margin-left: 26px; font-size: var(--shilo-font-size-xs); }
	.act-result { padding: 2px 0; color: var(--shilo-fg-muted); }
	.act-detail .row { display: flex; gap: var(--shilo-space-2); margin-bottom: var(--shilo-space-1); padding: var(--shilo-space-1) var(--shilo-space-2); border: 1px solid var(--shilo-border); border-radius: var(--shilo-radius-sm); background: var(--vscode-textCodeBlock-background); font-family: var(--shilo-font-code); }
	.act-detail .tag { flex: none; width: 2.4em; opacity: 0.55; }
	.act-detail .val { flex: 1; min-width: 0; max-height: 220px; overflow-y: auto; white-space: pre-wrap; overflow-wrap: anywhere; }
	#netBanner { margin: 0 10px; padding: 6px 10px; border-radius: 6px; font-size: 0.9em; display: flex; align-items: center; gap: 8px; border: 1px solid var(--nova-warn); color: var(--nova-warn); }
	#netBanner[hidden] { display: none; }
	#netBanner.ok { border-color: var(--nova-accent); color: var(--nova-accent); }
	#netBanner .spacer { flex: 1; }
	#approvalDock { margin: 0 10px 8px; max-height: 60vh; display: flex; flex-direction: column; gap: var(--shilo-space-2); border: 1px solid color-mix(in srgb, var(--nova-warn, var(--shilo-accent)) 60%, var(--shilo-border)); border-radius: var(--shilo-radius-lg); background: var(--vscode-editorWidget-background, var(--vscode-input-background)); padding: var(--shilo-space-3); animation: rise var(--shilo-dur-base) var(--shilo-ease-out); }
	#approvalDock[hidden] { display: none; }
	#approvalDock .approval-head { display: flex; align-items: center; gap: 6px; font-size: var(--shilo-font-size-sm); color: var(--nova-warn, var(--shilo-accent)); text-transform: uppercase; letter-spacing: 0.04em; font-weight: 600; }
	#approvalDock .approval-head .count { margin-left: auto; text-transform: none; letter-spacing: 0; font-weight: 400; color: var(--shilo-fg-muted); }
	#approvalDock .approval-title { font-weight: 600; line-height: 1.4; }
	#approvalDock .approval-detail { margin: 0; min-height: 0; flex: 1 1 auto; overflow: auto; max-height: 32vh; padding: 8px 10px; border-radius: var(--shilo-radius-md); border: 1px solid var(--shilo-border); background: var(--vscode-textCodeBlock-background, var(--vscode-input-background)); font-family: var(--vscode-editor-font-family, monospace); font-size: var(--vscode-editor-font-size, 12px); white-space: pre-wrap; overflow-wrap: anywhere; }
	#approvalDock .actions { display: flex; flex-wrap: wrap; gap: 6px; }
	#approvalDock .approval-keys { font-size: var(--shilo-font-size-sm); color: var(--shilo-fg-muted); }
	.msg.approval-trace { font-size: var(--shilo-font-size-sm); color: var(--shilo-fg-muted); white-space: pre-wrap; overflow-wrap: anywhere; }
	.msg.approval-trace.denied { color: var(--nova-warn, var(--shilo-fg-muted)); }
	#askDock { margin: 0 10px 8px; max-height: 55vh; overflow-y: auto; border: 1px solid color-mix(in srgb, var(--shilo-accent) 45%, var(--shilo-border)); border-radius: var(--shilo-radius-lg); background: var(--vscode-editorWidget-background, var(--vscode-input-background)); padding: var(--shilo-space-3); animation: rise var(--shilo-dur-base) var(--shilo-ease-out); }
	#askDock .qform-head { display: flex; align-items: center; gap: 6px; font-weight: 600; margin-bottom: var(--shilo-space-2); }
	#askDock .qform-head .count { margin-left: auto; font-weight: 400; color: var(--shilo-fg-muted); font-size: var(--shilo-font-size-sm); }
	#askDock fieldset { border: none; margin: 0 0 var(--shilo-space-3); padding: 0; min-width: 0; }
	#askDock legend { padding: 0; margin-bottom: 6px; font-weight: 600; line-height: 1.4; }
	#askDock .qform-opt { display: flex; gap: 8px; align-items: flex-start; padding: 6px 8px; margin-bottom: 4px; border: 1px solid var(--shilo-border); border-radius: var(--shilo-radius-md); cursor: pointer; line-height: 1.4; }
	#askDock .qform-opt:hover { background: var(--vscode-list-hoverBackground); }
	#askDock .qform-opt:has(input:checked) { border-color: var(--shilo-accent); background: color-mix(in srgb, var(--shilo-accent) 10%, transparent); }
	#askDock .qform-opt input { margin: 3px 0 0; flex: none; accent-color: var(--shilo-accent); }
	#askDock .qform-opt .desc { display: block; color: var(--shilo-fg-muted); font-size: var(--shilo-font-size-sm); }
	#askDock .qform-opt .rec { margin-left: 6px; font-size: 0.8em; color: var(--shilo-accent); }
	#askDock .qform-other { width: 100%; box-sizing: border-box; margin-top: 2px; padding: 5px 8px; font: inherit; color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, var(--shilo-border)); border-radius: var(--shilo-radius-md); resize: vertical; min-height: 30px; }
	#askDock .actions { display: flex; gap: 6px; flex-wrap: wrap; }
	#askDock .actions .primary { flex: 1; padding: 6px 10px; font-weight: 600; }
	.msg.qform-summary { font-size: var(--shilo-font-size-sm); }
	#bgDock { margin: 0 10px 6px; font-size: var(--shilo-font-size-sm); }
	#bgDock > * + * { margin-top: 4px; }
	#fgRow, .bg-item { display: flex; align-items: center; gap: 8px; min-width: 0; padding: 4px 8px; border: 1px solid var(--shilo-border); border-radius: var(--shilo-radius-md); background: var(--vscode-editorWidget-background, var(--vscode-input-background)); }
	#fgRow[hidden], #bgToggle[hidden], #bgList[hidden], #bgDock[hidden] { display: none; }
	.bg-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.bg-name small { display: block; color: var(--shilo-fg-muted); font-family: var(--vscode-editor-font-family); overflow: hidden; text-overflow: ellipsis; }
	.bg-time { flex: none; color: var(--shilo-fg-muted); font-variant-numeric: tabular-nums; }
	.bg-btn { flex: none; padding: 2px 8px; border: 1px solid var(--shilo-border); border-radius: var(--shilo-radius-md); background: none; color: var(--vscode-textLink-foreground); font: inherit; cursor: pointer; }
	.bg-btn:hover { background: var(--vscode-toolbar-hoverBackground); }
	.bg-btn:focus-visible, #bgToggle:focus-visible { outline: 1px solid var(--shilo-focus); outline-offset: 1px; }
	#bgToggle { display: inline-flex; align-items: center; gap: 6px; padding: 2px 8px; border: 1px solid var(--shilo-border); border-radius: 12px; background: none; color: var(--vscode-descriptionForeground); font: inherit; cursor: pointer; }
	#bgToggle:hover { color: var(--vscode-foreground); }
	.bg-chev { display: inline-block; transition: transform var(--shilo-dur-fast) var(--shilo-ease-out); }
	#bgToggle[aria-expanded="true"] .bg-chev { transform: rotate(90deg); }
	.bg-dot { flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--shilo-fg-muted); }
	.bg-dot.run { background: var(--shilo-accent); animation: pulse 1.2s ease-in-out infinite; }
	.bg-dot.done { background: var(--vscode-testing-iconPassed, #3fb950); }
	.bg-dot.failed { background: var(--vscode-errorForeground, #f85149); }
	@media (prefers-reduced-motion: reduce) { .bg-dot.run { animation: none; } }
	#composer { position: relative; margin: 0 10px 10px; border: 1px solid var(--vscode-input-border, var(--shilo-border)); border-radius: var(--shilo-radius-lg); background: var(--vscode-input-background); }
	#composer::after { content: ''; position: absolute; inset: -1px; border: 1px solid var(--shilo-focus); border-radius: inherit; box-shadow: 0 0 0 3px var(--shilo-focus-ring); opacity: 0; pointer-events: none; transition: opacity var(--shilo-dur-fast) var(--shilo-ease-out); }
	#composer:focus-within::after { opacity: 1; }
	#composer.dragging { border-style: dashed; border-color: var(--nova-accent); }
	#mode.mode-plan, #mode.mode-spec { color: var(--vscode-textLink-foreground); } #mode.mode-full { color: var(--vscode-editorWarning-foreground, var(--nova-warn)); }
	#input { display: block; width: 100%; box-sizing: border-box; resize: none; min-height: 3.2em; max-height: 220px; padding: 10px 12px 4px; border: none; outline: none; background: none; color: var(--vscode-input-foreground); font: inherit; }
	#bar { display: flex; align-items: center; gap: 4px; padding: 4px 6px 6px; font-size: 0.85em; flex-wrap: wrap; }
	#bar .spacer { flex: 1; }
	#bar select { appearance: none; -webkit-appearance: none; background: none; color: var(--vscode-descriptionForeground); border: none; border-radius: 4px; font: inherit; padding: 2px 4px; cursor: pointer; max-width: 12em; }
	#bar select:hover { background: var(--vscode-toolbar-hoverBackground); color: var(--vscode-foreground); }
	#attach .ico { width: 16px; height: 16px; }
	#bar select option { background: var(--vscode-dropdown-background); color: var(--vscode-dropdown-foreground); }
	#usage { opacity: 0.6; white-space: nowrap; }
	#limit { opacity: 0.75; white-space: nowrap; display: inline-flex; align-items: center; gap: 4px; }
	#limit.is-high { opacity: 1; color: var(--nova-warn); }
	.usage-list { display: flex; flex-direction: column; gap: 6px; margin-top: 6px; }
	.usage-row { display: grid; grid-template-columns: minmax(0, 1fr) 90px auto; gap: 8px; align-items: center; font-size: 0.88em; color: var(--vscode-descriptionForeground); }
	.usage-row .sh-gauge { width: 90px; }
	.chip { display: inline-flex; align-items: center; gap: 4px; max-width: 55%; padding: 2px 8px; border: 1px solid var(--vscode-panel-border); border-radius: 12px; color: var(--vscode-descriptionForeground); background: none; font: inherit; cursor: pointer; }
	.chip span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.chip img { height: 22px; max-width: 40px; border-radius: 3px; object-fit: cover; }
	.chip.off { opacity: 0.5; text-decoration: line-through; }
	#attachments, #skillChips { display: flex; flex-wrap: wrap; gap: 4px; padding: 6px 8px 0; } #attachments:empty, #skillChips:empty { display: none; }
	.chip.skill { color: var(--vscode-foreground); border-color: var(--vscode-focusBorder); }
	.chip.suggest { border-style: dashed; opacity: 0.85; }
	.chip.pending { cursor: default; font-style: italic; animation: pulse 1.2s ease-in-out infinite; }
	.chip.skill .ico, .chip.suggest .ico { width: 12px; height: 12px; flex: none; }
	.hint { opacity: 0.6; padding: 0 12px 6px; font-size: 0.75em; }
	#popup { position: absolute; left: 0; right: 0; bottom: 100%; margin-bottom: var(--shilo-space-1); padding: var(--shilo-space-1); max-height: 240px; overflow-y: auto; background: var(--vscode-editorSuggestWidget-background, var(--vscode-dropdown-background)); border: 1px solid var(--vscode-editorSuggestWidget-border, var(--shilo-border)); border-radius: var(--shilo-radius-md); box-shadow: var(--shilo-shadow-pop); z-index: var(--shilo-z-popup); transform-origin: bottom center; }
	#popup:not([hidden]) { animation: popup-in var(--shilo-dur-fast) var(--shilo-ease-out); }
	#popup[hidden] { display: none; }
	#popup .item { display: flex; align-items: center; gap: var(--shilo-space-2); padding: 3px 6px; border-radius: var(--shilo-radius-sm); cursor: pointer; }
	#popup .item .ico { color: var(--shilo-fg-muted); }
	#popup .item .name { font-family: var(--vscode-editor-font-family); white-space: nowrap; }
	#popup .item .desc { opacity: 0.7; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	#popup .item[aria-selected=true] { background: var(--vscode-editorSuggestWidget-selectedBackground, var(--vscode-list-activeSelectionBackground)); color: var(--vscode-list-activeSelectionForeground); }
	.send-slot { position: relative; flex: none; width: 26px; height: 26px; }
	#send, #cancel { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; padding: 0; border: 1px solid transparent; border-radius: 50%; cursor: pointer; transition: opacity var(--shilo-dur-fast) var(--shilo-ease-out), transform var(--shilo-dur-base) var(--shilo-ease-out); }
	#send .ico, #cancel .ico { width: 14px; height: 14px; }
	#composer.busy #send { opacity: 0; transform: scale(0.6) rotate(90deg); pointer-events: none; }
	#cancel { opacity: 0; transform: scale(0.6) rotate(-90deg); pointer-events: none; }
	#composer.busy #cancel { opacity: 1; transform: none; pointer-events: auto; }
	body.vscode-high-contrast #send, body.vscode-high-contrast #cancel, body.vscode-high-contrast-light #send, body.vscode-high-contrast-light #cancel { border-color: var(--vscode-contrastBorder); }
	#send { background: var(--vscode-button-background); color: var(--vscode-button-foreground); }
	#send:hover:not(:disabled) { background: var(--vscode-button-hoverBackground, var(--vscode-button-background)); }
	#send:disabled { opacity: 0.4; cursor: default; }
	#cancel { background: color-mix(in srgb, var(--vscode-foreground) 16%, transparent); color: var(--vscode-foreground); }
	#cancel:hover { background: color-mix(in srgb, var(--vscode-foreground) 24%, transparent); }
	button.primary, button.secondary { border: none; padding: 4px 10px; cursor: pointer; border-radius: 4px; font: inherit; }
	button.primary { background: var(--vscode-button-background); color: var(--vscode-button-foreground); }
	button.secondary { background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); }
	button.primary:disabled { opacity: 0.5; cursor: default; }
	body.vscode-high-contrast :is(.act-head, .act-line, .icon-btn):hover, body.vscode-high-contrast-light :is(.act-head, .act-line, .icon-btn):hover { outline: 1px dashed var(--vscode-contrastActiveBorder); outline-offset: -1px; }
	body.vscode-high-contrast .msg :not(pre) > code, body.vscode-high-contrast-light .msg :not(pre) > code { border: 1px solid var(--shilo-border); }
	.chip[hidden] { display: none; }
	#config, #history { flex: 1; display: flex; flex-direction: column; min-height: 0; }
	#sessions { flex: 1; overflow-y: auto; padding: 0 8px 8px; }
	#configBody { flex: 1; overflow-y: auto; padding: 0 12px 16px; }
	.ok { color: var(--nova-accent); } .bad { color: var(--nova-warn); }
	.settings-nav { display: flex; gap: 2px; padding: 2px 10px 8px; overflow-x: auto; border-bottom: 1px solid var(--vscode-widget-border, var(--vscode-panel-border)); }
	.settings-nav button { flex: none; padding: 3px 9px; border: none; border-radius: 5px; background: none; color: var(--vscode-descriptionForeground); font: inherit; font-size: 0.92em; cursor: pointer; white-space: nowrap; }
	.settings-nav button:hover { color: var(--vscode-foreground); background: var(--vscode-toolbar-hoverBackground); }
	.settings-nav button[aria-current=true] { color: var(--vscode-foreground); background: var(--vscode-list-inactiveSelectionBackground, var(--vscode-toolbar-hoverBackground)); }
	.settings-group { margin-top: 18px; scroll-margin-top: 8px; }
	.settings-group > h4 { margin: 0 0 6px 2px; font-size: 0.78em; font-weight: 600; letter-spacing: 0.05em; text-transform: uppercase; color: var(--vscode-descriptionForeground); }
	.settings-card { border: 1px solid var(--vscode-widget-border, var(--vscode-panel-border)); border-radius: 8px; background: var(--vscode-editorWidget-background, var(--vscode-input-background)); overflow: hidden; }
	.settings-card > * + * { border-top: 1px solid var(--vscode-widget-border, var(--vscode-panel-border)); }
	.setting-row { display: flex; align-items: center; gap: 10px; padding: 9px 12px; }
	.setting-main { flex: 1; min-width: 0; }
	.setting-title { display: flex; align-items: center; gap: 6px; font-weight: 500; }
	.setting-desc { margin-top: 2px; color: var(--vscode-descriptionForeground); font-size: 0.9em; white-space: pre-wrap; overflow-wrap: anywhere; }
	.setting-desc.bad { color: var(--nova-warn); }
	.setting-meta { margin-top: 2px; font-family: var(--vscode-editor-font-family); font-size: 0.85em; opacity: 0.75; overflow-wrap: anywhere; }
	.setting-row select { flex: none; max-width: 55%; padding: 3px 6px; border: 1px solid var(--vscode-dropdown-border, var(--vscode-panel-border)); border-radius: 4px; background: var(--vscode-dropdown-background); color: var(--vscode-dropdown-foreground); font: inherit; cursor: pointer; }
	.setting-row select:disabled { opacity: 0.6; cursor: default; }
	.setting-row button.secondary, .setting-row button.primary { flex: none; }
	.setting-row.actions { justify-content: flex-end; flex-wrap: wrap; }
	.setting-row.actions #testResult { flex: 1; min-width: 40%; margin: 0; }
	.provider-logo { flex: none; display: flex; align-items: center; justify-content: center; width: 28px; height: 28px; border-radius: 6px; background: var(--vscode-badge-background); color: var(--vscode-badge-foreground); font-weight: 700; font-size: 0.85em; }
	.pill { flex: none; display: inline-flex; align-items: center; gap: 5px; padding: 1px 8px; border: 1px solid currentColor; border-radius: 10px; font-size: 0.82em; white-space: nowrap; color: var(--vscode-descriptionForeground); }
	.pill::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
	.pill.ok { color: var(--nova-accent); } .pill.bad { color: var(--nova-warn); }
	.pill.busy::before { animation: pulse 1s ease-in-out infinite; }
	#providerCards { display: flex; flex-direction: column; gap: 10px; }
	.provider-actions { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
	.provider-key { display: flex; gap: 6px; align-items: center; padding: 0 12px 12px; }
	.provider-key input { flex: 1; min-width: 0; }
	.provider-toggle { display: inline-flex; gap: 5px; align-items: center; font-size: 0.9em; color: var(--vscode-descriptionForeground); }
	details.setting-details > summary { list-style: none; cursor: pointer; }
	details.setting-details > summary::-webkit-details-marker { display: none; }
	details.setting-details > summary::after { content: '›'; flex: none; color: var(--vscode-descriptionForeground); font-size: 1.2em; line-height: 1; transition: transform 0.1s; }
	details.setting-details[open] > summary::after { transform: rotate(90deg); }
	details.setting-details > summary:hover { background: var(--vscode-list-hoverBackground); }
	.cred-form { display: flex; flex-direction: column; gap: 10px; padding: 4px 12px 12px; }
	.cred-row { display: flex; gap: 10px; flex-wrap: wrap; }
	.cred-row > .cred-field { flex: 1 1 140px; min-width: 0; }
	.cred-field { display: flex; flex-direction: column; gap: 3px; }
	.cred-field label { font-size: 0.88em; font-weight: 500; }
	.cred-field input { box-sizing: border-box; width: 100%; padding: 4px 7px; border: 1px solid var(--vscode-input-border, var(--vscode-panel-border)); border-radius: 4px; background: var(--vscode-input-background); color: var(--vscode-input-foreground); font-family: var(--vscode-editor-font-family); font-size: 0.92em; }
	.cred-field input:focus { outline: 1px solid var(--vscode-focusBorder); outline-offset: -1px; }
	.cred-field input::placeholder { color: var(--vscode-input-placeholderForeground); }
	.cred-field.invalid input { border-color: var(--vscode-inputValidation-errorBorder, var(--nova-warn)); }
	.cred-key { display: flex; gap: 4px; }
	.cred-key input { flex: 1; }
	.cred-key .icon-btn[aria-pressed=true] { background: var(--vscode-toolbar-activeBackground, var(--vscode-toolbar-hoverBackground)); }
	.cred-hint { font-size: 0.8em; color: var(--vscode-descriptionForeground); }
	.cred-hint.ok { color: var(--nova-accent); } .cred-hint.bad { color: var(--nova-warn); }
	.cred-actions { display: flex; justify-content: flex-end; gap: 6px; flex-wrap: wrap; }
	#credResult { margin: 0; } #credResult:empty { display: none; }
	#credResult.ok { color: var(--nova-accent); } #credResult.bad { color: var(--nova-warn); }
	.cred-note { margin: 0; color: var(--vscode-descriptionForeground); font-size: 0.82em; line-height: 1.45; }
	.cred-note code { padding: 0 3px; border-radius: 3px; background: var(--vscode-textCodeBlock-background); }
	.var-list { padding: 2px 12px 10px; }
	.var-row { display: flex; justify-content: space-between; gap: 8px; padding: 3px 0; font-family: var(--vscode-editor-font-family); font-size: 0.88em; }
	.var-row span:first-child { overflow: hidden; text-overflow: ellipsis; }
	.var-list p { margin: 8px 0 0; color: var(--vscode-descriptionForeground); font-size: 0.88em; line-height: 1.45; }
	.var-list code { padding: 0 3px; border-radius: 3px; background: var(--vscode-textCodeBlock-background); }
	code { font-family: var(--vscode-editor-font-family); }
`;

const BODY = String.raw`
<template id="glyphTpl">${shiloGlyphSvg('brand-glyph thinking')}</template>
<template id="homeTpl">
	<div class="home" id="empty">
		<div id="recent" hidden>
			<div class="section-title muted">Conversations</div>
			<div id="recentList"></div>
			<button class="show-all" id="showAll" type="button" hidden></button>
		</div>
		<div class="watermark">${shiloGlyphSvg('brand-glyph')}</div>
	</div>
</template>
<section id="chat" aria-label="Conversation">
	<div id="cockpitHeader"></div>
	<div id="cockpitMain" hidden></div>
	<div id="cockpitNotice" hidden></div>
	<div id="log" role="log" aria-live="polite"></div>
	<div id="srStatus" class="sr-only" role="status" aria-live="polite"></div>
	<div id="netBanner" role="status" aria-live="polite" hidden><span id="netText"></span><span class="spacer"></span></div>
	<div id="env"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="3.5" width="11" height="7" rx="1"/><path d="M1 12.5h14"/></svg><span>Travailler en local</span><span class="muted" id="envName"></span></div>
	<div id="approvalDock" role="alertdialog" aria-label="Autorisation requise" hidden></div>
	<div id="askDock" role="form" aria-label="Questions de Shilo" hidden></div>
	<div id="bgDock" aria-label="Tâches de fond" hidden>
		<div id="fgRow" hidden><span class="bg-dot run" aria-hidden="true"></span><span class="bg-name" id="fgName"></span><span class="bg-time" id="fgTime"></span><button type="button" class="bg-btn" id="fgDetach" title="Laisser la commande tourner en tâche de fond : Shilo continue et sera prévenu à la fin">Passer en arrière-plan</button></div>
		<button type="button" id="bgToggle" aria-expanded="false" hidden><span class="bg-dot" id="bgToggleDot" aria-hidden="true"></span><span id="bgCount"></span><span class="bg-chev" aria-hidden="true">›</span></button>
		<div id="bgList" hidden></div>
	</div>
	<div id="composer">
		<div id="popup" role="listbox" aria-label="Suggestions" hidden></div>
		<textarea id="input" role="combobox" aria-autocomplete="list" aria-controls="popup" aria-expanded="false" aria-label="Message pour Shilo" placeholder="Que voulez-vous faire ?  (/ commandes, @ fichiers)"></textarea>
		<div id="attachments" aria-label="Pièces jointes"></div>
		<div id="skillChips" aria-label="Compétences"></div>
		<div id="bar">
			<button class="icon-btn" id="attach" type="button" title="Joindre des fichiers (texte, Word, PDF, Excel, images). Vous pouvez aussi coller une capture (Cmd/Ctrl+V) ou glisser des fichiers en maintenant Maj." aria-label="Joindre des fichiers">${iconSvg('add')}</button>
			<button class="icon-btn" id="skillBtn" type="button" title="Choisir les compétences à appliquer à ce message (ou tapez $nom). Sans choix, Shilo les détecte automatiquement." aria-label="Choisir les compétences">${iconSvg('book')}</button>
			<button class="chip" id="ctxChip" type="button" title="Joindre ou retirer le fichier actif du contexte envoyé à Azure" hidden>${iconSvg('file', 'ico sm')}<span id="ctxLabel"></span>${iconSvg('close', 'ico sm')}</button>
			<select id="mode" title="Niveau d'accès de l'agent (Maj+Tab pour changer)" aria-label="Niveau d'accès">
				<option value="plan">Plan</option>
				<option value="spec">Spec</option>
				<option value="ask">Demander</option>
				<option value="acceptEdits">Modifs auto</option>
				<option value="full">Accès complet</option>
			</select>
			<span class="spacer"></span>
			<span id="usage" title="Taille estimée du contexte envoyé"></span>
			<span id="limit" hidden></span>
			<select id="model" title="Modèle (fournisseur et modèle)" aria-label="Modèle" hidden></select>
			<select id="effort" title="Effort de raisonnement (modèles de raisonnement uniquement)" aria-label="Effort de raisonnement">
				<option value="default">Auto</option>
				<option value="minimal">Minimal</option>
				<option value="low">Faible</option>
				<option value="medium">Moyen</option>
				<option value="high">Élevé</option>
			</select>
			<span class="send-slot">
				<button id="send" type="button" title="Envoyer (Entrée)" aria-label="Envoyer" disabled>${iconSvg('arrow-up')}</button>
				<button id="cancel" type="button" title="Arrêter (Échap)" aria-label="Arrêter" inert>${iconSvg('debug-stop')}</button>
			</span>
		</div>
		<div class="hint">Envoyé à Azure : votre message, l'historique récent et le contexte joint. Jamais les fichiers sensibles (.env, clés).</div>
	</div>
</section>
<section id="history" aria-label="Conversations" hidden>
	<div class="view-head">
		<button class="icon-btn back" type="button" title="Retour à la conversation" aria-label="Retour à la conversation">←</button>
		<h3>Conversations</h3>
	</div>
	<div class="view-head"><input id="search" type="search" placeholder="Rechercher (titre et contenu)" aria-label="Rechercher dans les conversations"></div>
	<div id="sessions" role="list"></div>
</section>
<section id="config" aria-label="Paramètres" hidden>
	<div class="view-head">
		<button class="icon-btn back" type="button" title="Retour à la conversation" aria-label="Retour à la conversation">←</button>
		<h3>Paramètres</h3>
	</div>
	<nav class="settings-nav" id="configNav" aria-label="Sections des paramètres">
		<button type="button" data-target="secModels" aria-current="true">Modèles</button>
		<button type="button" data-target="secProviders">Fournisseurs</button>
		<button type="button" data-target="secTools">Outils</button>
		<button type="button" data-target="secIndex">Indexation</button>
		<button type="button" data-target="secRules">Règles et mémoire</button>
	</nav>
	<div id="configBody">
		<div class="settings-group" id="secModels" role="group" aria-labelledby="hModels">
			<h4 id="hModels">Modèles</h4>
			<div class="settings-card">
				<div class="setting-row">
					<span class="provider-logo" aria-hidden="true">Az</span>
					<div class="setting-main">
						<div class="setting-title">Azure OpenAI</div>
						<div class="setting-desc" id="azureDesc">Vérification…</div>
						<div class="setting-meta" id="azureMeta" hidden></div>
						<div id="azureUsage"></div>
					</div>
					<span class="pill busy" id="azureState" role="status">Vérification</span>
				</div>
				<div class="setting-row">
					<div class="setting-main">
						<div class="setting-title"><label for="cfgModel">Modèle</label></div>
						<div class="setting-desc">Modèle utilisé pour les nouvelles réponses (Azure, Claude ou ChatGPT).</div>
					</div>
					<select id="cfgModel"></select>
				</div>
				<div class="setting-row">
					<div class="setting-main">
						<div class="setting-title"><label for="cfgEffort">Effort de raisonnement</label></div>
						<div class="setting-desc">Modèles de raisonnement uniquement.</div>
					</div>
					<select id="cfgEffort"></select>
				</div>
				<div class="setting-row">
					<div class="setting-main">
						<div class="setting-title"><label for="cfgMode">Niveau d'accès</label></div>
						<div class="setting-desc">Ce que l'agent peut faire sans demander (Maj+Tab dans la saisie).</div>
					</div>
					<select id="cfgMode"></select>
				</div>
				<details class="setting-details" id="varsBox">
					<summary class="setting-row">
						<div class="setting-main">
							<div class="setting-title">Identifiants Azure</div>
							<div class="setting-desc">Saisis ici ou lus dans les variables d'environnement. La clé est gardée dans le trousseau du système et n'est jamais réaffichée.</div>
						</div>
						<span class="pill" id="varsCount"></span>
					</summary>
					<form class="cred-form" id="credForm" autocomplete="off" novalidate>
						<div class="cred-field" data-var="AZURE_OPENAI_URL">
							<label for="credUrl">Point de terminaison</label>
							<input id="credUrl" type="url" spellcheck="false" placeholder="ma-ressource.openai.azure.com">
							<span class="cred-hint"></span>
						</div>
						<div class="cred-field" data-var="AZURE_OPENAI_API_KEY">
							<label for="credKey">Clé API</label>
							<div class="cred-key">
								<input id="credKey" type="password" spellcheck="false" placeholder="Collez la clé de la ressource">
								<button class="icon-btn" id="credKeyShow" type="button" title="Afficher la clé saisie" aria-label="Afficher la clé saisie" aria-pressed="false">👁</button>
							</div>
							<span class="cred-hint"></span>
						</div>
						<div class="cred-row">
							<div class="cred-field" data-var="AZURE_OPENAI_DEPLOYMENT">
								<label for="credDeployment">Déploiement</label>
								<input id="credDeployment" type="text" spellcheck="false" placeholder="gpt-4o">
								<span class="cred-hint"></span>
							</div>
							<div class="cred-field" data-var="AZURE_OPENAI_API_VERSION">
								<label for="credVersion">Version d'API</label>
								<input id="credVersion" type="text" spellcheck="false" placeholder="2024-12-01-preview" list="credVersions">
								<datalist id="credVersions"><option value="2024-12-01-preview"><option value="2025-01-01-preview"><option value="2024-10-21"><option value="v1"></datalist>
								<span class="cred-hint"></span>
							</div>
						</div>
						<p class="setting-desc" id="credResult" aria-live="polite"></p>
						<div class="cred-actions">
							<button class="secondary" id="credClear" type="button" hidden>Effacer les identifiants</button>
							<button class="primary" id="credSave" type="submit">Enregistrer</button>
						</div>
						<p class="cred-note">Un champ laissé vide utilise sa variable d'environnement (<code>AZURE_OPENAI_URL</code>, <code>AZURE_OPENAI_API_KEY</code>, <code>AZURE_OPENAI_DEPLOYMENT</code>, <code>AZURE_OPENAI_API_VERSION</code>). D'autres déploiements peuvent être ajoutés au sélecteur avec le paramètre <code>shilo.deployments</code>.</p>
					</form>
				</details>
				<div class="setting-row actions">
					<p class="setting-desc" id="testResult" aria-live="polite"></p>
					<button class="secondary" id="recheck" type="button">Revérifier</button>
					<button class="primary" id="test" type="button">Tester la connexion</button>
				</div>
			</div>
		</div>
		<div class="settings-group" id="secProviders" role="group" aria-labelledby="hProviders">
			<h4 id="hProviders">Autres fournisseurs</h4>
			<div id="providerCards"></div>
		</div>
		<div class="settings-group" id="secTools" role="group" aria-labelledby="hTools">
			<h4 id="hTools">Outils</h4>
			<div class="settings-card" id="tools" role="list"></div>
		</div>
		<div class="settings-group" id="secIndex" role="group" aria-labelledby="hIndex">
			<h4 id="hIndex">Indexation</h4>
			<div class="settings-card">
				<div class="setting-row">
					<div class="setting-main">
						<div class="setting-title">Index du code</div>
						<div class="setting-desc" id="indexInfo" aria-live="polite">Fichiers du dossier utilisés pour les mentions @ et le contexte.</div>
					</div>
					<button class="secondary" id="reindex" type="button">Réindexer</button>
				</div>
			</div>
		</div>
		<div class="settings-group" id="secRules" role="group" aria-labelledby="hRules">
			<h4 id="hRules">Règles et mémoire</h4>
			<div class="settings-card">
				<div class="setting-row">
					<div class="setting-main">
						<div class="setting-title">Instructions du projet</div>
						<div class="setting-desc">AGENTS.md : règles suivies par l'agent dans ce dossier.</div>
					</div>
					<button class="secondary" id="memory" type="button">Ouvrir</button>
				</div>
				<div class="setting-row">
					<div class="setting-main">
						<div class="setting-title">Mémoire Shilo</div>
						<div class="setting-desc">Faits retenus d'une conversation à l'autre.</div>
					</div>
					<button class="secondary" id="projectMemory" type="button">Ouvrir</button>
				</div>
			</div>
		</div>
	</div>
</section>
`;

const SCRIPT = String.raw`
(function () {
	const vscode = acquireVsCodeApi();
	const $ = (id) => document.getElementById(id);
	const log = $('log'), input = $('input'), send = $('send'), cancel = $('cancel'), popup = $('popup'), composer = $('composer');
	const MODES = ['plan', 'spec', 'ask', 'acceptEdits', 'full'];
	const MAX_GUIDE = 4000;
	const PLACEHOLDER = input.placeholder;
	// ---------- mission cockpit (loaded as a module; events that arrive before it is ready are queued) ----------
	let cockpit = null, cockpitActive = false;
	const cockpitQueue = [];
	/** Earlier exchanges received before the cockpit module was ready. */
	let pendingTurns = null, pendingPlan = null;
	function setCockpitActive(active) {
		cockpitActive = active;
		$('log').hidden = active; $('cockpitMain').hidden = !active;
		if (!active) { $('cockpitNotice').hidden = true; $('cockpitNotice').textContent = ''; }
	}
	/** Notices and errors stay visible during a mission: they move under the cockpit instead of the hidden log. */
	function showInCockpitNotice(el) {
		const box = $('cockpitNotice');
		box.textContent = ''; box.appendChild(el);
		// Always closable, so that a notice never hides the mission for good.
		const close = document.createElement('button');
		close.type = 'button'; close.className = 'icon-btn notice-close'; close.textContent = '×';
		close.title = 'Fermer'; close.setAttribute('aria-label', 'Fermer le message');
		close.addEventListener('click', () => { box.hidden = true; box.textContent = ''; });
		box.appendChild(close); box.hidden = false;
	}
	let cockpitMode = 'ask';
	const cockpitHost = {
		post: (message) => vscode.postMessage(message),
		sendText: (text) => { if (!busy) { input.value = text; resize(); submit(); } },
		onHistory: () => showView('history'),
		onNewMission: () => newChat(),
		onActiveChange: (active) => { if (active !== cockpitActive) { setCockpitActive(active); } },
		renderMarkdown: (el, text) => render(el, text),
	};
	function mountCockpit() {
		if (cockpit || !window.ShiloCockpit) { return; }
		cockpit = window.ShiloCockpit.mount($('cockpitHeader'), $('cockpitMain'), cockpitHost);
		for (const event of cockpitQueue.splice(0)) { cockpit.dispatch(event); }
		if (pendingTurns) { cockpit.setTurns(pendingTurns); pendingTurns = null; }
		if (pendingPlan) { cockpit.setPlan(pendingPlan); pendingPlan = null; }
		cockpit.setMode(cockpitMode);
	}
	mountCockpit();
	window.addEventListener('shilo-cockpit-ready', mountCockpit);
	const MODE_LABELS = { plan: 'Plan', spec: 'Spec', ask: 'Demander', acceptEdits: 'Modifs auto', full: 'Accès complet' };
	const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
	const MAX_DATA_URL = 5000000;
	const saved = vscode.getState() || {};
	const inputHistory = Array.isArray(saved.inputHistory) ? saved.inputHistory.slice(-50) : [];
	let historyPos = inputHistory.length;
	let current = null, raw = '', planEl = null, lastActions = null, lastAssistant = null, hudEl = null, hudCount = 0;
	let ctxAvailable = false, ctxOn = true, busy = false, mode = 'ask';
	let attached = [];
	let skillList = [], pickedSkills = [], noSkills = false, suggestedSkills = [], suggestPending = false, suggestTimer = 0, lastSuggestText = '';
	const toolEls = new Map();
	let resumeBtn = null, bannerTimer = null;
	let activity = null, actSeq = 0, renderQueued = false, stick = true, introPlayed = false;

	// ---------- views (opened from the native view title actions) ----------
	const VIEWS = ['chat', 'history', 'config'];
	function showView(name) {
		if (VIEWS.indexOf(name) < 0) { return; }
		for (const t of VIEWS) { $(t).hidden = t !== name; }
		if (name === 'config') { vscode.postMessage({ type: 'checkConfig' }); }
		if (name === 'history') { $('search').value = ''; vscode.postMessage({ type: 'listSessions' }); $('search').focus(); }
		if (name === 'chat') { input.focus(); }
	}
	for (const back of document.querySelectorAll('.back')) {
		back.addEventListener('click', () => { if (!$('history').hidden && $('search').value) { vscode.postMessage({ type: 'listSessions' }); } showView('chat'); });
	}
	let searchTimer = null;
	$('search').addEventListener('input', () => {
		clearTimeout(searchTimer);
		searchTimer = setTimeout(() => vscode.postMessage({ type: 'listSessions', text: $('search').value.slice(0, 200) }), 150);
	});
	$('search').addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('search').value) { e.preventDefault(); $('search').value = ''; vscode.postMessage({ type: 'listSessions' }); } });

	// ---------- conversation lists (home and history) ----------
	let recentSessions = [], recentTotal = 0;
	function sessionRow(s, withActions) {
		const r = document.createElement('div'); r.className = 'session' + (s.current ? ' current' : '') + (withActions ? ' with-actions' : ''); r.setAttribute('role', 'listitem');
		const open = document.createElement('button'); open.type = 'button'; open.className = 'open'; open.title = String(s.title);
		open.setAttribute('aria-label', String(s.title) + (s.pinned ? ', épinglée' : '') + ', ' + String(s.age));
		const title = document.createElement('span'); title.className = 'title'; title.textContent = String(s.title);
		const age = document.createElement('span'); age.className = 'age'; age.textContent = String(s.age);
		if (s.pinned) { open.appendChild(pinIcon()); }
		open.append(title, age);
		open.addEventListener('click', () => { vscode.postMessage({ type: 'loadSession', text: String(s.id) }); showView('chat'); });
		r.appendChild(open);
		if (withActions) {
			const pin = button(s.pinned ? 'Désépingler' : 'Épingler', s.pinned ? 'Retirer des conversations épinglées' : 'Garder en tête de liste', () => vscode.postMessage({ type: 'pinSession', text: String(s.id), value: !s.pinned }), 'icon-btn row-action');
			const del = button('✕', 'Supprimer la conversation', () => vscode.postMessage({ type: 'deleteSession', text: String(s.id) }), 'icon-btn row-action');
			del.setAttribute('aria-label', 'Supprimer « ' + String(s.title) + ' »');
			r.append(pin, del);
		}
		return r;
	}
	function pinIcon() {
		const ns = 'http://www.w3.org/2000/svg';
		const svg = document.createElementNS(ns, 'svg'); svg.setAttribute('viewBox', '0 0 16 16'); svg.setAttribute('class', 'pin-mark'); svg.setAttribute('aria-hidden', 'true');
		const path = document.createElementNS(ns, 'path'); path.setAttribute('fill', 'currentColor');
		path.setAttribute('d', 'M10.2 1.3l4.5 4.5-1.4.4-2.6 2.6.4 3.4-1.4 1.4-2.9-2.9-3.9 3.9-.9-.9 3.9-3.9-2.9-2.9 1.4-1.4 3.4.4 2.6-2.6z');
		svg.appendChild(path); return svg;
	}
	function renderRecent() {
		const box = $('recent');
		if (!box) { return; }
		const list = $('recentList'); list.textContent = '';
		box.hidden = recentSessions.length === 0;
		for (const s of recentSessions.slice(0, 3)) { list.appendChild(sessionRow(s, false)); }
		const all = $('showAll');
		all.hidden = recentTotal <= 3;
		all.textContent = 'Afficher tout (' + recentTotal + ')';
	}

	// ---------- icons (codicons inlined from chatIcons.ts) ----------
	const ICONS = window.SHILO_ICONS || {};
	const TOOLS = window.SHILO_TOOLS || {};
	const SVG_NS = 'http://www.w3.org/2000/svg';
	function icon(name, cls) {
		const svg = document.createElementNS(SVG_NS, 'svg');
		svg.setAttribute('viewBox', '0 0 16 16'); svg.setAttribute('fill', 'currentColor'); svg.setAttribute('aria-hidden', 'true');
		svg.setAttribute('class', 'ico' + (cls ? ' ' + cls : ''));
		const glyph = ICONS[name];
		if (glyph) {
			const p = document.createElementNS(SVG_NS, 'path'); p.setAttribute('d', glyph.d);
			if (glyph.evenOdd) { p.setAttribute('fill-rule', 'evenodd'); p.setAttribute('clip-rule', 'evenodd'); }
			svg.appendChild(p);
		}
		return svg;
	}
	function replaceIcon(parent, name, cls) { const old = parent.querySelector('svg.ico'); const next = icon(name, cls); if (old) { old.replaceWith(next); } else { parent.prepend(next); } }

	// ---------- markdown (safe, DOM nodes only) ----------
	const PATH_RE = /^(?:\.\/)?(?<path>[\w@.\-]+(?:\/[\w@.\-]+)*\.[A-Za-z0-9]{1,8})(?::(?<line>\d+)(?:[-:]\d+)?)?$/;
	const LIST_RE = /^(?<indent>\s*)(?:(?<bullet>[-*•])|(?<num>\d{1,3})[.)])\s+(?<body>.*)$/;
	/** Splits a path into a dimmed directory (ellipsized first) and a basename that always stays visible. */
	function appendPath(parent, text) {
		const cut = text.lastIndexOf('/');
		if (cut > 0) { const dir = document.createElement('span'); dir.className = 'dir'; dir.textContent = text.slice(0, cut + 1); parent.appendChild(dir); }
		const base = document.createElement('span'); base.className = 'base'; base.textContent = cut > 0 ? text.slice(cut + 1) : text; parent.appendChild(base);
	}
	function pathLink(text, path, line) {
		const c = document.createElement('code'); c.className = 'link'; c.title = 'Ouvrir ' + text;
		c.setAttribute('role', 'link'); c.tabIndex = 0;
		appendPath(c, text);
		const open = () => vscode.postMessage({ type: 'openFile', path, line });
		c.addEventListener('click', open);
		c.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
		return c;
	}
	function inline(parent, text) {
		text.split(/(\x60[^\x60]+\x60|[*][*][^*]+[*][*]|\[[^\]\n]+\]\(https?:\/\/[^)\s]+\)|(?<![*\w])[*][^*\n]+[*](?![*\w]))/).forEach((seg) => {
			if (seg.length > 2 && seg[0] === '\x60') {
				const value = seg.slice(1, -1);
				const m = PATH_RE.exec(value);
				if (m && m.groups) { parent.appendChild(pathLink(value, m.groups.path, m.groups.line ? Number(m.groups.line) : undefined)); return; }
				const c = document.createElement('code'); c.textContent = value; parent.appendChild(c);
			} else if (seg.length > 4 && seg.startsWith('**')) {
				const b = document.createElement('strong'); b.textContent = seg.slice(2, -2); parent.appendChild(b);
			} else if (seg.length > 3 && seg[0] === '[' && /^\[[^\]]+\]\(https?:\/\//.test(seg)) {
				const m = /^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/.exec(seg);
				if (!m) { parent.appendChild(document.createTextNode(seg)); return; }
				const a = document.createElement('span'); a.className = 'mdlink'; a.textContent = m[1]; a.title = m[2]; a.tabIndex = 0; a.setAttribute('role', 'link');
				const open = () => vscode.postMessage({ type: 'openExternal', value: m[2] });
				a.addEventListener('click', open); a.addEventListener('keydown', (e) => { if (e.key === 'Enter') { open(); } });
				parent.appendChild(a);
			} else if (seg.length > 2 && seg[0] === '*' && seg[seg.length - 1] === '*') {
				const em = document.createElement('em'); em.textContent = seg.slice(1, -1); parent.appendChild(em);
			} else if (seg) {
				parent.appendChild(document.createTextNode(seg));
			}
		});
	}
	/** Like inline(), but a leading « Label : » (capitalised, short, no code) is set in semi-bold so answers can be scanned. */
	const KEY_RE = /^\p{Lu}[^:\x60*\n]{1,32}?\s?:(?=\s|$)/u;
	function keyed(parent, text) {
		const m = KEY_RE.exec(text);
		if (!m) { inline(parent, text); return; }
		const key = document.createElement('span'); key.className = 'key'; key.textContent = m[0]; parent.appendChild(key);
		inline(parent, text.slice(m[0].length));
	}
	function tableCells(row) { return row.trim().replace(/^[|]/, '').replace(/[|]$/, '').split('|').map((c) => c.trim()); }
	function buildTable(rows) {
		const wrap = document.createElement('div'); wrap.className = 'tablewrap';
		const table = document.createElement('table');
		rows.forEach((row, r) => {
			const tr = document.createElement('tr');
			tableCells(row).forEach((c) => { const cell = document.createElement(r === 0 ? 'th' : 'td'); inline(cell, c); tr.appendChild(cell); });
			table.appendChild(tr);
		});
		wrap.appendChild(table);
		return wrap;
	}
	function codeBlock(part) {
		const nl = part.indexOf('\n');
		const lang = nl >= 0 ? part.slice(0, nl).trim() : '';
		const body = nl >= 0 ? part.slice(nl + 1) : part;
		const box = document.createElement('div'); box.className = 'codeblock';
		const bar = document.createElement('div'); bar.className = 'cb-bar';
		const l = document.createElement('span'); l.className = 'lang'; l.textContent = lang;
		const copy = iconButton('copy', 'Copier le code', () => { vscode.postMessage({ type: 'copy', text: body }); confirmDone(copy, 'Code copié'); });
		const insert = iconButton('insert', 'Insérer dans l\'éditeur actif (remplace la sélection)', () => { vscode.postMessage({ type: 'insertCode', text: body }); confirmDone(insert, 'Code inséré'); });
		bar.append(l, copy, insert);
		const pre = document.createElement('pre'), code = document.createElement('code');
		code.textContent = body; pre.appendChild(code);
		box.append(bar, pre);
		return box;
	}
	const TABLE_ROW = /^\s*[|].*[|]\s*$/;
	const TABLE_SEP = /^\s*[|]?(\s*:?-{2,}:?\s*[|]?)+\s*$/;
	const BULLETS = ['•', '◦', '▪', '▫', '·'];
	function render(el, text) {
		el.textContent = '';
		text.split('\x60\x60\x60').forEach((part, i) => {
			if (i % 2 === 1) { el.appendChild(codeBlock(part)); return; }
			const lines = part.split('\n');
			for (let n = 0; n < lines.length; n++) {
				const line = lines[n];
				if (TABLE_ROW.test(line) && n + 1 < lines.length && TABLE_SEP.test(lines[n + 1]) && lines[n + 1].indexOf('|') >= 0) {
					const rows = [line]; let k = n + 2;
					while (k < lines.length && TABLE_ROW.test(lines[k])) { rows.push(lines[k]); k++; }
					el.appendChild(buildTable(rows)); n = k - 1; continue;
				}
				if (/^\s*([-*_])\1{2,}\s*$/.test(line)) { el.appendChild(document.createElement('hr')); continue; }
				const heading = /^(#{1,6}) (.*)$/.exec(line);
				if (heading) {
					const h = document.createElement(heading[1].length === 1 ? 'h3' : heading[1].length === 2 ? 'h4' : 'h5');
					inline(h, heading[2]); el.appendChild(h); continue;
				}
				const quote = /^>\s?(.*)$/.exec(line);
				if (quote) { const q = document.createElement('div'); q.className = 'quote'; inline(q, quote[1]); el.appendChild(q); continue; }
				const item = LIST_RE.exec(line);
				const row = document.createElement('div');
				if (item && item.groups) {
					// The marker hangs outside the text, so it can never be left alone on a line.
					row.className = 'li' + (item.groups.num ? ' ordered' : '');
					const depth = Math.min(4, Math.floor(item.groups.indent.replace(/\t/g, '  ').length / 2));
					if (depth) { row.style.marginLeft = (depth * 1.2) + 'em'; }
					const marker = document.createElement('span'); marker.className = 'marker';
					marker.textContent = item.groups.num ? item.groups.num + '.' : BULLETS[depth];
					if (!item.groups.num) { marker.setAttribute('aria-hidden', 'true'); }
					row.appendChild(marker);
					keyed(row, item.groups.body);
				} else if (line.trim()) {
					// A short « Label : » line introducing a list becomes a section label.
					const next = lines[n + 1] || '';
					if (line.length <= 60 && /^[^\x60]+\s?:\s*$/.test(line) && LIST_RE.test(next)) { row.className = 'lead'; inline(row, line); }
					else { keyed(row, line); }
				} else {
					row.className = 'gap';
				}
				el.appendChild(row);
			}
		});
	}
	/** Streaming: renders at most once per frame instead of once per token. */
	function queueRender() {
		if (renderQueued) { return; }
		renderQueued = true;
		requestAnimationFrame(flushRender);
	}
	function flushRender() {
		if (!renderQueued) { return; }
		renderQueued = false;
		if (current) { render(current, raw); scrollDown(); }
	}

	// ---------- log helpers ----------
	function button(label, title, onClick, cls) {
		const b = document.createElement('button'); b.type = 'button'; b.className = cls || 'icon-btn'; b.textContent = label; b.title = title;
		b.addEventListener('click', onClick); return b;
	}
	function iconButton(name, label, onClick, cls) {
		const b = document.createElement('button'); b.type = 'button'; b.className = cls || 'icon-btn';
		b.title = label; b.setAttribute('aria-label', label); b.dataset.icon = name;
		b.appendChild(icon(name)); b.addEventListener('click', onClick); return b;
	}
	const doneTimers = new WeakMap();
	/** Shows a check mark on an icon button for 1.5 s after a successful action. */
	function confirmDone(b, label) {
		clearTimeout(doneTimers.get(b));
		replaceIcon(b, 'check'); b.classList.add('done'); b.setAttribute('aria-label', label); announce(label);
		doneTimers.set(b, setTimeout(() => { replaceIcon(b, b.dataset.icon); b.classList.remove('done'); b.setAttribute('aria-label', b.title); }, 1500));
	}
	function announce(text) { const s = $('srStatus'); s.textContent = ''; requestAnimationFrame(() => { s.textContent = text; }); }
	function clearEmpty() { const e = $('empty'); if (e) { e.remove(); } }
	function add(kind, text) {
		clearEmpty();
		const el = document.createElement('div');
		el.className = 'msg ' + kind; el.textContent = text;
		log.appendChild(el); scrollDown();
		return el;
	}
	function addError(text) {
		const el = add('error', '');
		el.appendChild(icon('error', 'err-ico'));
		const body = document.createElement('div'); body.className = 'err-body';
		const t = document.createElement('div'); t.textContent = text;
		body.appendChild(t); el.appendChild(body);
		return body;
	}
	function notice(text, transient) { const el = add('', text); el.className = transient ? 'empty transient' : 'empty'; if (cockpitActive) { showInCockpitNotice(el); } return el; }
	/** Progress notices (« Shilo corrige… », « Shilo continue… ») are removed once the agent stops. */
	function clearTransientNotices() {
		document.querySelectorAll('.empty.transient').forEach((el) => el.remove());
		const box = $('cockpitNotice');
		if (!box.hidden && !box.querySelector('.empty, .msg')) { box.hidden = true; box.textContent = ''; }
	}
	// Autoscroll only while the reader is already at the bottom.
	log.addEventListener('scroll', () => { stick = log.scrollHeight - log.scrollTop - log.clientHeight < 48; }, { passive: true });
	function scrollDown(force) { if (force || stick) { log.scrollTop = log.scrollHeight; stick = true; } }
	function clock() { return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); }
	let lastUser = null;
	/** Adds the button that puts the code (and the conversation) back as they were before this message. */
	function setCheckpoint(el, id) {
		if (!el) { return; }
		const old = el.querySelector('.rewind'); if (old) { old.remove(); }
		if (!id) { return; }
		const b = iconButton('discard', 'Revenir avant ce message (code et/ou conversation)', () => { if (!busy) { vscode.postMessage({ type: 'rewind', id }); } }, 'icon-btn rewind');
		el.appendChild(b);
	}
	function addUser(text, images, checkpoint) {
		clearEmpty();
		const time = document.createElement('div'); time.className = 'time'; time.textContent = clock(); log.appendChild(time);
		const el = add('user', text);
		lastUser = el; setCheckpoint(el, checkpoint);
		if (images && images.length) {
			const thumbs = document.createElement('div'); thumbs.className = 'thumbs';
			for (const src of images) { const img = document.createElement('img'); img.src = src; img.alt = 'Image jointe'; thumbs.appendChild(img); }
			el.appendChild(thumbs);
		}
		scrollDown(true);
	}
	function dropActions() {
		if (!lastActions) { return; }
		lastActions.classList.remove('latest');
		const retry = lastActions.querySelector('.retry'); if (retry) { retry.remove(); }
	}
	function finishAssistant() {
		if (!current) { return; }
		flushRender();
		current.classList.remove('live');
		if (raw) {
			dropActions();
			const bar = document.createElement('div'); bar.className = 'msg-actions latest';
			bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', 'Actions de la réponse');
			const text = raw;
			const copy = iconButton('copy', 'Copier la réponse', () => { vscode.postMessage({ type: 'copy', text }); confirmDone(copy, 'Réponse copiée'); });
			const retry = iconButton('refresh', 'Régénérer (relance le dernier message)', () => {
				if (busy) { return; }
				if (lastAssistant) { lastAssistant.classList.add('stale'); }
				retry.remove(); newAssistant(); setBusy(true);
				vscode.postMessage({ type: 'retry' });
			});
			retry.classList.add('retry');
			bar.append(copy, retry); log.appendChild(bar);
			lastActions = bar; lastAssistant = current;
		}
		current = null;
	}
	function dropEmptyAssistant() { if (current && raw === '') { current.remove(); current = null; } else { finishAssistant(); } }
	/** Shilo glyph whose spark pulses while the agent works and has not written anything yet. */
	function thinkingGlyph() { return $('glyphTpl').content.firstElementChild.cloneNode(true); }
	function newAssistant() { current = add('assistant', ''); current.classList.add('live'); current.appendChild(thinkingGlyph()); raw = ''; }
	function row(tag, value) {
		const r = document.createElement('div'); r.className = 'row';
		const t = document.createElement('span'); t.className = 'tag'; t.textContent = tag;
		const v = document.createElement('span'); v.className = 'val'; v.textContent = value;
		r.append(t, v); return r;
	}

	// ---------- tool activity: consecutive calls share one collapsible block ----------
	function setOpen(container, toggle, region, open) {
		container.classList.toggle('open', open); toggle.setAttribute('aria-expanded', String(open)); region.inert = !open;
	}
	/** Tool name, presentation and human target (file, pattern, command…) of a call. */
	function toolInfo(text, input) {
		const name = text.split(' ')[0];
		const meta = TOOLS[name] || { icon: 'tools', label: name, kind: 'other', target: 'none' };
		let target = '';
		if (input && meta.target !== 'none') {
			try { const args = JSON.parse(input); if (args && typeof args[meta.target] === 'string') { target = args[meta.target]; } }
			catch { /* arguments truncated by the extension: fall back to the summary text */ }
		}
		if (!target) { target = text.slice(name.length + 1); }
		return { name, meta, target: target.replace(/\s+/g, ' ').trim() };
	}
	function shortTarget(info) {
		const t = info.meta.target === 'path' ? info.target.slice(info.target.lastIndexOf('/') + 1) : info.target;
		return t.length > 60 ? t.slice(0, 59) + '…' : t;
	}
	/** True when nothing but the empty live answer follows el in the log. */
	function isTail(el) {
		let next = el.nextElementSibling;
		if (next && next === current && raw === '') { next = next.nextElementSibling; }
		return !next;
	}
	function activityGroup() {
		if (activity && activity.el.isConnected && isTail(activity.el)) { return activity; }
		clearEmpty();
		const id = 'act' + (++actSeq);
		const el = document.createElement('div'); el.className = 'activity';
		const head = document.createElement('button'); head.type = 'button'; head.className = 'act-head';
		head.setAttribute('aria-expanded', 'false'); head.setAttribute('aria-controls', id);
		const status = document.createElement('span'); status.className = 'act-status';
		const summary = document.createElement('span'); summary.className = 'act-summary'; summary.setAttribute('aria-live', 'polite');
		const time = document.createElement('span'); time.className = 'act-time';
		head.append(icon('chevron-right', 'chev'), status, summary, time);
		const body = document.createElement('div'); body.className = 'act-body'; body.id = id; body.inert = true;
		const list = document.createElement('ul'); list.className = 'act-list'; list.setAttribute('aria-label', 'Actions de l\'agent');
		body.appendChild(list);
		el.append(head, body);
		head.addEventListener('click', () => setOpen(el, head, body, !el.classList.contains('open')));
		log.appendChild(el);
		activity = { el, head, status, summary, time, list, items: [], started: Date.now(), ended: 0 };
		return activity;
	}
	function addToolRow(group, info, input) {
		const li = document.createElement('li'); li.className = 'act-row running';
		const detailId = 'act' + (++actSeq);
		const line = document.createElement('button'); line.type = 'button'; line.className = 'act-line';
		line.title = info.meta.label + (info.target ? ' : ' + info.target : '');
		line.appendChild(icon(info.meta.icon, 'kind'));
		const label = document.createElement('span'); label.className = 'act-label'; label.textContent = info.meta.label;
		line.appendChild(label);
		if (info.target) {
			const t = document.createElement('span'); t.className = 'act-target';
			if (info.meta.target === 'path') { appendPath(t, info.target); } else { const s = document.createElement('span'); s.className = 'base'; s.textContent = info.target; t.appendChild(s); }
			line.appendChild(t);
		}
		const state = document.createElement('span'); state.className = 'act-state'; state.appendChild(icon('loading', 'spin'));
		line.appendChild(state);
		const detail = document.createElement('div'); detail.className = 'act-detail'; detail.id = detailId; detail.inert = true;
		const inner = document.createElement('div'); inner.className = 'act-detail-inner';
		if (input) { inner.appendChild(row('IN', input)); }
		detail.appendChild(inner);
		li.append(line, detail);
		if (info.target && info.meta.target === 'path' && (info.meta.kind === 'read' || info.meta.kind === 'edit')) {
			li.appendChild(iconButton('go-to-file', 'Ouvrir ' + info.target, () => vscode.postMessage({ type: 'openFile', path: info.target }), 'icon-btn act-open'));
		}
		const item = { group, li, line, state, inner, info, ok: undefined };
		line.addEventListener('click', () => { if (inner.childElementCount) { setOpen(li, line, detail, !li.classList.contains('open')); } });
		group.list.appendChild(li); group.items.push(item); group.ended = 0;
		return item;
	}
	function finishToolRow(item, ok, label, output, images) {
		item.ok = ok;
		item.li.classList.remove('running'); item.li.classList.add(ok ? 'ok' : 'ko');
		item.state.textContent = ''; item.state.appendChild(icon(ok ? 'check' : 'error'));
		if (label) {
			item.line.title = label;
			const res = document.createElement('div'); res.className = 'act-result'; res.textContent = label; item.inner.prepend(res);
			if (!ok) { const why = document.createElement('span'); why.className = 'act-why'; why.textContent = label; item.line.insertBefore(why, item.state); }
		}
		if (output) { item.inner.appendChild(row('OUT', output)); }
		for (const image of Array.isArray(images) ? images.slice(0, 3) : []) {
			if (typeof image !== 'string' || !/^[A-Za-z0-9+\/=]+$/.test(image)) { continue; }
			const shot = document.createElement('img'); shot.className = 'shot'; shot.alt = 'Capture de la page'; shot.title = 'Cliquer pour agrandir ou réduire'; shot.src = 'data:image/png;base64,' + image;
			shot.addEventListener('click', () => shot.classList.toggle('big'));
			item.li.appendChild(shot);
		}
		if (item.inner.childElementCount) { item.line.setAttribute('aria-expanded', String(item.li.classList.contains('open'))); item.line.setAttribute('aria-controls', item.inner.parentElement.id); }
		updateActivity(item.group);
	}
	const KIND_TEXT = {
		read: (n) => n + (n > 1 ? ' fichiers lus' : ' fichier lu'),
		search: (n) => n + (n > 1 ? ' recherches' : ' recherche'),
		edit: (n) => n + (n > 1 ? ' fichiers modifiés' : ' fichier modifié'),
		command: (n) => n + (n > 1 ? ' commandes' : ' commande'),
		other: (n) => n + (n > 1 ? ' actions' : ' action'),
	};
	function updateActivity(g) {
		const running = g.items.filter((it) => it.ok === undefined);
		const failed = g.items.filter((it) => it.ok === false).length;
		g.el.classList.toggle('running', running.length > 0);
		g.el.classList.toggle('has-error', failed > 0);
		g.status.textContent = '';
		g.status.appendChild(running.length ? icon('loading', 'spin') : icon(failed ? 'error' : 'check'));
		if (running.length) {
			const it = running[running.length - 1];
			g.summary.textContent = it.info.meta.label + (it.info.target ? ' · ' + shortTarget(it.info) : '') + '…';
		} else {
			if (!g.ended) { g.ended = Date.now(); }
			if (g.items.length === 1) {
				const it = g.items[0];
				g.summary.textContent = it.info.meta.label + (it.info.target ? ' · ' + shortTarget(it.info) : '');
			} else {
				const keys = { read: new Set(), search: new Set(), edit: new Set(), command: new Set(), other: new Set() };
				g.items.forEach((it, i) => { (keys[it.info.meta.kind] || keys.other).add(it.info.target || String(i)); });
				g.summary.textContent = ['read', 'search', 'edit', 'command', 'other'].filter((k) => keys[k].size).map((k) => KIND_TEXT[k](keys[k].size)).join(' · ');
			}
			if (failed) { const f = document.createElement('span'); f.className = 'act-fail'; f.textContent = ' · ' + failed + (failed > 1 ? ' échecs' : ' échec'); g.summary.appendChild(f); }
		}
		g.head.title = g.summary.textContent;
		const secs = g.started ? Math.round(((g.ended || Date.now()) - g.started) / 1000) : 0;
		g.time.textContent = secs >= 1 ? secs + ' s' : '';
	}
	/** Calls still running when the turn ends were interrupted. */
	function settleTools() { for (const item of toolEls.values()) { if (item.ok === undefined) { finishToolRow(item, false, 'Interrompu', ''); } } }
	function setBusy(value) {
		busy = value;
		input.placeholder = value && cockpit && cockpit.isRunning ? 'Guider Shilo pendant qu\'il travaille…  (/ commandes, @ fichiers)' : PLACEHOLDER;
		composer.classList.toggle('busy', value); document.body.classList.toggle('busy', value); send.inert = value; cancel.inert = !value;
		if (!value) { settleTools(); pausePlan(); }
		updateSend();
		if (!value) { input.focus(); }
	}

	// ---------- composer ----------
	function submit() {
		const text = input.value.trim();
		if (!text) { return; }
		if (busy) {
			// During a mission, a message guides the agent without stopping it.
			if (cockpit && cockpit.isRunning && text.length <= MAX_GUIDE) {
				remember(text); input.value = ''; resize();
				vscode.postMessage({ type: 'guide', text });
				const ack = document.createElement('div'); ack.className = 'empty'; ack.textContent = 'Message transmis : Shilo en tient compte à la prochaine étape.';
				showInCockpitNotice(ack);
			}
			return;
		}
		closePopup(); clearFollowUps();
		if (runPanelCommand(text)) { remember(text); input.value = ''; resize(); return; }
		remember(text);
		const images = attached.filter((a) => a.preview).map((a) => a.preview);
		const files = attached.filter((a) => !a.preview).map((a) => a.name);
		const skillsSent = pickedSkills.slice(), skillsOff = noSkills;
		const extra = (files.length ? '\n📎 ' + files.join(', ') : '') + (skillsSent.length ? '\n🧩 ' + skillsSent.join(', ') : skillsOff ? '\n🧩 aucune compétence' : '');
		addUser(text + extra, images);
		pickedSkills = []; noSkills = false; suggestedSkills = []; suggestPending = false; lastSuggestText = ''; renderSkills();
		attached = []; renderAttachments();
		input.value = ''; resize();
		dropActions();
		if (resumeBtn) { resumeBtn.remove(); resumeBtn = null; }
		newAssistant(); setBusy(true);
		vscode.postMessage({ type: 'send', text, useContext: ctxOn && ctxAvailable, skills: skillsSent, noSkills: skillsOff });
	}
	function remember(text) {
		if (inputHistory[inputHistory.length - 1] !== text) { inputHistory.push(text); }
		while (inputHistory.length > 50) { inputHistory.shift(); }
		historyPos = inputHistory.length;
		vscode.setState({ inputHistory });
	}
	function resize() { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 220) + 'px'; updateSend(); }
	function resetChat(message) {
		log.textContent = ''; lastUser = null;
		if (message) {
			const e = document.createElement('div'); e.className = 'empty'; e.id = 'empty'; e.textContent = message; log.appendChild(e);
		} else {
			log.appendChild($('homeTpl').content.cloneNode(true));
			if (!introPlayed) { introPlayed = true; log.querySelector('.watermark .brand-glyph').classList.add('intro'); }
			$('showAll').addEventListener('click', () => showView('history'));
			renderRecent();
		}
		if (cockpit) { cockpit.reset(); }
		setCockpitActive(false);
		current = null; raw = ''; planEl = null; hudEl = null; lastActions = null; lastAssistant = null; resumeBtn = null; activity = null; renderQueued = false; stick = true; toolEls.clear(); setBusy(false); banner('');
		$('usage').textContent = '';
	}
	function newChat() { vscode.postMessage({ type: 'newChat' }); resetChat(); showView('chat'); }
	function setMode(value, notify) {
		if (MODES.indexOf(value) < 0) { return; }
		mode = value; $('mode').value = value; $('cfgMode').value = value;
		cockpitMode = value; if (cockpit) { cockpit.setMode(value); }
		$('mode').classList.toggle('mode-plan', value === 'plan');
		$('mode').classList.toggle('mode-spec', value === 'spec');
		$('mode').classList.toggle('mode-full', value === 'full');
		if (notify) { vscode.postMessage({ type: 'setMode', value }); }
	}
	function renderSkills() {
		const box = $('skillChips'); box.textContent = '';
		const chip = (label, title, cls, onClick) => {
			const c = document.createElement('button'); c.className = 'chip ' + cls; c.type = 'button'; c.title = title;
			c.appendChild(icon('book', 'sm'));
			const l = document.createElement('span'); l.textContent = label; c.append(l);
			c.addEventListener('click', onClick); box.appendChild(c);
		};
		if (noSkills) { chip('Aucune compétence ✕', 'Rétablir la détection automatique', 'skill', () => { noSkills = false; renderSkills(); }); }
		for (const name of pickedSkills) { chip(name + ' ✕', 'Retirer la compétence ' + name, 'skill', () => { pickedSkills = pickedSkills.filter((n) => n !== name); renderSkills(); }); }
		if (!noSkills) {
			const rest = suggestedSkills.filter((n) => pickedSkills.indexOf(n) < 0);
			for (const name of rest) {
				const info = skillList.find((s) => s.name === name);
				chip('+ ' + name, (info ? info.description + '\n\n' : '') + 'Suggérée par Shilo d\'après votre message : cliquer pour l\'appliquer', 'suggest', () => { addSkill(name); });
			}
			if (rest.length > 1) { chip('+ Toutes (' + rest.length + ')', 'Appliquer toutes les compétences suggérées', 'suggest', () => { for (const n of rest) { addSkill(n); } }); }
			if (suggestPending) { const w = document.createElement('span'); w.className = 'chip suggest pending'; w.textContent = 'Recherche des compétences…'; box.appendChild(w); }
		}
	}
	function addSkill(name) {
		// A suggestion comes from the extension, which only names known skills: the list may not have arrived yet.
		if (!skillList.some((s) => s.name === name) && suggestedSkills.indexOf(name) < 0) { return; }
		noSkills = false;
		if (pickedSkills.indexOf(name) < 0 && pickedSkills.length < 5) { pickedSkills.push(name); }
		renderSkills();
	}
	function skillItems(query) {
		const q = query.toLowerCase();
		const items = skillList.filter((s) => !q || s.name.indexOf(q) >= 0 || s.description.toLowerCase().indexOf(q) >= 0).map((s) => ({ label: s.name, value: s.name, description: s.description }));
		if (!q) { items.unshift({ label: 'Aucune compétence', value: '__none', description: 'Ne pas appliquer de compétence à ce message' }, { label: 'Automatique', value: '__auto', description: 'Détection selon le message (par défaut)' }); }
		return items;
	}
	function scheduleSuggest() {
		clearTimeout(suggestTimer);
		const text = input.value.trim();
		if (text.length < 12 || text === lastSuggestText || noSkills || text.charAt(0) === '/') { return; }
		// Longer pause than for a local match: each suggestion is a model request.
		suggestTimer = setTimeout(() => { lastSuggestText = text; vscode.postMessage({ type: 'suggestSkills', text }); }, 900);
	}
	function renderAttachments() {
		const box = $('attachments'); box.textContent = '';
		for (const a of attached) {
			const chip = document.createElement('button'); chip.className = 'chip'; chip.type = 'button'; chip.title = 'Retirer ' + a.name;
			if (a.preview) { const img = document.createElement('img'); img.src = a.preview; img.alt = ''; chip.appendChild(img); }
			const label = document.createElement('span'); label.textContent = (a.kind === 'image' ? (a.preview ? '' : '🖼 ') : '📄 ') + a.name;
			chip.append(label, document.createTextNode(' ✕'));
			chip.addEventListener('click', () => vscode.postMessage({ type: 'removeAttachment', text: a.id }));
			box.appendChild(chip);
		}
	}
	function updateChip() {
		const chip = $('ctxChip');
		chip.hidden = !ctxAvailable;
		chip.classList.toggle('off', !ctxOn);
	}

	// ---------- connection loss ----------
	function banner(text, ok) {
		clearTimeout(bannerTimer);
		$('netText').textContent = text;
		$('netBanner').classList.toggle('ok', !!ok);
		$('netBanner').hidden = !text;
		if (ok) { bannerTimer = setTimeout(() => { $('netBanner').hidden = true; }, 4000); }
	}
	function resume() {
		if (busy || !resumeBtn) { return; }
		if (!navigator.onLine) { banner('Toujours hors ligne : reconnectez-vous puis cliquez sur Reprendre.'); return; }
		resumeBtn.closest('.msg').classList.add('stale');
		resumeBtn.remove(); resumeBtn = null; banner('');
		dropActions(); newAssistant(); setBusy(true);
		vscode.postMessage({ type: 'resume' });
	}
	window.addEventListener('offline', () => banner('Hors ligne : la connexion Internet est coupée.' + (busy ? ' Shilo réessaiera automatiquement.' : '')));
	window.addEventListener('online', () => {
		if (resumeBtn && !busy) {
			// The task stopped on a connection loss: resume it by itself, the work already done is kept.
			banner('Connexion Internet rétablie : reprise automatique de la tâche…', true);
			setTimeout(resume, 1500);
			return;
		}
		banner('Connexion Internet rétablie.', true);
	});
	if (!navigator.onLine) { banner('Hors ligne : la connexion Internet est coupée.'); }

	// ---------- slash commands handled in the panel ----------
	const BUILTIN_COMMANDS = window.SHILO_COMMANDS || [];
	// Built-in commands, then the project's and user's custom ones (.shilo/commands/*.md), sent by the extension.
	let COMMANDS = BUILTIN_COMMANDS;
	function runPanelCommand(text) {
		const m = /^\/([a-z0-9-]+)(?:\s+(.*))?$/.exec(text);
		if (!m) { return false; }
		const cmd = COMMANDS.find((c) => c.name === m[1]);
		if (!cmd || cmd.kind !== 'panel') { return false; }
		const arg = (m[2] || '').trim();
		switch (cmd.name) {
			case 'help': {
				const lines = COMMANDS.map((c) => '/' + c.name + ' — ' + c.description);
				lines.push('', '@chemin — joindre un fichier ou dossier (@src/app.ts#L10-40 pour des lignes)', 'Cmd/Ctrl+V — coller une capture d\'écran', 'Maj+glisser — déposer des fichiers', 'Maj+Tab — changer de mode', '↑ / ↓ — messages précédents', 'Échap — arrêter la réponse');
				notice(lines.join('\n'));
				break;
			}
			case 'new': case 'clear': newChat(); break;
			case 'compact': vscode.postMessage({ type: 'compact' }); break;
			case 'history': showView('history'); break;
			case 'undo': vscode.postMessage({ type: 'undo' }); break;
			case 'diff': vscode.postMessage({ type: 'showDiff' }); break;
			case 'map': vscode.postMessage({ type: 'showRepoMap' }); break;
			case 'plan': setMode('plan', true); notice('Mode Plan : Shilo explore et propose un plan sans rien modifier.'); break;
			case 'spec': {
				setMode('spec', true);
				if (arg) { sendMessage('Spec : ' + arg); }
				else { notice('Mode Spec : Shilo écrit exigences, conception puis tâches (.shilo/specs/), vous validez chaque phase, puis il implémente. Décrivez la fonctionnalité, ou /spec <fonctionnalité>.'); }
				break;
			}
			case 'mode': {
				const next = MODES.indexOf(arg) >= 0 ? arg : MODES[(MODES.indexOf(mode) + 1) % MODES.length];
				setMode(next, true); notice('Mode : ' + MODE_LABELS[next]);
				break;
			}
			case 'model': {
				const sel = $('model');
				const picked = arg && Array.from(sel.options).find((o) => o.value === arg || o.value.endsWith(':' + arg));
				if (picked) { sel.value = picked.value; vscode.postMessage({ type: 'setModel', value: picked.value }); notice('Modèle : ' + picked.textContent); }
				else { notice('Modèles disponibles : ' + (Array.from(sel.options).map((o) => o.value).join(', ') || 'aucun') + '. Usage : /model <déploiement>'); }
				break;
			}
			case 'effort': {
				const sel = $('effort');
				if (Array.from(sel.options).some((o) => o.value === arg)) { sel.value = arg; vscode.postMessage({ type: 'setEffort', value: arg }); notice('Effort : ' + arg); }
				else { notice('Usage : /effort default | minimal | low | medium | high'); }
				break;
			}
			case 'memory': vscode.postMessage({ type: 'openMemory', value: arg === 'projet' || arg === 'instructions' ? 'instructions' : 'memory' }); break;
			case 'attach': vscode.postMessage({ type: 'pickAttachments' }); break;
			case 'connexion': vscode.postMessage({ type: 'saveLogin', value: arg }); break;
			case 'navigateur': vscode.postMessage({ type: 'openBrowser', value: arg }); break;
			case 'config': showView('config'); break;
		}
		return true;
	}

	// ---------- autocomplete (/ commands, @ files) ----------
	let popupItems = [], popupIndex = 0, popupKind = '', mentionStart = -1;
	function closePopup() { popup.hidden = true; popupItems = []; popupKind = ''; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); }
	function showPopup(kind, items) {
		popupKind = kind; popupItems = items; popupIndex = 0;
		popup.textContent = '';
		if (!items.length) { closePopup(); return; }
		items.forEach((it, i) => {
			const el = document.createElement('div'); el.className = 'item'; el.id = 'sugg' + i; el.setAttribute('role', 'option');
			el.appendChild(icon(kind === 'slash' ? 'tools' : kind === 'skill' ? 'book' : 'file', 'sm'));
			const n = document.createElement('span'); n.className = 'name'; n.textContent = it.label;
			const d = document.createElement('span'); d.className = 'desc'; d.textContent = it.description || '';
			el.append(n, d);
			el.addEventListener('mousedown', (e) => { e.preventDefault(); popupIndex = i; acceptPopup(); });
			popup.appendChild(el);
		});
		popup.hidden = false; input.setAttribute('aria-expanded', 'true'); highlight();
	}
	function highlight() { Array.from(popup.children).forEach((el, i) => { el.setAttribute('aria-selected', String(i === popupIndex)); if (i === popupIndex) { el.scrollIntoView({ block: 'nearest' }); input.setAttribute('aria-activedescendant', el.id); } }); }
	function acceptPopup() {
		const it = popupItems[popupIndex];
		if (!it) { return; }
		if (popupKind === 'skill') {
			if (mentionStart >= 0) {
				const caret = input.selectionStart;
				input.value = input.value.slice(0, mentionStart) + input.value.slice(caret).replace(/^ /, '');
				input.setSelectionRange(mentionStart, mentionStart);
			}
			if (it.value === '__none') { pickedSkills = []; noSkills = true; renderSkills(); }
			else if (it.value === '__auto') { pickedSkills = []; noSkills = false; renderSkills(); }
			else { addSkill(it.value); }
		} else if (popupKind === 'slash') {
			input.value = '/' + it.value + ' ';
		} else {
			const caret = input.selectionStart;
			input.value = input.value.slice(0, mentionStart) + '@' + it.value + ' ' + input.value.slice(caret);
			const pos = mentionStart + it.value.length + 2;
			input.setSelectionRange(pos, pos);
		}
		closePopup(); input.focus(); resize();
	}
	function updatePopup() {
		const value = input.value, caret = input.selectionStart;
		const slash = /^\/([a-z0-9-]*)$/.exec(value.slice(0, caret));
		if (slash && value.indexOf('\n') < 0) {
			showPopup('slash', COMMANDS.filter((c) => c.name.startsWith(slash[1])).map((c) => ({ label: '/' + c.name, value: c.name, description: c.description })));
			return;
		}
		const dollar = /(^|[\s(])\$([\w\-]*)$/.exec(value.slice(0, caret));
		if (dollar && skillList.length) {
			mentionStart = caret - dollar[2].length - 1;
			showPopup('skill', skillItems(dollar[2]));
			return;
		}
		const at = /(^|[\s(])@([\w.\/\-]*)$/.exec(value.slice(0, caret));
		if (at) {
			mentionStart = caret - at[2].length - 1;
			popupKind = 'mention';
			vscode.postMessage({ type: 'mentionQuery', text: at[2] });
			return;
		}
		closePopup();
	}

	// ---------- images: paste and drop ----------
	function readFile(file) {
		return new Promise((resolve, reject) => {
			const reader = new FileReader();
			reader.addEventListener('load', () => resolve(String(reader.result)));
			reader.addEventListener('error', () => reject(reader.error));
			reader.readAsDataURL(file);
		});
	}
	function loadImage(src) {
		return new Promise((resolve, reject) => {
			const img = new Image();
			img.addEventListener('load', () => resolve(img));
			img.addEventListener('error', () => reject(new Error('image illisible')));
			img.src = src;
		});
	}
	/** Converts unsupported formats and shrinks large screenshots so they fit the 4 MB limit. */
	async function normalizeImage(file) {
		let url = await readFile(file);
		if (IMAGE_TYPES.indexOf(file.type) >= 0 && url.length <= MAX_DATA_URL) { return url; }
		const img = await loadImage(url);
		let scale = Math.min(1, 2400 / Math.max(img.naturalWidth, img.naturalHeight));
		for (let attempt = 0; attempt < 4; attempt++) {
			const canvas = document.createElement('canvas');
			canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
			canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
			canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
			url = canvas.toDataURL('image/png');
			if (url.length > MAX_DATA_URL) { url = canvas.toDataURL('image/jpeg', 0.85); }
			if (url.length <= MAX_DATA_URL) { return url; }
			scale *= 0.7;
		}
		throw new Error('image trop volumineuse');
	}
	async function attachImages(files) {
		let n = 0;
		for (const file of files) {
			n++;
			try {
				const dataUrl = await normalizeImage(file);
				const name = file.name && file.name !== 'image.png' ? file.name : 'capture-' + new Date().toISOString().slice(11, 19).replace(/:/g, '') + '-' + n + '.png';
				vscode.postMessage({ type: 'pasteImage', name, dataUrl });
			} catch (err) {
				notice('Image non jointe : ' + (err && err.message ? err.message : 'erreur'));
			}
		}
	}
	input.addEventListener('paste', (e) => {
		const items = e.clipboardData ? Array.from(e.clipboardData.items) : [];
		const files = items.filter((it) => it.kind === 'file' && it.type.startsWith('image/')).map((it) => it.getAsFile()).filter(Boolean);
		if (files.length) { e.preventDefault(); void attachImages(files); }
	});
	composer.addEventListener('dragover', (e) => { e.preventDefault(); composer.classList.add('dragging'); });
	composer.addEventListener('dragleave', () => composer.classList.remove('dragging'));
	composer.addEventListener('drop', (e) => {
		e.preventDefault(); composer.classList.remove('dragging');
		const dt = e.dataTransfer; if (!dt) { return; }
		const uris = (dt.getData('application/vnd.code.uri-list') || dt.getData('text/uri-list') || '').split(/\r?\n/).map((s) => s.trim()).filter((s) => s && s[0] !== '#');
		if (uris.length) { vscode.postMessage({ type: 'dropUris', uris }); return; }
		const files = Array.from(dt.files || []);
		const images = files.filter((f) => f.type.startsWith('image/'));
		if (images.length) { void attachImages(images); }
		if (files.length > images.length) { notice('Pour joindre d\'autres fichiers, utilisez 📎 ou glissez-les depuis l\'explorateur en maintenant Maj.'); }
	});

	// ---------- events ----------
	$('attach').addEventListener('click', () => vscode.postMessage({ type: 'pickAttachments' }));
	$('ctxChip').addEventListener('click', () => { ctxOn = !ctxOn; updateChip(); });
	$('mode').addEventListener('change', () => setMode($('mode').value, true));
	function setModel(value) { $('model').value = value; $('cfgModel').value = value; vscode.postMessage({ type: 'setModel', value }); }
	function setEffort(value) { $('effort').value = value; $('cfgEffort').value = value; vscode.postMessage({ type: 'setEffort', value }); }
	$('model').addEventListener('change', () => setModel($('model').value));
	$('effort').addEventListener('change', () => setEffort($('effort').value));
	// The settings view mirrors the composer pickers: same options, same messages.
	for (const [from, to] of [['mode', 'cfgMode'], ['effort', 'cfgEffort']]) {
		for (const o of $(from).options) { $(to).appendChild(o.cloneNode(true)); }
		$(to).value = $(from).value;
	}
	$('cfgMode').addEventListener('change', () => setMode($('cfgMode').value, true));
	$('cfgModel').addEventListener('change', () => setModel($('cfgModel').value));
	$('cfgEffort').addEventListener('change', () => setEffort($('cfgEffort').value));
	const navButtons = Array.from($('configNav').querySelectorAll('button'));
	function markSection(id) { for (const b of navButtons) { b.setAttribute('aria-current', String(b.dataset.target === id)); } }
	for (const b of navButtons) {
		b.addEventListener('click', () => { markSection(b.dataset.target); $(b.dataset.target).scrollIntoView({ behavior: 'smooth', block: 'start' }); });
	}
	$('configBody').addEventListener('scroll', () => {
		const body = $('configBody'), top = body.getBoundingClientRect().top;
		let currentId = navButtons[0].dataset.target;
		for (const b of navButtons) { if ($(b.dataset.target).getBoundingClientRect().top - top <= 24) { currentId = b.dataset.target; } }
		if (body.scrollHeight > body.clientHeight + 2 && body.scrollTop > 0 && body.scrollTop + body.clientHeight >= body.scrollHeight - 2) { currentId = navButtons[navButtons.length - 1].dataset.target; }
		markSection(currentId);
	});
	function setPill(el, text, kind) { el.textContent = text; el.className = 'pill' + (kind ? ' ' + kind : ''); }
	send.addEventListener('click', submit);
	cancel.addEventListener('click', () => vscode.postMessage({ type: 'cancel' }));
	input.addEventListener('keydown', (e) => {
		if (!popup.hidden && popupItems.length) {
			if (e.key === 'ArrowDown') { e.preventDefault(); popupIndex = (popupIndex + 1) % popupItems.length; highlight(); return; }
			if (e.key === 'ArrowUp') { e.preventDefault(); popupIndex = (popupIndex - 1 + popupItems.length) % popupItems.length; highlight(); return; }
			if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) { e.preventDefault(); acceptPopup(); return; }
			if (e.key === 'Escape') { e.preventDefault(); closePopup(); return; }
		}
		if (e.key === 'Tab' && e.shiftKey) { e.preventDefault(); setMode(MODES[(MODES.indexOf(mode) + 1) % MODES.length], true); return; }
		if (e.key === 'Escape' && busy) { e.preventDefault(); vscode.postMessage({ type: 'cancel' }); return; }
		if (e.key === 'ArrowUp' && input.selectionStart === 0 && input.selectionEnd === 0 && historyPos > 0) {
			e.preventDefault(); historyPos--; input.value = inputHistory[historyPos]; resize(); return;
		}
		if (e.key === 'ArrowDown' && historyPos < inputHistory.length && input.selectionStart === input.value.length) {
			e.preventDefault(); historyPos++; input.value = historyPos < inputHistory.length ? inputHistory[historyPos] : ''; resize(); return;
		}
		if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); }
	});
	function updateSend() { send.disabled = busy || !input.value.trim(); }
	input.addEventListener('input', () => { resize(); updatePopup(); scheduleSuggest(); });
	$('skillBtn').addEventListener('click', () => { if (popupKind === 'skill') { closePopup(); return; } mentionStart = -1; showPopup('skill', skillItems('')); input.focus(); });
	input.addEventListener('blur', () => setTimeout(closePopup, 150));
	$('reindex').addEventListener('click', () => vscode.postMessage({ type: 'reindex' }));
	$('memory').addEventListener('click', () => vscode.postMessage({ type: 'openMemory', value: 'instructions' }));
	$('projectMemory').addEventListener('click', () => vscode.postMessage({ type: 'openMemory', value: 'memory' }));
	$('recheck').addEventListener('click', () => vscode.postMessage({ type: 'checkConfig' }));
	// ---------- Azure credentials form (the key is only ever sent from here, never received) ----------
	const CRED_INPUTS = { AZURE_OPENAI_URL: 'credUrl', AZURE_OPENAI_API_KEY: 'credKey', AZURE_OPENAI_DEPLOYMENT: 'credDeployment', AZURE_OPENAI_API_VERSION: 'credVersion' };
	function credResult(text, kind) { $('credResult').textContent = text; $('credResult').className = 'setting-desc' + (kind ? ' ' + kind : ''); }
	function markInvalid(names) {
		for (const field of $('credForm').querySelectorAll('.cred-field')) { field.classList.toggle('invalid', names.includes(field.dataset.var)); }
	}
	$('credForm').addEventListener('submit', (e) => {
		e.preventDefault();
		const fields = { url: $('credUrl').value.trim(), apiVersion: $('credVersion').value.trim(), deployment: $('credDeployment').value.trim() };
		$('credSave').disabled = true; credResult('Enregistrement…', '');
		vscode.postMessage({ type: 'saveAzure', fields, apiKey: $('credKey').value });
	});
	$('credForm').addEventListener('input', (e) => { const field = e.target.closest('.cred-field'); if (field) { field.classList.remove('invalid'); } });
	$('credKeyShow').addEventListener('click', () => {
		const shown = $('credKey').type === 'password';
		$('credKey').type = shown ? 'text' : 'password';
		$('credKeyShow').setAttribute('aria-pressed', String(shown));
	});
	$('credClear').addEventListener('click', () => {
		$('credKey').value = ''; $('credKey').type = 'password'; $('credKeyShow').setAttribute('aria-pressed', 'false');
		markInvalid([]); credResult('', '');
		vscode.postMessage({ type: 'clearAzure' });
	});
	// ---------- Claude and ChatGPT cards (sign-in happens in the browser; a key typed here is never sent back) ----------
	const PROVIDER_LOGOS = { anthropic: 'Cl', chatgpt: 'GP' };
	const providerResults = {};
	function providerAction(provider, action, key) { vscode.postMessage({ type: 'providerAction', provider, action, key }); }
	function el(tag, cls, text) { const e = document.createElement(tag); if (cls) { e.className = cls; } if (text !== undefined) { e.textContent = text; } return e; }
	function actionButton(label, kind, provider, action) {
		const b = el('button', kind, label); b.type = 'button';
		b.addEventListener('click', () => { b.disabled = true; providerAction(provider, action); });
		return b;
	}
	function usageGauge(pct) {
		const gauge = document.createElement('span'); gauge.className = 'sh-gauge' + (pct >= 80 ? ' is-high' : ''); gauge.setAttribute('aria-hidden', 'true');
		const bar = document.createElement('i'); bar.style.width = pct + '%'; gauge.appendChild(bar);
		return gauge;
	}
	function usageList(usage) {
		const list = el('div', 'usage-list');
		for (const w of (Array.isArray(usage.windows) ? usage.windows : [])) {
			const row = el('div', 'usage-row');
			row.appendChild(el('span', '', String(w.label)));
			if (typeof w.usedPercent === 'number') { row.appendChild(usageGauge(w.usedPercent)); } else { row.appendChild(el('span', '', '')); }
			const parts = [];
			if (typeof w.usedPercent === 'number') { parts.push(w.usedPercent + ' %'); }
			if (typeof w.remaining === 'number') { parts.push(w.remaining + (typeof w.limit === 'number' ? ' / ' + w.limit : '') + ' restant'); }
			if (typeof w.resetsAt === 'number') { parts.push('↻ ' + new Date(w.resetsAt).toLocaleString('fr-FR', { weekday: 'short', hour: '2-digit', minute: '2-digit' })); }
			row.appendChild(el('span', '', parts.join(' · ')));
			list.appendChild(row);
		}
		if (usage.note) { list.appendChild(el('div', 'setting-desc', String(usage.note))); }
		return list;
	}
	function renderProviders(items) {
		const box = $('providerCards'); box.textContent = '';
		for (const p of items) {
			if (p.id === 'azure') { const u = $('azureUsage'); u.textContent = ''; if (p.usage) { u.appendChild(usageList(p.usage)); } continue; }
			const card = el('div', 'settings-card'); card.dataset.provider = p.id;
			const head = el('div', 'setting-row');
			const logo = el('span', 'provider-logo', PROVIDER_LOGOS[p.id] || '?'); logo.setAttribute('aria-hidden', 'true');
			const main = el('div', 'setting-main');
			main.appendChild(el('div', 'setting-title', String(p.label)));
			main.appendChild(el('div', 'setting-desc' + (p.ready ? '' : ' bad'), String(p.summary || '')));
			if (p.ready && Array.isArray(p.models) && p.models.length) { main.appendChild(el('div', 'setting-meta', p.models.join(' · '))); }
			if (p.usage) { main.appendChild(usageList(p.usage)); } else if (p.ready) { main.appendChild(el('div', 'setting-meta', 'Usage : affiché après la première réponse.')); }
			const pill = el('span', 'pill', ''); setPill(pill, p.ready ? 'Connecté' : 'Non connecté', p.ready ? 'ok' : 'bad'); pill.setAttribute('role', 'status');
			head.appendChild(logo); head.appendChild(main); head.appendChild(pill);
			card.appendChild(head);
			const row = el('div', 'setting-row');
			const actions = el('div', 'provider-actions');
			const toggle = el('label', 'provider-toggle');
			const check = document.createElement('input'); check.type = 'checkbox'; check.checked = p.enabled !== false;
			check.addEventListener('change', () => providerAction(p.id, check.checked ? 'enable' : 'disable'));
			toggle.appendChild(check); toggle.appendChild(document.createTextNode('Proposer dans le sélecteur'));
			if (p.id === 'anthropic') {
				actions.appendChild(actionButton(p.auth === 'browser' ? 'Se reconnecter (Claude Console)' : 'Se connecter (Claude Console)', p.ready ? 'secondary' : 'primary', p.id, 'signIn'));
			} else if (p.id === 'chatgpt' && p.installed !== false) {
				actions.appendChild(p.ready && p.auth === 'browser' ? actionButton('Se déconnecter', 'secondary', p.id, 'signOut') : actionButton('Se connecter avec ChatGPT', p.ready ? 'secondary' : 'primary', p.id, 'signIn'));
			}
			actions.appendChild(actionButton('Revérifier', 'secondary', p.id, 'refresh'));
			if (p.ready) { actions.appendChild(actionButton('Tester', 'secondary', p.id, 'test')); }
			row.appendChild(actions); row.appendChild(toggle);
			card.appendChild(row);
			if (p.id === 'anthropic') {
				const form = el('form', 'provider-key'); form.setAttribute('autocomplete', 'off');
				const input = document.createElement('input'); input.type = 'password'; input.spellcheck = false;
				input.placeholder = p.hasKey ? '•••••••• clé enregistrée (en saisir une autre pour la remplacer)' : 'Ou collez une clé API Claude (console)';
				input.setAttribute('aria-label', 'Clé API Claude');
				const save = el('button', 'secondary', 'Enregistrer'); save.type = 'submit';
				form.appendChild(input); form.appendChild(save);
				if (p.hasKey) { const clear = actionButton('Effacer', 'secondary', p.id, 'clearKey'); form.appendChild(clear); }
				form.addEventListener('submit', (e) => { e.preventDefault(); if (input.value.trim()) { save.disabled = true; providerAction(p.id, 'saveKey', input.value); input.value = ''; } });
				card.appendChild(form);
			}
			const result = el('p', 'setting-desc', ''); result.setAttribute('aria-live', 'polite'); result.dataset.result = p.id;
			const last = providerResults[p.id]; if (last) { result.textContent = last.text; result.className = 'setting-desc ' + (last.ok ? 'ok' : 'bad'); }
			card.appendChild(result);
			box.appendChild(card);
		}
	}
	$('test').addEventListener('click', () => {
		$('testResult').textContent = 'Test en cours…'; $('testResult').className = 'setting-desc';
		$('test').disabled = true;
		vscode.postMessage({ type: 'testConnection' });
	});

	const HUD_PHASES = [['spec', 'Spécification'], ['build', 'Construction'], ['validate', 'Validation'], ['done', 'Terminé']];
	function svgEl(name, attrs) { const el = document.createElementNS(SVG_NS, name); for (const k in attrs) { el.setAttribute(k, attrs[k]); } return el; }
	const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	// Counts the percentage up to its new value, like a scan counter.
	function countTo(el, to) {
		const from = Number(el.dataset.value || 0);
		el.dataset.value = String(to);
		const show = (v) => { el.firstChild.textContent = String(Math.round(v)); };
		if (from === to || reducedMotion()) { show(to); return; }
		const start = performance.now(), dur = 900;
		const tick = (now) => { const t = Math.min(1, (now - start) / dur); show(from + (to - from) * (1 - Math.pow(1 - t, 3))); if (t < 1) { requestAnimationFrame(tick); } };
		requestAnimationFrame(tick);
	}
	function burst(ring) {
		if (reducedMotion()) { return; }
		const colors = ['var(--shilo-glow-1)', 'var(--shilo-glow-2)', 'var(--shilo-glow-3)'];
		for (let i = 0; i < 14; i++) {
			const dot = document.createElement('span'); dot.className = 'hud-burst';
			dot.style.setProperty('--a', (i * 360 / 14 + Math.random() * 12) + 'deg');
			dot.style.setProperty('--d', (34 + Math.random() * 18) + 'px');
			dot.style.setProperty('--c', colors[i % colors.length]);
			dot.addEventListener('animationend', () => dot.remove());
			ring.appendChild(dot);
		}
	}
	function buildHud() {
		const id = 'hudg' + (++hudCount);
		const el = document.createElement('div'); el.className = 'card hud';
		el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite');
		const aurora = document.createElement('div'); aurora.className = 'hud-aurora'; aurora.setAttribute('aria-hidden', 'true');
		aurora.append(document.createElement('span'), document.createElement('span'), document.createElement('span'));
		const ring = document.createElement('div'); ring.className = 'hud-ring';
		const svg = svgEl('svg', { viewBox: '0 0 64 64', 'aria-hidden': 'true' });
		const grad = svgEl('linearGradient', { id, x1: '0', y1: '0', x2: '1', y2: '1' });
		grad.append(svgEl('stop', { offset: '0', 'stop-color': 'var(--shilo-glow-1)' }), svgEl('stop', { offset: '0.55', 'stop-color': 'var(--shilo-glow-2)' }), svgEl('stop', { offset: '1', 'stop-color': 'var(--shilo-glow-3)' }));
		const defs = svgEl('defs', {}); defs.appendChild(grad);
		const circle = (cls, extra) => svgEl('circle', Object.assign({ class: cls, cx: '32', cy: '32', r: '27', pathLength: '100' }, extra || {}));
		svg.append(defs, circle('track'), circle('fill', { stroke: 'url(#' + id + ')' }), circle('sheen'));
		const center = document.createElement('div'); center.className = 'hud-center';
		const pct = document.createElement('span'); pct.className = 'hud-pct'; pct.append(document.createTextNode('0'), Object.assign(document.createElement('small'), { textContent: '%' }));
		const check = svgEl('svg', { class: 'hud-check', viewBox: '0 0 24 24', 'aria-hidden': 'true' }); check.appendChild(svgEl('path', { d: 'M5 12.5l4.5 4.5L19 7.5', pathLength: '1' }));
		center.append(pct, check);
		ring.append(svg, center);
		const info = document.createElement('div'); info.className = 'hud-info';
		const title = document.createElement('div'); title.className = 'hud-title';
		const phases = document.createElement('ol'); phases.className = 'hud-phases'; phases.setAttribute('aria-hidden', 'true');
		for (const [key, label] of HUD_PHASES) { const li = document.createElement('li'); li.dataset.phase = key; li.title = label; phases.appendChild(li); }
		const task = document.createElement('div'); task.className = 'hud-task';
		info.append(title, phases, task);
		el.append(aurora, ring, info);
		return el;
	}
	function renderHud(m) {
		const phase = HUD_PHASES.some(([k]) => k === m.phase) ? m.phase : 'spec';
		const done = Math.max(0, Number(m.done) || 0), total = Math.max(0, Number(m.total) || 0);
		if (!hudEl || !hudEl.isConnected || hudEl.classList.contains('complete')) {
			hudEl = buildHud();
			if (current && raw === '') { log.insertBefore(hudEl, current); } else { log.appendChild(hudEl); }
		}
		const percent = phase === 'done' ? 100 : total ? Math.round(done / total * (phase === 'validate' ? 100 : 95)) : 0;
		const fill = hudEl.querySelector('.fill');
		void fill.getBoundingClientRect(); // commit the previous offset so the ring animates
		fill.style.strokeDashoffset = String(100 - percent);
		fill.style.opacity = percent ? '1' : '0'; // an empty dash would still show its round cap
		countTo(hudEl.querySelector('.hud-pct'), percent);
		const index = HUD_PHASES.findIndex(([k]) => k === phase);
		hudEl.querySelectorAll('.hud-phases li').forEach((li, i) => { li.classList.toggle('on', i < index || phase === 'done'); li.classList.toggle('active', i === index && phase !== 'done'); });
		hudEl.querySelector('.hud-title').textContent = HUD_PHASES[index][1] + (total ? ' · ' + done + '/' + total + ' tâches' : '');
		const task = hudEl.querySelector('.hud-task');
		const text = phase === 'done' ? 'Projet terminé et vérifié.' : phase === 'spec' ? 'Rédaction des exigences, de la conception et des tâches…' : phase === 'validate' ? 'Tests, lint et build de contrôle…' : String(m.current || '');
		if (task.textContent !== text) { task.textContent = text; task.title = text; task.classList.remove('swap'); void task.offsetWidth; task.classList.add('swap'); }
		if (phase === 'done' && !hudEl.classList.contains('complete')) { hudEl.classList.add('complete'); burst(hudEl.querySelector('.hud-ring')); }
		scrollDown();
	}
	/**
	 * One live plan per conversation: it is updated in place and, when a later message works on it,
	 * moved down to that work, so that no stale copy (with a spinner) stays behind in the history.
	 */
	let planCollapsed = false, lastPlanSteps = [];
	function renderPlan(steps) {
		if (!Array.isArray(steps)) { return; }
		lastPlanSteps = steps;
		if (!steps.length) { if (planEl) { planEl.remove(); planEl = null; } return; }
		const fresh = !planEl || !planEl.isConnected;
		const before = new Map();
		if (fresh) { planEl = document.createElement('div'); planEl.className = 'card plan'; planEl.setAttribute('aria-live', 'polite'); }
		else { for (const r of planEl.querySelectorAll('.step')) { before.set(r.dataset.key, r.dataset.status); } }
		// Shown under an earlier message than the one being answered: it moves down to the current work.
		const misplaced = !fresh && busy && !isAfterLastUser(planEl);
		const done = steps.filter((s) => s.status === 'completed').length;
		const previous = Number(planEl.dataset.ratio || 0), ratio = steps.length ? done / steps.length : 0;
		planEl.textContent = '';
		const head = document.createElement('button'); head.type = 'button'; head.className = 'plan-head';
		head.setAttribute('aria-expanded', String(!planCollapsed)); head.setAttribute('aria-label', planCollapsed ? 'Déplier le plan' : 'Replier le plan'); head.title = planCollapsed ? 'Déplier le plan' : 'Replier le plan';
		const chev = icon('chevron-right', 'plan-chev');
		const title = document.createElement('span'); title.className = 'title'; title.textContent = 'Plan';
		const now = steps.find((s) => s.status === 'in_progress') || steps.find((s) => s.status !== 'completed');
		const summary = document.createElement('span'); summary.className = 'plan-now'; summary.textContent = planCollapsed && now ? String(now.step) : '';
		const count = document.createElement('span'); count.className = 'plan-count'; count.textContent = done + '/' + steps.length;
		head.append(chev, title, summary, count);
		head.addEventListener('click', () => { planCollapsed = !planCollapsed; renderPlan(lastPlanSteps); });
		const track = document.createElement('div'); track.className = 'plan-track';
		track.setAttribute('role', 'progressbar'); track.setAttribute('aria-label', 'Avancement du plan');
		track.setAttribute('aria-valuemin', '0'); track.setAttribute('aria-valuemax', String(steps.length)); track.setAttribute('aria-valuenow', String(done));
		const bar = document.createElement('div'); bar.className = 'plan-bar'; bar.style.transform = 'scaleX(' + previous + ')';
		track.appendChild(bar);
		const list = document.createElement('ol'); list.className = 'plan-steps';
		for (const s of steps) {
			const key = String(s.step), status = String(s.status);
			const r = document.createElement('li'); r.className = 'step ' + status; r.dataset.key = key; r.dataset.status = status;
			const mark = document.createElement('span'); mark.className = 'step-mark';
			mark.appendChild(icon(status === 'completed' ? 'pass-filled' : status === 'in_progress' ? 'loading' : 'circle-large', status === 'in_progress' ? 'spin' : ''));
			if (status === 'completed' && before.has(key) && before.get(key) !== 'completed') { r.classList.add('just-done'); }
			if (!fresh && !before.has(key)) { r.classList.add('just-added'); }
			const t = document.createElement('span'); t.className = 'step-text'; t.textContent = key;
			if (status === 'in_progress') { r.setAttribute('aria-current', 'step'); }
			r.append(mark, t); list.appendChild(r);
		}
		planEl.classList.toggle('collapsed', planCollapsed);
		planEl.append(head, track, list);
		planEl.dataset.ratio = String(ratio);
		planEl.classList.toggle('complete', done === steps.length);
		planEl.classList.toggle('pinned', done < steps.length);
		planEl.classList.remove('paused');
		if (fresh || misplaced) {
			if (current && current.isConnected && raw === '') { log.insertBefore(planEl, current); } else { log.appendChild(planEl); }
			if (misplaced) { planEl.classList.remove('moved'); void planEl.offsetWidth; planEl.classList.add('moved'); }
		}
		void bar.offsetWidth; // commit the previous width so the progress animates
		bar.style.transform = 'scaleX(' + ratio + ')';
		scrollDown();
	}

	/** Whether el comes after the last user message (it belongs to the current exchange). */
	function isAfterLastUser(el) {
		return !lastUser || !!(lastUser.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
	}
	/** When the agent stops (end, error, cancel), a step still shown as running is shown as paused. */
	function pausePlan() {
		if (!planEl || !planEl.isConnected) { return; }
		for (const r of planEl.querySelectorAll('.step.in_progress')) {
			r.classList.replace('in_progress', 'pending'); r.dataset.status = 'pending'; r.removeAttribute('aria-current');
			const mark = r.querySelector('.step-mark'); mark.textContent = ''; mark.appendChild(icon('circle-large'));
			planEl.classList.add('paused');
		}
	}

	function clearFollowUps() { document.querySelectorAll('.followups').forEach((el) => el.remove()); }
	function showFollowUps(items) {
		clearFollowUps();
		if (busy || !Array.isArray(items) || !items.length) { return; }
		const box = document.createElement('div'); box.className = 'followups'; box.setAttribute('role', 'group'); box.setAttribute('aria-label', 'Actions suggérées');
		for (const item of items) {
			if (!item || typeof item.label !== 'string' || typeof item.prompt !== 'string') { continue; }
			box.appendChild(button(item.label, item.prompt, () => {
				if (busy) { return; }
				clearFollowUps(); closePopup();
				addUser(item.prompt); dropActions(); newAssistant(); setBusy(true);
				vscode.postMessage({ type: 'send', text: item.prompt, useContext: false });
			}, 'followup'));
		}
		if (box.children.length) { log.appendChild(box); scrollDown(); }
	}
	// Sends the text as a user message right away (follow-up buttons, spec cards, /spec).
	function sendMessage(text) {
		if (busy) { return; }
		clearFollowUps(); closePopup();
		addUser(text); dropActions(); newAssistant(); setBusy(true);
		vscode.postMessage({ type: 'send', text, useContext: false });
	}
	const SPEC_PHASES = { requirements: 'Exigences', design: 'Conception', tasks: 'Tâches' };
	function specCard(spec) {
		const card = document.createElement('div'); card.className = 'card';
		const title = document.createElement('div'); title.className = 'title';
		title.textContent = 'Spec « ' + spec.name + ' » : ' + (SPEC_PHASES[spec.phase] || spec.phase) + ' prêt' + (spec.phase === 'tasks' ? 'es' : '');
		card.appendChild(title);
		const actions = document.createElement('div'); actions.className = 'actions';
		const file = '.shilo/specs/' + spec.name + '/' + spec.phase + '.md';
		const open = button('Ouvrir le document', file, () => vscode.postMessage({ type: 'openFile', path: file }), 'secondary');
		const next = (text) => () => { card.remove(); sendMessage(text); };
		if (spec.phase === 'tasks') {
			const implement = (nextMode) => () => {
				if (busy) { return; }
				card.remove(); setMode(nextMode, true);
				sendMessage('La spec « ' + spec.name + ' » est validée : implémente les tâches de .shilo/specs/' + spec.name + '/tasks.md dans l\'ordre. Après chaque tâche, lance les vérifications utiles puis coche-la (- [x]) dans tasks.md ; arrête-toi et signale tout blocage.');
			};
			actions.append(button('Implémenter (modifs auto)', 'Passer en mode Modifs auto et exécuter les tâches', implement('acceptEdits'), 'primary'), button('Implémenter (approuver chaque modif)', 'Passer en mode Demander et exécuter les tâches', implement('ask'), 'secondary'), open, button('Demander des changements', 'Rester en mode Spec', () => { card.remove(); input.focus(); }, 'secondary'));
		} else {
			const following = spec.phase === 'requirements' ? 'la conception (design.md)' : 'la liste des tâches (tasks.md)';
			actions.append(button('Valider, phase suivante', 'Approuver et passer à ' + following, next('Approuvé : passe à ' + following + '.'), 'primary'), open, button('Demander des changements', 'Rester sur cette phase', () => { card.remove(); input.focus(); }, 'secondary'));
		}
		card.appendChild(actions); log.appendChild(card); scrollDown();
	}
	// ---------- approvals: edits and commands waiting for the user's decision, docked above the composer ----------
	const approvals = [];
	/** Approvals answered in the panel (their closing is not reported again as « annulée »). */
	const approvalsAnswered = new Set();
	const APPROVAL_KINDS = {
		run_command: { icon: 'terminal', label: 'Commande' },
		edit_file: { icon: 'edit', label: 'Modification' },
		write_file: { icon: 'edit', label: 'Fichier' },
		create_document: { icon: 'file', label: 'Document' },
		browser: { icon: 'vm', label: 'Navigateur' },
	};
	function approvalKind(tool) { return APPROVAL_KINDS[tool] || { icon: 'warning', label: 'Action' }; }
	function showApproval(id, request) {
		if (typeof id !== 'string' || !request || typeof request.title !== 'string' || approvals.some((a) => a.id === id)) { return; }
		approvals.push({ id, request });
		if (approvals.length === 1) { renderApproval(); } else { updateApprovalCount(); }
	}
	/** One muted line in the conversation recording the decision. */
	function approvalTrace(request, choice) {
		const kind = approvalKind(request.tool);
		const granted = choice === 'allow' || choice === 'always';
		const verdict = choice === 'always' ? 'autorisée pour la session' : choice === 'allow' ? 'autorisée' : choice === 'cancelled' ? 'annulée' : 'refusée';
		const firstLine = String(request.detail || '').split('\n').find((l) => l.trim()) || '';
		const what = request.tool === 'run_command' && firstLine ? firstLine.slice(0, 160) : request.title.replace(/\s*\?$/, '');
		const el = add('approval-trace' + (granted ? '' : ' denied'), (granted ? '✓ ' : '✕ ') + kind.label + ' ' + verdict + ' : ' + what);
		if (current && current.parentNode === log) { log.insertBefore(el, current); }
		announce(kind.label + ' ' + verdict);
	}
	function closeApproval(id) {
		const at = approvals.findIndex((a) => a.id === id);
		if (at < 0) { approvalsAnswered.delete(id); return; }
		const [approval] = approvals.splice(at, 1);
		if (!approvalsAnswered.delete(id)) { approvalTrace(approval.request, 'cancelled'); }
		if (at === 0) { renderApproval(); } else { updateApprovalCount(); }
	}
	function updateApprovalCount() {
		const count = $('approvalDock').querySelector('.count');
		if (count) { count.textContent = approvals.length > 1 ? '1 / ' + approvals.length : ''; }
	}
	function renderApproval() {
		const dock = $('approvalDock');
		dock.textContent = ''; dock.onkeydown = null;
		const approval = approvals[0];
		dock.hidden = !approval;
		if (!approval) { return; }
		const { id, request } = approval;
		const kind = approvalKind(request.tool);
		const head = document.createElement('div'); head.className = 'approval-head';
		head.appendChild(icon(kind.icon, 'ico sm'));
		head.appendChild(document.createTextNode('Autorisation requise · ' + kind.label));
		const count = document.createElement('span'); count.className = 'count'; head.appendChild(count);
		const title = document.createElement('div'); title.className = 'approval-title'; title.textContent = request.title;
		dock.append(head, title);
		if (request.detail) {
			const detail = document.createElement('pre'); detail.className = 'approval-detail'; detail.tabIndex = 0;
			detail.textContent = String(request.detail);
			dock.appendChild(detail);
		}
		const decide = (choice) => () => {
			if (approvals[0] !== approval) { return; }
			approvalsAnswered.add(id);
			vscode.postMessage({ type: 'approvalAnswer', id, choice });
			approvalTrace(request, choice);
			approvals.shift();
			renderApproval();
			if (!approvals.length) { input.focus(); }
		};
		const actions = document.createElement('div'); actions.className = 'actions';
		const allow = button('Autoriser', 'Autoriser cette action (Ctrl+Entrée)', decide('allow'), 'primary');
		actions.appendChild(allow);
		if (typeof request.rememberLabel === 'string' && request.rememberLabel) {
			actions.appendChild(button(request.rememberLabel, 'Ne plus demander pour ce type d\'action jusqu\'à la fin de la conversation', decide('always'), 'secondary'));
		}
		if (request.hasDiff) {
			actions.appendChild(button('Voir le diff', 'Ouvrir la modification proposée côte à côte', () => vscode.postMessage({ type: 'approvalDiff', id }), 'secondary'));
		}
		actions.appendChild(button('Refuser', 'Refuser : Shilo devra proposer autre chose (Échap)', decide('deny'), 'secondary'));
		const keys = document.createElement('div'); keys.className = 'approval-keys'; keys.textContent = 'Ctrl+Entrée : autoriser · Échap : refuser';
		dock.append(actions, keys);
		dock.onkeydown = (e) => {
			if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); decide('allow')(); }
			else if (e.key === 'Escape') { e.preventDefault(); decide('deny')(); }
		};
		updateApprovalCount();
		allow.focus();
		dock.scrollIntoView({ block: 'nearest' });
	}
	// ---------- ask_user: the agent's questions as a form, docked above the composer ----------
	const asks = [];
	function showAsk(id, questions) {
		if (typeof id !== 'string' || !Array.isArray(questions) || asks.some((a) => a.id === id)) { return; }
		asks.push({ id, questions });
		if (asks.length === 1) { renderAsk(); }
	}
	function closeAsk(id) {
		const at = asks.findIndex((a) => a.id === id);
		if (at < 0) { return; }
		asks.splice(at, 1);
		if (at === 0) { renderAsk(); }
	}
	function renderAsk() {
		const dock = $('askDock');
		dock.textContent = '';
		const ask = asks[0];
		dock.hidden = !ask;
		if (!ask) { return; }
		const head = document.createElement('div'); head.className = 'qform-head';
		head.appendChild(document.createTextNode('Shilo a besoin de votre décision'));
		const count = document.createElement('span'); count.className = 'count'; count.textContent = ask.questions.length + ' question' + (ask.questions.length > 1 ? 's' : ''); head.appendChild(count);
		dock.appendChild(head);
		const fields = [];
		ask.questions.forEach((q, qi) => {
			if (!q || typeof q.question !== 'string') { return; }
			const set = document.createElement('fieldset');
			const legend = document.createElement('legend'); legend.textContent = (ask.questions.length > 1 ? (qi + 1) + '. ' : '') + q.question; set.appendChild(legend);
			const name = 'qform-' + ask.id + '-' + qi;
			const inputs = [];
			(Array.isArray(q.options) ? q.options : []).forEach((o, oi) => {
				const label = document.createElement('label'); label.className = 'qform-opt';
				const box = document.createElement('input'); box.type = q.multiple ? 'checkbox' : 'radio'; box.name = name; box.value = String(o.label);
				if (oi === 0 && !q.multiple) { box.checked = true; }
				const body = document.createElement('span');
				const strong = document.createElement('strong'); strong.textContent = String(o.label); body.appendChild(strong);
				if (oi === 0) { const rec = document.createElement('span'); rec.className = 'rec'; rec.textContent = 'recommandé'; body.appendChild(rec); }
				if (o.description) { const d = document.createElement('span'); d.className = 'desc'; d.textContent = String(o.description); body.appendChild(d); }
				label.append(box, body); set.appendChild(label); inputs.push(box);
			});
			const other = document.createElement('textarea'); other.className = 'qform-other'; other.rows = 1;
			other.placeholder = inputs.length ? 'Autre réponse ou précision (facultatif)' : 'Votre réponse';
			other.setAttribute('aria-label', 'Autre réponse : ' + q.question);
			set.appendChild(other);
			dock.appendChild(set);
			fields.push({ id: q.id, question: q.question, inputs, other });
		});
		const actions = document.createElement('div'); actions.className = 'actions';
		const submitAsk = () => {
			const answers = fields.map((f) => ({ id: f.id, choices: f.inputs.filter((i) => i.checked).map((i) => i.value), other: f.other.value.trim() }));
			const summary = fields.map((f, i) => '• ' + f.question + '\n  → ' + ([...answers[i].choices, ...(answers[i].other ? ['« ' + answers[i].other + ' »'] : [])].join(' + ') || 'sans réponse')).join('\n');
			vscode.postMessage({ type: 'askAnswer', id: ask.id, answers });
			const el = add('user qform-summary', summary);
			if (cockpitActive) { showInCockpitNotice(el.cloneNode(true)); }
			closeAsk(ask.id);
		};
		actions.append(button('Valider', 'Envoyer les réponses à Shilo (Ctrl+Entrée)', submitAsk, 'primary'),
			button('Laisser Shilo décider', 'Répondre sans choix : Shilo prend l\'option la plus prudente', () => {
				for (const f of fields) { for (const i of f.inputs) { i.checked = false; } f.other.value = ''; }
				submitAsk();
			}, 'secondary'));
		dock.appendChild(actions);
		dock.onkeydown = (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submitAsk(); } };
		const first = dock.querySelector('input, textarea'); if (first) { first.focus(); }
	}
	function planApproval() {
		const card = document.createElement('div'); card.className = 'card';
		const title = document.createElement('div'); title.textContent = 'Exécuter ce plan ?'; card.appendChild(title);
		const actions = document.createElement('div'); actions.className = 'actions';
		const run = (next) => () => {
			if (busy) { return; }
			card.remove(); setMode(next, true);
			const text = 'Le plan est approuvé : exécute-le.';
			addUser(text); dropActions(); newAssistant(); setBusy(true);
			vscode.postMessage({ type: 'send', text, useContext: false });
		};
		actions.append(button('Oui, modifs auto', 'Passer en mode Modifs auto et exécuter', run('acceptEdits'), 'primary'), button('Oui, en approuvant chaque modif', 'Passer en mode Demander et exécuter', run('ask'), 'secondary'), button('Continuer à planifier', 'Rester en mode Plan', () => { card.remove(); input.focus(); }, 'secondary'));
		card.appendChild(actions); log.appendChild(card); scrollDown();
	}

	// ---------- background tasks (dock above the composer) ----------
	const bgDock = document.getElementById('bgDock');
	const fgRow = document.getElementById('fgRow');
	const fgName = document.getElementById('fgName');
	const fgTime = document.getElementById('fgTime');
	const bgToggle = document.getElementById('bgToggle');
	const bgList = document.getElementById('bgList');
	let bgTasks = [];
	let fgStarted = 0;
	let bgTimer = 0;
	function fmtDuration(ms) {
		const s = Math.max(0, Math.round(ms / 1000));
		if (s < 60) { return s + ' s'; }
		const min = Math.floor(s / 60);
		if (min < 60) { return min + ' min ' + String(s % 60).padStart(2, '0') + ' s'; }
		return Math.floor(min / 60) + ' h ' + String(min % 60).padStart(2, '0') + ' min';
	}
	function bgTick() {
		const now = Date.now();
		if (fgStarted) { fgTime.textContent = fmtDuration(now - fgStarted); }
		for (const el of bgList.querySelectorAll('[data-started]')) {
			const end = Number(el.dataset.ended) || now;
			el.textContent = fmtDuration(end - Number(el.dataset.started));
		}
		const running = fgStarted || bgTasks.some((t) => t.state === 'running');
		if (!running && bgTimer) { clearInterval(bgTimer); bgTimer = 0; }
		if (running && !bgTimer) { bgTimer = setInterval(bgTick, 1000); }
	}
	function renderBackground() {
		const running = bgTasks.filter((t) => t.state === 'running').length;
		bgToggle.hidden = bgTasks.length === 0;
		document.getElementById('bgCount').textContent = running
			? running + (running > 1 ? ' tâches de fond en cours' : ' tâche de fond en cours') + (bgTasks.length > running ? ' · ' + (bgTasks.length - running) + ' terminée(s)' : '')
			: bgTasks.length + (bgTasks.length > 1 ? ' tâches de fond terminées' : ' tâche de fond terminée');
		document.getElementById('bgToggleDot').className = 'bg-dot' + (running ? ' run' : '');
		bgList.replaceChildren();
		for (const t of bgTasks) {
			const row = document.createElement('div'); row.className = 'bg-item';
			const dot = document.createElement('span'); dot.className = 'bg-dot ' + (t.state === 'running' ? 'run' : t.state === 'done' ? 'done' : t.state === 'failed' ? 'failed' : '');
			dot.title = t.state === 'running' ? 'En cours' : t.state === 'done' ? 'Terminée (code 0)' : t.state === 'failed' ? 'Échec (code ' + t.exitCode + ')' : 'Arrêtée';
			const name = document.createElement('span'); name.className = 'bg-name'; name.title = t.command;
			name.textContent = t.id + ' · ' + t.description;
			const cmd = document.createElement('small'); cmd.textContent = t.command; name.appendChild(cmd);
			const time = document.createElement('span'); time.className = 'bg-time'; time.dataset.started = String(t.startedAt);
			if (t.endedAt) { time.dataset.ended = String(t.endedAt); }
			row.append(dot, name, time);
			if (t.logFile) { row.appendChild(button('Journal', 'Ouvrir la sortie complète dans l’éditeur', () => vscode.postMessage({ type: 'backgroundLog', id: t.id }), 'bg-btn')); }
			if (t.state === 'running') { row.appendChild(button('Arrêter', 'Arrêter cette tâche et ses processus', () => vscode.postMessage({ type: 'stopBackground', id: t.id }), 'bg-btn')); }
			bgList.appendChild(row);
		}
		bgList.hidden = bgTasks.length === 0 || bgToggle.getAttribute('aria-expanded') !== 'true';
		bgDock.hidden = fgRow.hidden && bgTasks.length === 0;
		bgTick();
	}
	bgToggle.addEventListener('click', () => {
		const open = bgToggle.getAttribute('aria-expanded') !== 'true';
		bgToggle.setAttribute('aria-expanded', String(open)); renderBackground();
	});
	document.getElementById('fgDetach').addEventListener('click', () => { vscode.postMessage({ type: 'backgroundCommand' }); });
	function setForeground(text) {
		fgRow.hidden = !text; fgStarted = text ? Date.now() : 0;
		fgName.textContent = text || ''; fgTime.textContent = text ? '0 s' : '';
		renderBackground();
	}

	window.addEventListener('message', (event) => {
		const m = event.data;
		if (!m || typeof m.type !== 'string') { return; }
		switch (m.type) {
			case 'cockpit':
				if (m.event && m.event.type === 'mission.started') { setCockpitActive(true); }
				if (cockpit) { cockpit.dispatch(m.event); } else if (cockpitQueue.length < 5000) { cockpitQueue.push(m.event); }
				break;
			case 'backgroundTasks':
				bgTasks = Array.isArray(m.items) ? m.items : [];
				renderBackground(); break;
			case 'foregroundCommand': setForeground(String(m.text || '')); break;
			case 'cockpitSpeed': if (cockpit) { cockpit.setSpeed(Number(m.value) || 1); } break;
			case 'delta':
				if (cockpitActive) { break; }
				if (!current) { newAssistant(); }
				raw += String(m.text); queueRender();
				break;
			case 'tool': {
				if (cockpitActive) { break; }
				dropEmptyAssistant();
				const input = m.input ? String(m.input) : '';
				const g = activityGroup();
				const item = addToolRow(g, toolInfo(String(m.text), input), input);
				toolEls.set(m.id, item); updateActivity(g); scrollDown();
				break;
			}
			case 'toolDone': {
				if (cockpitActive) { break; }
				const item = toolEls.get(m.id);
				if (item && item.ok === undefined) { finishToolRow(item, !!m.ok, String(m.text || ''), m.output ? String(m.output) : '', m.images); }
				if (!current) { newAssistant(); }
				break;
			}
			case 'plan':
				// The cockpit pins the conversation plan; the chat log keeps its own card for when the cockpit is not shown.
				if (cockpit) { cockpit.setPlan(m.steps); } else { pendingPlan = m.steps; }
				if (cockpitActive) { break; }
				dropEmptyAssistant(); renderPlan(m.steps); break;
			case 'approval': showApproval(m.id, m.request); break;
			case 'approvalClosed': closeApproval(m.id); break;
			case 'ask': showAsk(m.id, m.questions); break;
			case 'askClosed': closeAsk(m.id); break;
			case 'harness': renderHud(m); break;
			case 'changes': {
				dropEmptyAssistant();
				const files = Array.isArray(m.files) ? m.files.map(String) : [];
				const card = document.createElement('div'); card.className = 'card';
				const title = document.createElement('div'); title.className = 'title'; title.textContent = files.length + ' fichier(s) modifié(s)'; card.appendChild(title);
				for (const f of files) {
					const c = document.createElement('div'); const code = document.createElement('code'); code.className = 'link'; code.textContent = f;
					code.addEventListener('click', () => vscode.postMessage({ type: 'openFile', path: f })); c.appendChild(code); card.appendChild(c);
				}
				const actions = document.createElement('div'); actions.className = 'actions';
				actions.appendChild(button('↶ Annuler ces modifications', 'Restaurer les fichiers dans leur état d\'avant ce message', () => { if (!busy) { vscode.postMessage({ type: 'undo' }); } }, 'secondary'));
				card.appendChild(actions); log.appendChild(card); scrollDown();
				break;
			}
			case 'turns':
				if (cockpit) { cockpit.setTurns(m.items); } else { pendingTurns = m.items; }
				break;
			case 'followUps':
				showFollowUps(m.items);
				if (cockpit) { cockpit.setFollowUps((Array.isArray(m.items) ? m.items : []).filter((i) => i && typeof i.label === 'string' && typeof i.prompt === 'string')); }
				break;
			case 'checkpoint': if (typeof m.id === 'string') { setCheckpoint(lastUser, m.id); } break;
			case 'checkpointFailed': { const b = lastUser && lastUser.querySelector('.rewind'); if (b) { b.remove(); } break; }
			case 'prefill': if (typeof m.text === 'string') { input.value = m.text; resize(); input.focus(); } break;
			case 'done':
				dropEmptyAssistant(); setBusy(false); clearTransientNotices();
				if (m.mode === 'plan' && lastAssistant && mode === 'plan') { planApproval(); }
				if (m.mode === 'spec' && mode === 'spec' && m.spec && typeof m.spec.name === 'string' && typeof m.spec.phase === 'string') { specCard(m.spec); }
				break;
			case 'busy': notice(String(m.text)); setBusy(true); break;
			case 'connection':
				if (m.state === 'ok') { banner(String(m.text), true); }
				else { banner(String(m.text)); if (current) { raw = ''; current.textContent = ''; current.appendChild(thinkingGlyph()); } } // the partial answer will be regenerated
				break;
			case 'compacted': {
				setBusy(false);
				// One line by default: the summary can be long and must not push the conversation or the cockpit away.
				const el = notice('');
				el.classList.add('card', 'compacted');
				const box = document.createElement('details');
				const head = document.createElement('summary'); head.textContent = 'Conversation compactée : les anciens échanges ont été résumés. Afficher le résumé';
				const body = document.createElement('div'); body.className = 'compacted-body'; body.textContent = String(m.text);
				box.append(head, body); el.appendChild(box);
				break;
			}
			case 'error': {
				clearTransientNotices();
				dropEmptyAssistant();
				const el = addError(String(m.text)); setBusy(false);
				if (cockpitActive) { showInCockpitNotice(el.parentNode); }
				if (resumeBtn) { resumeBtn.remove(); resumeBtn = null; }
				if (m.resumable) {
					banner(navigator.onLine ? '' : 'Hors ligne : la connexion Internet est coupée.');
					resumeBtn = button('⟳ Reprendre', 'Relancer la tâche là où elle s\'est arrêtée (le travail déjà fait est conservé)', resume, 'primary');
					resumeBtn.style.marginTop = '6px'; resumeBtn.style.display = 'block';
					el.appendChild(resumeBtn);
				} else if (m.canContinue) {
					const go = button('▶ Continuer', 'Reprendre la tâche là où elle s\'est arrêtée', () => {
						if (busy) { return; }
						go.remove(); addUser('continuer'); dropActions(); newAssistant(); setBusy(true);
						vscode.postMessage({ type: 'send', text: 'continuer', useContext: false });
					}, 'primary');
					go.style.marginTop = '6px'; go.style.display = 'block';
					el.appendChild(go);
				}
				break;
			}
			case 'settings': {
				setMode(m.mode, false);
				$('effort').value = m.effort;
				const sel = $('model'); sel.textContent = '';
				const groups = new Map();
				for (const d of (Array.isArray(m.models) ? m.models : [])) {
					const label = String(d.group || '');
					if (!groups.has(label)) { const g = document.createElement('optgroup'); g.label = label; groups.set(label, g); sel.appendChild(g); }
					const o = document.createElement('option'); o.value = String(d.id); o.textContent = String(d.label); groups.get(label).appendChild(o);
				}
				sel.value = String(m.deployment || '');
				sel.hidden = sel.options.length < 2;
				const cfg = $('cfgModel'); cfg.textContent = '';
				for (const g of sel.children) { cfg.appendChild(g.cloneNode(true)); }
				cfg.value = sel.value; cfg.disabled = cfg.options.length < 2;
				$('cfgEffort').value = String(m.effort);
				break;
			}
			case 'usage': {
				const n = Number(m.tokens) || 0, pct = Math.max(0, Math.min(100, Number(m.pct) || 0));
				const u = $('usage'); u.textContent = '';
				if (n) { const t = document.createElement('span'); t.className = 'u-text'; t.textContent = '~' + (n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(n)) + ' tok'; u.appendChild(t); }
				if (n && pct) {
					const gauge = document.createElement('span'); gauge.className = 'sh-gauge' + (pct >= 80 ? ' is-high' : ''); gauge.setAttribute('aria-hidden', 'true');
					const bar = document.createElement('i'); bar.style.width = pct + '%'; gauge.appendChild(bar);
					u.appendChild(gauge); u.appendChild(document.createTextNode(pct + ' %')); u.title = 'Contexte utilisé : ' + pct + ' % du budget';
				}
				break;
			}
			case 'providerUsage': {
				const l = $('limit'); l.textContent = ''; l.title = String(m.title || '');
				const pct = typeof m.pct === 'number' ? Math.max(0, Math.min(100, m.pct)) : undefined;
				l.hidden = !m.provider;
				l.className = pct !== undefined && pct >= 80 ? 'is-high' : '';
				if (m.provider) {
					l.appendChild(document.createTextNode(String(m.provider)));
					if (pct !== undefined) {
						l.appendChild(usageGauge(pct));
						l.appendChild(document.createTextNode(pct + ' %'));
					} else {
						l.appendChild(document.createTextNode(' · usage —'));
					}
				}
				break;
			}
			case 'mentionResults':
				if (popupKind === 'mention') { showPopup('mention', (Array.isArray(m.items) ? m.items : []).map((p) => ({ label: '@' + p, value: String(p) }))); }
				break;
			case 'sessions': {
				const items = Array.isArray(m.items) ? m.items : [];
				const query = typeof m.query === 'string' ? m.query : '';
				if (!query) { recentSessions = items; recentTotal = items.length; renderRecent(); }
				if (query !== $('search').value.slice(0, 200)) { break; } // stale answer to an older search
				const box = $('sessions'); box.textContent = '';
				if (!items.length) { const e = document.createElement('p'); e.className = 'empty'; e.textContent = query ? 'Aucune conversation ne correspond.' : 'Aucune conversation enregistrée.'; box.appendChild(e); }
				for (const s of items) { box.appendChild(sessionRow(s, true)); }
				break;
			}
			case 'show': showView(String(m.view)); break;
			case 'reset': resetChat(); showView('chat'); break;
			case 'workspace': {
				const name = typeof m.name === 'string' ? m.name : '';
				const folders = Number(m.folders) || 0;
				$('envName').textContent = name ? '· ' + name + (folders > 1 ? ' (1er de ' + folders + ')' : '') : '· aucun dossier ouvert';
				$('env').title = name
					? 'Shilo lit et modifie les fichiers du dossier « ' + name + ' » sur cette machine' + (folders > 1 ? ' (seul le premier dossier du workspace est utilisé).' : '.')
					: 'Ouvrez un dossier pour que Shilo puisse lire et modifier vos fichiers.';
				break;
			}
			case 'transcript': {
				resetChat('Conversation reprise.');
				for (const it of (Array.isArray(m.items) ? m.items : [])) {
					if (it.role === 'user') { addUser(String(it.text), undefined, typeof it.checkpoint === 'string' ? it.checkpoint : undefined); }
					else if (it.role === 'assistant') { newAssistant(); raw = String(it.text); render(current, raw); finishAssistant(); }
					else { const g = activityGroup(); g.started = 0; finishToolRow(addToolRow(g, toolInfo(String(it.text), ''), ''), true, '', ''); }
				}
				for (const c of log.children) { c.classList.add('static'); }
				scrollDown(true);
				break;
			}
			case 'config': {
				const vars = Array.isArray(m.vars) ? m.vars : [];
				const form = m.form && typeof m.form === 'object' ? m.form : {};
				// Fields the user is typing in are left alone; the key field is always emptied (it is never sent back).
				const fill = (id, value) => { if (document.activeElement !== $(id)) { $(id).value = String(value || ''); } };
				fill('credUrl', form.url); fill('credDeployment', form.deployment); fill('credVersion', form.apiVersion);
				$('credKey').value = '';
				$('credKey').placeholder = form.hasKey ? '•••••••• enregistrée (laisser vide pour la garder)' : 'Collez la clé de la ressource';
				for (const v of vars) {
					const id = CRED_INPUTS[v.name]; if (!id) { continue; }
					const hint = $(id).closest('.cred-field').querySelector('.cred-hint');
					const from = v.source === 'saved' ? 'enregistrée ici' : v.source === 'env' ? 'variable d\'environnement ' + v.name : 'non renseignée';
					hint.textContent = (v.ok ? '✓ ' : '⚠ ' + String(v.status) + ' · ') + from;
					hint.className = 'cred-hint ' + (v.ok ? 'ok' : 'bad');
				}
				const savedAny = !!(form.url || form.deployment || form.apiVersion || form.hasKey);
				$('credClear').hidden = !savedAny;
				// Values coming from the environment are shown as placeholders, so the user sees what applies.
				if (m.details) {
					if (!form.url) { $('credUrl').placeholder = String(m.details.host); }
					if (!form.deployment) { $('credDeployment').placeholder = String(m.details.deployment); }
					if (!form.apiVersion) { $('credVersion').placeholder = String(m.details.apiVersion); }
				}
				const okCount = vars.filter((v) => v.ok).length, valid = !!m.details && okCount === vars.length;
				setPill($('varsCount'), okCount + '/' + vars.length, valid ? 'ok' : 'bad');
				setPill($('azureState'), valid ? 'Configuré' : 'À configurer', valid ? 'ok' : 'bad');
				const meta = $('azureMeta');
				if (valid) {
					$('azureDesc').textContent = 'Déploiement ' + String(m.details.deployment) + ' · API ' + String(m.details.apiVersion);
					$('azureDesc').className = 'setting-desc';
					meta.textContent = String(m.details.host); meta.hidden = false;
				} else {
					$('azureDesc').textContent = String(m.summary);
					$('azureDesc').className = 'setting-desc bad';
					meta.hidden = true;
					$('varsBox').open = true;
					markInvalid(vars.filter((v) => !v.ok && v.status === 'invalide').map((v) => v.name));
				}
				$('test').disabled = !valid;
				break;
			}
			case 'skills': skillList = Array.isArray(m.items) ? m.items : []; $('skillBtn').hidden = skillList.length === 0; break;
			case 'commands': COMMANDS = BUILTIN_COMMANDS.concat(Array.isArray(m.items) ? m.items.filter((c) => c && typeof c.name === 'string' && typeof c.description === 'string') : []); break;
			case 'skillSuggestions': if (m.forText === input.value.trim()) { suggestedSkills = Array.isArray(m.names) ? m.names.filter((n) => typeof n === 'string') : []; suggestPending = m.final === false; renderSkills(); } break;
			case 'attachments': attached = Array.isArray(m.items) ? m.items : []; renderAttachments(); break;
			case 'notice': notice(String(m.text), m.transient === true); break;
			case 'contextInfo':
				ctxAvailable = m.available === true;
				$('ctxLabel').textContent = ctxAvailable ? String(m.label) : '';
				updateChip();
				break;
			case 'contextSent': { const c = notice('Contexte joint : ' + String(m.text)); if (current) { log.insertBefore(c, current); } break; }
			case 'tools': {
				const box = $('tools'); box.textContent = '';
				const indexed = Number(m.indexed) || 0;
				$('indexInfo').textContent = indexed.toLocaleString('fr-FR') + ' fichier' + (indexed > 1 ? 's' : '') + ' indexé' + (indexed > 1 ? 's' : '') + ', utilisés pour les mentions @ et le contexte.';
				const labels = { installed: 'Installé', missing: 'Absent', installing: 'Installation…', failed: 'Échec' };
				const kinds = { installed: 'ok', missing: 'bad', installing: 'busy', failed: 'bad' };
				for (const t of (Array.isArray(m.tools) ? m.tools : [])) {
					const row = document.createElement('div'); row.className = 'setting-row'; row.setAttribute('role', 'listitem');
					const main = document.createElement('div'); main.className = 'setting-main';
					const title = document.createElement('div'); title.className = 'setting-title'; title.textContent = String(t.name);
					const desc = document.createElement('div'); desc.className = 'setting-desc' + (t.detail ? ' bad' : '');
					desc.textContent = t.detail ? String(t.detail) : String(t.purpose || '');
					main.append(title, desc);
					if (t.version) { const v = document.createElement('div'); v.className = 'setting-meta'; v.textContent = String(t.version); main.appendChild(v); }
					const pill = document.createElement('span'); setPill(pill, labels[t.state] || String(t.state), kinds[t.state]);
					row.append(main, pill); box.appendChild(row);
				}
				break;
			}
			case 'azureSaved':
				$('credSave').disabled = false;
				credResult(String(m.text), m.ok === true ? 'ok' : 'bad');
				markInvalid(Array.isArray(m.fields) ? m.fields : []);
				if (m.ok === true) { $('credKey').value = ''; $('credKey').type = 'password'; $('credKeyShow').setAttribute('aria-pressed', 'false'); }
				break;
			case 'providers': renderProviders(Array.isArray(m.items) ? m.items : []); break;
			case 'providerResult': {
				providerResults[String(m.provider)] = { ok: m.ok === true, text: String(m.text) };
				const out = $('providerCards').querySelector('[data-result="' + String(m.provider).replace(/[^a-z]/g, '') + '"]');
				if (out) { out.textContent = String(m.text); out.className = 'setting-desc ' + (m.ok === true ? 'ok' : 'bad'); }
				for (const b of $('providerCards').querySelectorAll('button')) { b.disabled = false; }
				break;
			}
			case 'testResult':
				$('testResult').textContent = String(m.text);
				$('testResult').className = 'setting-desc ' + (m.ok === true ? 'ok' : 'bad');
				$('test').disabled = false;
				break;
		}
	});
	resetChat();
	vscode.postMessage({ type: 'ready' });
	vscode.postMessage({ type: 'checkConfig' });
	input.focus();
})();
`;

/** JSON safe to embed in an inline script (no `</script>` break-out). */
function scriptJson(value: unknown): string {
	return JSON.stringify(value).replace(/[<\u2028\u2029]/g, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

/** Where the cockpit stylesheets and modules are served from (webview URI of the extension's `media` folder). */
export interface CockpitAssets {
	readonly mediaUri: string;
	readonly theme: 'nebula' | 'vscode';
}

const attr = (value: string): string => value.replace(/[&"<>]/g, c => `&#${c.charCodeAt(0)};`);

export function buildChatHtml(cspSource: string, nonce: string, commands: readonly SlashCommand[] = [], cockpit?: CockpitAssets): string {
	const base = cockpit ? attr(cockpit.mediaUri.replace(/\/$/, '')) : '';
	const theme = cockpit?.theme === 'vscode' ? 'vscode' : 'nebula';
	return `<!DOCTYPE html>
<html lang="fr"${cockpit ? ` class="sh-cockpit" data-shilo-theme="${theme}"` : ''}>
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${buildCsp(cspSource, nonce)}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Shilo</title>
<style nonce="${nonce}">${TOKENS_CSS}${STYLE}</style>${cockpit ? `
<link rel="stylesheet" href="${base}/tokens.css">
<link rel="stylesheet" href="${base}/motion.css">
<link rel="stylesheet" href="${base}/cockpit.css">` : ''}
</head>
<body>
${BODY}
<script nonce="${nonce}">window.SHILO_COMMANDS = ${scriptJson(commands)}; window.SHILO_ICONS = ${scriptJson(ICONS)}; window.SHILO_TOOLS = ${scriptJson(TOOL_META)};</script>
<script nonce="${nonce}">${SCRIPT}</script>${cockpit ? `
<script type="module" nonce="${nonce}" src="${base}/cockpit/webview/main.js"></script>` : ''}
</body>
</html>`;
}

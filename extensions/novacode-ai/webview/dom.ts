/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Tiny DOM helpers. All text goes through textContent: the cockpit never uses innerHTML.

type Child = Node | string | false | null | undefined;

export interface Props {
	class?: string;
	text?: string;
	attrs?: Record<string, string | number | boolean | undefined>;
	/** Inline styles through the CSSOM (allowed by the CSP, unlike a `style` attribute). */
	css?: Record<string, string>;
	on?: { [K in keyof HTMLElementEventMap]?: (event: HTMLElementEventMap[K]) => void };
}

function apply(element: Element, props: Props | undefined, children: Child[]): void {
	if (props?.class) {
		element.setAttribute('class', props.class);
	}
	if (props?.text !== undefined) {
		element.textContent = props.text;
	}
	for (const [name, value] of Object.entries(props?.attrs ?? {})) {
		if (value !== undefined && value !== false) {
			element.setAttribute(name, value === true ? '' : String(value));
		}
	}
	for (const [name, value] of Object.entries(props?.css ?? {})) {
		(element as HTMLElement).style.setProperty(name, value);
	}
	for (const [type, handler] of Object.entries(props?.on ?? {})) {
		element.addEventListener(type, handler as EventListener);
	}
	for (const child of children) {
		if (child !== false && child !== null && child !== undefined) {
			element.append(child);
		}
	}
}

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props?: Props, ...children: Child[]): HTMLElementTagNameMap[K] {
	const element = document.createElement(tag);
	apply(element, props, children);
	return element;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

export function s<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}, ...children: Child[]): SVGElementTagNameMap[K] {
	const element = document.createElementNS(SVG_NS, tag);
	for (const [name, value] of Object.entries(attrs)) {
		element.setAttribute(name, String(value));
	}
	for (const child of children) {
		if (child !== false && child !== null && child !== undefined) {
			element.append(child);
		}
	}
	return element;
}

/** A real <button>: icon buttons must pass `label` (aria-label). */
export function button(props: Props & { label?: string; onClick: () => void }, ...children: Child[]): HTMLButtonElement {
	const element = h('button', { ...props, attrs: { type: 'button', 'aria-label': props.label, ...props.attrs }, on: { click: props.onClick, ...props.on } }, ...children);
	return element;
}

export function replaceChildren(parent: Element, ...children: Child[]): void {
	parent.replaceChildren(...children.filter((child): child is Node | string => child !== false && child !== null && child !== undefined));
}

// ---------- icons: 24x24 viewBox, stroke 1.8, no fill, never an emoji ----------

const ICON_PATHS = {
	check: ['M5 12.5l4.5 4.5L19 7.5'],
	x: ['M6 6l12 12', 'M18 6L6 18'],
	branch: ['M7 4v10', 'M7 18a2 2 0 100-4 2 2 0 000 4z', 'M17 10a2 2 0 100-4 2 2 0 000 4z', 'M17 10c0 4-4 4-10 5'],
	file: ['M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8z', 'M14 3v5h5'],
	upload: ['M12 16V5', 'M7.5 9.5L12 5l4.5 4.5', 'M5 19h14'],
	history: ['M4 12a8 8 0 108-8 8 8 0 00-6 2.7L4 9', 'M4 4v5h5', 'M12 8v4l3 2'],
	plus: ['M12 5v14', 'M5 12h14'],
	arrowUp: ['M12 19V6', 'M6.5 11.5L12 6l5.5 5.5'],
	stop: ['M7 7h10v10H7z'],
	refresh: ['M20 11a8 8 0 00-14.5-3.5L4 9', 'M4 4v5h5', 'M4 13a8 8 0 0014.5 3.5L20 15', 'M20 20v-5h-5'],
	package: ['M12 3l8 4.5v9L12 21l-8-4.5v-9z', 'M4 7.5l8 4.5 8-4.5', 'M12 12v9'],
	terminal: ['M5 7l5 5-5 5', 'M12 18h7'],
	chevron: ['M9 6l6 6-6 6'],
	play: ['M8 5l11 7-11 7z'],
	alert: ['M12 4l9 16H3z', 'M12 10v4', 'M12 17.2v.1'],
	external: ['M14 4h6v6', 'M20 4l-9 9', 'M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5'],
	minus: ['M5 12h14'],
	image: ['M4 5h16v14H4z', 'M4 16l4.5-4.5 4 4 3-3L20 16', 'M9 9.5v.1'],
} as const;

export type IconName = keyof typeof ICON_PATHS;

export function icon(name: IconName, size = 16): SVGSVGElement {
	const svg = s('svg', { viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false', class: 'sh-icon' });
	for (const d of ICON_PATHS[name]) {
		svg.append(s('path', { d }));
	}
	return svg;
}

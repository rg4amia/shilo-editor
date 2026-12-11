/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Design tokens of the Shilo panel. Every colour derives from the editor theme variables
// (`--vscode-*`), so light, dark and high contrast themes work without extra palettes.
// Animations only touch `transform` and `opacity` (plus `grid-template-rows` for collapsing).

/** CSS custom properties shared by every component of the panel. */
export const TOKENS_CSS = String.raw`
:root {
	/* Brand identity, kept from the original panel. */
	--nova-accent: #1FA84A;
	--nova-warn: #F47C20;
	--shilo-accent: var(--nova-accent);

	/* Spacing scale (4 / 8 / 12 / 16 / 24). */
	--shilo-space-1: 4px;
	--shilo-space-2: 8px;
	--shilo-space-3: 12px;
	--shilo-space-4: 16px;
	--shilo-space-5: 24px;

	/* Radii. */
	--shilo-radius-sm: 4px;
	--shilo-radius-md: 6px;
	--shilo-radius-lg: 10px;
	--shilo-radius-pill: 999px;

	/* Motion: micro-interactions 150 ms, transitions 220 ms, progress 320 ms. */
	--shilo-dur-fast: 150ms;
	--shilo-dur-base: 220ms;
	--shilo-dur-slow: 320ms;
	--shilo-dur-draw: 700ms;
	--shilo-dur-pulse: 1.4s;
	--shilo-delay-spark: 600ms;
	--shilo-ease-out: cubic-bezier(0.2, 0, 0, 1);
	--shilo-ease-in: cubic-bezier(0.4, 0, 1, 1);

	/* Typography (inherited from the editor). */
	--shilo-font-code: var(--vscode-editor-font-family);
	--shilo-font-size-sm: 0.92em;
	--shilo-font-size-xs: 0.85em;

	/* Colours derived from the theme. */
	--shilo-fg-muted: var(--vscode-descriptionForeground);
	--shilo-fill-subtle: color-mix(in srgb, var(--vscode-foreground) 5%, transparent);
	--shilo-fill-hover: color-mix(in srgb, var(--vscode-foreground) 8%, transparent);
	--shilo-fill-code: color-mix(in srgb, var(--vscode-foreground) 7%, transparent);
	--shilo-border: var(--vscode-widget-border, color-mix(in srgb, var(--vscode-foreground) 12%, transparent));
	--shilo-link: var(--vscode-textLink-foreground);
	--shilo-ok: var(--vscode-testing-iconPassed, var(--nova-accent));
	--shilo-error: var(--vscode-errorForeground);
	--shilo-focus: var(--vscode-focusBorder);
	--shilo-focus-ring: color-mix(in srgb, var(--vscode-focusBorder) 30%, transparent);
	--shilo-shadow-pop: 0 4px 14px color-mix(in srgb, #000 22%, transparent);

	/* Harness HUD gradient (CleanMyMac-like glow), derived from the brand and the theme. */
	--shilo-glow-1: var(--nova-accent);
	--shilo-glow-2: var(--vscode-charts-blue, var(--vscode-textLink-foreground));
	--shilo-glow-3: var(--vscode-charts-purple, #b180d7);
	--shilo-dur-sweep: 2.4s;
	--shilo-dur-aurora: 14s;

	/* Layering. */
	--shilo-z-popup: 20;
}
body.vscode-high-contrast, body.vscode-high-contrast-light {
	--shilo-fill-subtle: transparent;
	--shilo-fill-hover: transparent;
	--shilo-fill-code: transparent;
	--shilo-border: var(--vscode-contrastBorder);
	--shilo-focus-ring: transparent;
	--shilo-shadow-pop: none;
}
@media (prefers-reduced-motion: reduce) {
	:root { --shilo-dur-fast: 0ms; --shilo-dur-base: 0ms; --shilo-dur-slow: 0ms; --shilo-dur-draw: 0ms; --shilo-delay-spark: 0ms; }
	*, *::before, *::after { animation-duration: 0.01ms !important; animation-iteration-count: 1 !important; transition-duration: 0.01ms !important; }
}
`;

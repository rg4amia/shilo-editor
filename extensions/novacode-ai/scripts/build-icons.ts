/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Regenerates the raster brand assets of Shilo from the SVG sources in media/brand/.
// Usage: pnpm run build-icons [-- --favicon] [-- --app]
// --app replaces the application icons (macOS Dock/Launchpad, Linux, Windows) in ../../resources.

import { Resvg } from '@resvg/resvg-js';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const brand = join(process.cwd(), 'media', 'brand'); // run from the extension folder (pnpm run build-icons)
const tile = readFileSync(join(brand, 'shilo-icon.svg'), 'utf8');

/** Renders the tile icon to a PNG of `size` × `size` pixels. */
function renderPng(size: number): Buffer {
	const resvg = new Resvg(tile, { fitTo: { mode: 'width', value: size }, shapeRendering: 2 /* geometricPrecision */ });
	return resvg.render().asPng();
}

/** Packs PNG images into a .ico container (PNG-compressed entries, supported since Windows Vista). */
function packIco(images: readonly { size: number; png: Buffer }[]): Buffer {
	const header = Buffer.alloc(6 + 16 * images.length);
	header.writeUInt16LE(0, 0); // reserved
	header.writeUInt16LE(1, 2); // type: icon
	header.writeUInt16LE(images.length, 4);
	let offset = header.length;
	images.forEach(({ size, png }, i) => {
		const entry = 6 + 16 * i;
		header.writeUInt8(size >= 256 ? 0 : size, entry);
		header.writeUInt8(size >= 256 ? 0 : size, entry + 1);
		header.writeUInt8(0, entry + 2); // palette
		header.writeUInt8(0, entry + 3); // reserved
		header.writeUInt16LE(1, entry + 4); // colour planes
		header.writeUInt16LE(32, entry + 6); // bits per pixel
		header.writeUInt32LE(png.length, entry + 8);
		header.writeUInt32LE(offset, entry + 12);
		offset += png.length;
	});
	return Buffer.concat([header, ...images.map(image => image.png)]);
}

const outputs: readonly [string, number][] = [['icon.png', 128], ['icon-256.png', 256]];
for (const [name, size] of outputs) {
	writeFileSync(join(brand, name), renderPng(size));
	console.log(`media/brand/${name} (${size}×${size})`);
}

// Only useful for a web page or documentation site; the extension itself does not need it.
if (process.argv.includes('--favicon')) {
	writeFileSync(join(brand, 'favicon.svg'), tile);
	writeFileSync(join(brand, 'favicon.ico'), packIco([16, 32, 48].map(size => ({ size, png: renderPng(size) }))));
	console.log('media/brand/favicon.svg, media/brand/favicon.ico (16, 32, 48)');
}

/** The tile centred on a transparent 1024 canvas with the margin macOS expects around app icons (824 px tile). */
function renderAppPng(size: number): Buffer {
	const padded = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><g transform="translate(100 100) scale(12.875)">${tile.replace(/<\/?svg[^>]*>/g, '')}</g></svg>`;
	return new Resvg(padded, { fitTo: { mode: 'width', value: size }, shapeRendering: 2 }).render().asPng();
}

if (process.argv.includes('--app')) {
	const resources = join(process.cwd(), '..', '..', 'resources');

	// macOS: .icns built from an .iconset with iconutil.
	const work = mkdtempSync(join(tmpdir(), 'shilo-iconset-'));
	const iconset = join(work, 'code.iconset');
	mkdirSync(iconset);
	for (const size of [16, 32, 128, 256, 512]) {
		writeFileSync(join(iconset, `icon_${size}x${size}.png`), renderAppPng(size));
		writeFileSync(join(iconset, `icon_${size}x${size}@2x.png`), renderAppPng(size * 2));
	}
	execFileSync('iconutil', ['-c', 'icns', iconset, '-o', join(resources, 'darwin', 'code.icns')]);
	rmSync(work, { recursive: true, force: true });
	console.log('resources/darwin/code.icns');

	// Linux and Windows.
	writeFileSync(join(resources, 'linux', 'code.png'), renderPng(512));
	writeFileSync(join(resources, 'win32', 'code.ico'), packIco([16, 24, 32, 48, 64, 128, 256].map(size => ({ size, png: renderPng(size) }))));
	console.log('resources/linux/code.png, resources/win32/code.ico');
}

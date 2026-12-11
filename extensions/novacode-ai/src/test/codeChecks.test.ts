/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { inertiaPageTemplates, inertiaPages, missingPhpImports, staticProblems, typeScriptErrorsIn } from '../agent/codeChecks.ts';

test('a controller used in a route file without its import is reported, facades and imported classes are not', () => {
	const routes = `<?php
use App\\Http\\Controllers\\HomeController;
use Illuminate\\Support\\Facades\\{Auth, Gate as G};
// CommentController::class in a comment is ignored
Route::get('/', [HomeController::class, 'index']);
Route::get('/calendrier', [CalendarController::class, 'index']);
Route::get('/x', fn () => 'ReportController::class');
Route::get('/y', [\\App\\Http\\Controllers\\Full::class, 'show']);`;
	const controller = `<?php
namespace App\\Http\\Controllers;
use Inertia\\Inertia;
class CalendarController extends Controller {
	public function index() { $s = new CalendarService(); Carbon::now(); return Inertia::render('Calendar/Index'); }
}`;
	assert.deepStrictEqual({
		routes: missingPhpImports(routes),
		controller: missingPhpImports(controller, name => name === 'Controller'),
	}, { routes: ['CalendarController'], controller: ['CalendarService', 'Carbon'] });
});

test('Inertia page names and the folders the app resolves them from', () => {
	assert.deepStrictEqual({
		pages: inertiaPages(`Inertia::render('Calendar/Index', []); return inertia("Home"); Route::inertia('/about', 'About');`),
		templates: inertiaPageTemplates('resolvePageComponent([`./velzone/pages/${name}.tsx`, `./old/pages/${name}.tsx`], pages)'),
		fallback: inertiaPageTemplates('createInertiaApp({})'),
	}, {
		pages: ['Calendar/Index', 'Home', 'About'],
		templates: ['./velzone/pages/{name}.tsx', './old/pages/{name}.tsx'],
		fallback: ['./Pages/{name}.tsx', './Pages/{name}.jsx', './Pages/{name}.vue'],
	});
});

test('a page whose file exists only with another case, or not at all, is reported', async () => {
	const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'shilo-checks-'));
	try {
		const write = async (rel: string, text: string) => {
			await fs.promises.mkdir(path.dirname(path.join(root, rel)), { recursive: true });
			await fs.promises.writeFile(path.join(root, rel), text);
		};
		await write('resources/js/app.tsx', 'resolvePageComponent([`./velzone/pages/${name}.tsx`, `./old/pages/${name}.tsx`], pages)');
		await write('resources/js/velzone/pages/Calendar/index.tsx', '');
		await write('resources/js/old/pages/Home.tsx', '');
		await write('app/Http/Controllers/CalendarController.php', `<?php\nnamespace App\\Http\\Controllers;\nuse Inertia\\Inertia;\nclass CalendarController { function a() { Inertia::render('Calendar/Index'); Inertia::render('Home'); Inertia::render('Missing'); } }`);
		const problems = await staticProblems(root, ['app/Http/Controllers/CalendarController.php']);
		assert.deepStrictEqual(problems.map(problem => ({ ...(/le fichier est (?<file>\S+)\.|« (?<missing>\w+) » est introuvable/.exec(problem)?.groups) })), [
			{ file: 'resources/js/velzone/pages/Calendar/index.tsx', missing: undefined },
			{ file: undefined, missing: 'Missing' },
		]);
	} finally {
		await fs.promises.rm(root, { recursive: true, force: true });
	}
});

test('only TypeScript errors located in the changed files are kept', () => {
	const output = [
		'resources/js/routes/index.ts(101,64): error TS2344: Type "query" does not satisfy the constraint.',
		'resources/js/velzone/pages/Calendar/index.tsx(12,5): error TS2307: Cannot find module \'./Upcoming\'.',
		'  Type "query" is not assignable to type "Method".',
	].join('\n');
	assert.deepStrictEqual(typeScriptErrorsIn(output, ['resources/js/velzone/pages/Calendar/index.tsx']), [
		'resources/js/velzone/pages/Calendar/index.tsx:12 TS2307: Cannot find module \'./Upcoming\'.',
	]);
});

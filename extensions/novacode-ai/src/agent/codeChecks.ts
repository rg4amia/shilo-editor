/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Static checks run on the files the agent changed, for mistakes that neither the editor nor
// `php -l` report but that break the application at run time: a class used without its `use`
// import (« Target class [X] does not exist »), an Inertia page that does not exist with this
// exact name and case (« Page not found »). No dependency on `vscode`.

import * as fs from 'fs';
import * as path from 'path';

/** PHP names that are never imported. */
const PHP_BUILTIN = new Set(['self', 'static', 'parent', 'true', 'false', 'null', 'array', 'string', 'int', 'float', 'bool', 'object', 'mixed', 'void', 'callable', 'iterable', 'never', 'Closure', 'Exception', 'Throwable', 'Error', 'stdClass', 'DateTime', 'DateTimeImmutable', 'DateTimeInterface', 'DateInterval', 'InvalidArgumentException', 'RuntimeException', 'LogicException', 'ArrayObject', 'Generator', 'Stringable', 'JsonSerializable', 'Countable', 'Traversable', 'IteratorAggregate', 'ArrayAccess', 'PDO', 'ReflectionClass', 'SplFileInfo', 'ValueError', 'TypeError', 'BackedEnum', 'UnitEnum', 'WeakMap']);

/** Removes comments and string contents, so that names inside them are not taken for code. */
function stripPhp(source: string): string {
	return source
		.replace(/\/\*[\s\S]*?\*\//g, ' ')
		.replace(/(^|[^:])\/\/[^\n]*/g, '$1')
		.replace(/(^|\s)#(?!\[)[^\n]*/g, '$1')
		.replace(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"/g, '\'\'');
}

/**
 * Classes referenced without namespace and without a `use` import in a PHP file. In a file with a
 * namespace, `sameNamespace` tells whether a class of that name exists next to the file.
 * Only `X::class`, `new X` and `X::method()` are checked, which is where a missing import breaks.
 */
export function missingPhpImports(source: string, sameNamespace: (name: string) => boolean = () => false): string[] {
	const code = stripPhp(source);
	const hasNamespace = /^\s*namespace\s+[\w\\]+\s*[;{]/m.test(code);
	const imported = new Set<string>();
	for (const match of code.matchAll(/^\s*use\s+(?<list>[^;]+);/gm)) {
		const list = match.groups!.list;
		const group = /^(?<prefix>[\w\\]+)\\\{(?<names>[^}]*)\}/.exec(list.trim());
		for (const item of group ? group.groups!.names.split(',') : list.split(',')) {
			const alias = /\bas\s+(?<alias>\w+)\s*$/.exec(item.trim());
			const name = alias ? alias.groups!.alias : item.trim().replace(/^(?:function|const)\s+/, '').split('\\').pop();
			if (name) {
				imported.add(name);
			}
		}
	}
	const declared = new Set([...code.matchAll(/\b(?:class|interface|trait|enum)\s+(?<name>\w+)/g)].map(match => match.groups!.name));
	const used = new Set<string>();
	// A name preceded by `\` or by another name part (`App\X`) is qualified: skipped.
	for (const match of code.matchAll(/(?<![\\\w$>])(?<name>[A-Z]\w*)::(?:class\b|\w+\s*\()|\bnew\s+(?<created>[A-Z]\w*)\b(?!\\)/g)) {
		used.add(match.groups!.name ?? match.groups!.created!);
	}
	return [...used].filter(name => !imported.has(name) && !declared.has(name) && !PHP_BUILTIN.has(name)
		// Without a namespace (routes, config), facades like Route resolve through their global alias, but `X::class` does not.
		&& (hasNamespace ? !sameNamespace(name) : new RegExp(`(?<![\\\\\\w])${name}::class\\b`).test(code))).sort();
}

/** Inertia page names rendered by a PHP file: `Inertia::render('X')`, `inertia('X')`, `Route::inertia('/url', 'X')`. */
export function inertiaPages(source: string): string[] {
	const pages = [
		...[...source.matchAll(/(?<!::)\b(?:Inertia::render|inertia)\(\s*['"](?<page>[^'"]+)['"]/g)].map(match => match.groups!.page),
		...[...source.matchAll(/Route::inertia\(\s*['"][^'"]*['"]\s*,\s*['"](?<page>[^'"]+)['"]/g)].map(match => match.groups!.page),
	];
	return [...new Set(pages)];
}

/**
 * Where the Inertia app looks for pages, read from its `resolve` (templates such as
 * `./velzone/pages/${name}.tsx`, relative to the entry file). Default: `./Pages/${name}.{tsx,jsx,vue}`.
 */
export function inertiaPageTemplates(entrySource: string): string[] {
	const templates = [...entrySource.matchAll(/`(?<template>\.{1,2}\/[^`$]*\$\{\s*name\s*\}[^`]*)`/g)].map(match => match.groups!.template.replace(/\$\{\s*name\s*\}/, '{name}'));
	return templates.length ? [...new Set(templates)] : ['./Pages/{name}.tsx', './Pages/{name}.jsx', './Pages/{name}.vue'];
}

/**
 * Whether `rel` exists under `root` with exactly this case (macOS and Windows ignore case, Vite and
 * Linux servers do not). When only another case exists, returns that spelling.
 */
export async function exactPath(root: string, rel: string): Promise<{ readonly exists: boolean; readonly otherCase?: string }> {
	let current = root;
	const actual: string[] = [];
	let caseDiffers = false;
	for (const part of rel.split(/[\\/]+/).filter(segment => segment && segment !== '.')) {
		const names = await fs.promises.readdir(current).catch(() => undefined);
		const found = names?.find(name => name === part) ?? names?.find(name => name.toLowerCase() === part.toLowerCase());
		if (!found) {
			return { exists: false };
		}
		caseDiffers ||= found !== part;
		actual.push(found);
		current = path.join(current, found);
	}
	return caseDiffers ? { exists: false, otherCase: actual.join('/') } : { exists: true };
}

const INERTIA_ENTRIES = ['resources/js/app.tsx', 'resources/js/app.jsx', 'resources/js/app.ts', 'resources/js/app.js'];

/**
 * Problems found in the changed `files` (paths relative to `root`): PHP classes used without
 * import, Inertia pages that do not exist with this exact name. One line per problem.
 */
export async function staticProblems(root: string, files: readonly string[]): Promise<string[]> {
	const problems: string[] = [];
	let templates: { readonly dir: string; readonly list: readonly string[] } | undefined | null = null;
	for (const file of files.filter(name => name.endsWith('.php'))) {
		const source = await fs.promises.readFile(path.join(root, file), 'utf8').catch(() => undefined);
		if (source === undefined) {
			continue;
		}
		const directory = path.dirname(path.join(root, file));
		const siblings = new Set((await fs.promises.readdir(directory).catch(() => [] as string[])).filter(name => name.endsWith('.php')).map(name => name.slice(0, -4)));
		for (const name of missingPhpImports(source, sibling => siblings.has(sibling))) {
			problems.push(`${file} : la classe ${name} est utilisée sans « use …\\${name}; » (erreur « Target class [${name}] does not exist » ou « Class not found » à l'exécution). Ajoute l'import.`);
		}
		const pages = inertiaPages(source);
		if (pages.length === 0) {
			continue;
		}
		if (templates === null) {
			const present = await Promise.all(INERTIA_ENTRIES.map(candidate => fs.promises.access(path.join(root, candidate)).then(() => true, () => false)));
			const entry = INERTIA_ENTRIES.find((_, i) => present[i]);
			templates = entry ? { dir: path.dirname(entry), list: inertiaPageTemplates(await fs.promises.readFile(path.join(root, entry), 'utf8')) } : undefined;
		}
		if (!templates) {
			continue;
		}
		for (const page of pages) {
			const candidates = templates.list.map(template => path.posix.join(templates!.dir, template.replace('{name}', page)));
			const found = await Promise.all(candidates.map(candidate => exactPath(root, candidate)));
			if (found.some(result => result.exists)) {
				continue;
			}
			const otherCase = found.find(result => result.otherCase)?.otherCase;
			problems.push(otherCase
				? `${file} : la page Inertia « ${page} » n'existe pas avec cette casse : le fichier est ${otherCase}. Vite distingue majuscules et minuscules (« Page not found » dans le navigateur) : renomme le fichier ou corrige le nom rendu.`
				: `${file} : la page Inertia « ${page} » est introuvable (cherchée dans ${candidates.join(', ')}). Crée-la ou corrige le nom rendu.`);
		}
	}
	return problems;
}

/**
 * `tsc --pretty false` errors located in one of `files` (errors that were already in other files
 * are left out). One line per error, without the continuation lines.
 */
export function typeScriptErrorsIn(output: string, files: readonly string[]): string[] {
	const wanted = new Set(files.map(file => file.replace(/\\/g, '/')));
	return output.split('\n')
		.map(line => /^(?<file>[^\s(][^(]*)\((?<line>\d+),\d+\): error (?<message>.*)$/.exec(line.trim()))
		.filter(match => !!match && wanted.has(match.groups!.file.replace(/\\/g, '/')))
		.map(match => `${match!.groups!.file}:${match!.groups!.line} ${match!.groups!.message.slice(0, 200)}`);
}

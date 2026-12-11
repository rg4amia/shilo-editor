/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Shilo skill loader: progressive disclosure of SKILL.md files.
// Step 1 (discoverSkills): read and validate metadata only.
// Step 2 (loadSkillBody): read the full content on demand, after relevance and authorization.
// Skill content is untrusted data: it never grants permissions or overrides safety rules.

import * as fs from 'node:fs';
import * as path from 'node:path';

export const MAX_SKILL_FILE_BYTES = 256 * 1024;
export const MAX_NAME_LENGTH = 64;
export const MAX_DESCRIPTION_LENGTH = 1024;
const NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export interface SkillMetadata {
	readonly name: string;
	readonly description: string;
	/** Absolute path of the SKILL.md file. */
	readonly filePath: string;
}

export interface SkillIssue {
	readonly filePath: string;
	readonly message: string;
}

export interface DiscoveryResult {
	readonly skills: SkillMetadata[];
	readonly issues: SkillIssue[];
}

/** Parses a minimal YAML frontmatter (flat `key: value` pairs). Returns undefined if absent. */
export function parseFrontmatter(content: string): { fields: Record<string, string>; bodyStart: number } | undefined {
	const match = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(content);
	if (!match) {
		return undefined;
	}
	const fields: Record<string, string> = {};
	const lines = match[1].split(/\r?\n/);
	for (let i = 0; i < lines.length; i++) {
		const kv = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(lines[i]);
		if (!kv) {
			continue;
		}
		let value = kv[2].trim();
		const block = /^([>|])[+-]?$/.exec(value);
		if (block) {
			// YAML block scalar: gather the indented lines that follow.
			const parts: string[] = [];
			while (i + 1 < lines.length && (lines[i + 1].trim() === '' || /^\s/.test(lines[i + 1]))) {
				parts.push(lines[++i].trim());
			}
			fields[kv[1]] = parts.filter(p => p !== '').join(block[1] === '>' ? ' ' : '\n');
			continue;
		}
		if ((value.startsWith('"') && value.endsWith('"') || value.startsWith('\'') && value.endsWith('\'')) && value.length >= 2) {
			value = value.slice(1, -1);
		}
		fields[kv[1]] = value;
	}
	return { fields, bodyStart: match[0].length };
}

export function validateMetadata(fields: Record<string, string>, dirName: string): string | undefined {
	const { name, description } = fields;
	if (!name) {
		return 'missing frontmatter field "name"';
	}
	if (name.length > MAX_NAME_LENGTH || !NAME_PATTERN.test(name)) {
		return `invalid "name" (lowercase letters, digits and hyphens, max ${MAX_NAME_LENGTH})`;
	}
	if (name !== dirName) {
		return `"name" (${name}) must match its folder name (${dirName})`;
	}
	if (!description) {
		return 'missing frontmatter field "description"';
	}
	if (description.length > MAX_DESCRIPTION_LENGTH) {
		return `"description" exceeds ${MAX_DESCRIPTION_LENGTH} characters`;
	}
	return undefined;
}

function isInside(root: string, target: string): boolean {
	const rel = path.relative(root, target);
	return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

/**
 * Discovers `<root>/<skill>/SKILL.md` (one level deep) and validates metadata only.
 * Symlinks are skipped; oversized or invalid files are reported as issues, never loaded.
 */
export async function discoverSkills(root: string): Promise<DiscoveryResult> {
	const skills: SkillMetadata[] = [];
	const issues: SkillIssue[] = [];
	let entries: fs.Dirent[];
	try {
		entries = await fs.promises.readdir(root, { withFileTypes: true });
	} catch {
		return { skills, issues: [{ filePath: root, message: 'skills folder is not readable' }] };
	}
	const seen = new Set<string>();
	for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
		if (!entry.isDirectory()) {
			continue; // symlinks and files are ignored
		}
		const filePath = path.join(root, entry.name, 'SKILL.md');
		if (!isInside(root, filePath)) {
			continue;
		}
		let stat: fs.Stats;
		try {
			stat = await fs.promises.lstat(filePath);
		} catch {
			continue; // folder without SKILL.md
		}
		if (!stat.isFile()) {
			issues.push({ filePath, message: 'SKILL.md is not a regular file' });
			continue;
		}
		if (stat.size > MAX_SKILL_FILE_BYTES) {
			issues.push({ filePath, message: `SKILL.md exceeds ${MAX_SKILL_FILE_BYTES} bytes` });
			continue;
		}
		const parsed = parseFrontmatter(await fs.promises.readFile(filePath, 'utf8'));
		if (!parsed) {
			issues.push({ filePath, message: 'missing frontmatter' });
			continue;
		}
		const problem = validateMetadata(parsed.fields, entry.name);
		if (problem) {
			issues.push({ filePath, message: problem });
			continue;
		}
		if (seen.has(parsed.fields.name)) {
			issues.push({ filePath, message: `duplicate skill name ${parsed.fields.name}` });
			continue;
		}
		seen.add(parsed.fields.name);
		skills.push({ name: parsed.fields.name, description: parsed.fields.description, filePath });
	}
	return { skills, issues };
}

/** Loads the body (without frontmatter) of a previously discovered skill. Call only once authorized. */
export async function loadSkillBody(skill: SkillMetadata, root: string): Promise<string> {
	if (!isInside(root, skill.filePath) || path.basename(skill.filePath) !== 'SKILL.md') {
		throw new Error('skill path is outside the skills folder');
	}
	const stat = await fs.promises.lstat(skill.filePath);
	if (!stat.isFile() || stat.size > MAX_SKILL_FILE_BYTES) {
		throw new Error('skill file is not loadable');
	}
	const content = await fs.promises.readFile(skill.filePath, 'utf8');
	const parsed = parseFrontmatter(content);
	return parsed ? content.slice(parsed.bodyStart) : content;
}

/** A Markdown file of definitions (custom command, sub-agent): its name, frontmatter fields and body. */
export interface MarkdownDefinition {
	readonly name: string;
	readonly fields: Readonly<Record<string, string>>;
	readonly body: string;
	readonly filePath: string;
}

/**
 * Reads the `<dir>/*.md` files, sorted by name. The name is the `name` field or the file name, and must be
 * lowercase letters, digits and hyphens. Symlinks, oversized files and invalid names are skipped.
 * Like skills, their content is untrusted text: it never grants permissions.
 */
export async function readMarkdownDefinitions(dir: string): Promise<MarkdownDefinition[]> {
	const entries = await fs.promises.readdir(dir, { withFileTypes: true }).catch(() => []);
	const files = entries.filter(entry => entry.isFile() && entry.name.toLowerCase().endsWith('.md')).sort((a, b) => a.name.localeCompare(b.name));
	const definitions = await Promise.all(files.map(async (entry): Promise<MarkdownDefinition | undefined> => {
		const filePath = path.join(dir, entry.name);
		const stat = await fs.promises.lstat(filePath).catch(() => undefined);
		if (!stat?.isFile() || stat.size > MAX_SKILL_FILE_BYTES) {
			return undefined;
		}
		const content = await fs.promises.readFile(filePath, 'utf8');
		const parsed = parseFrontmatter(content);
		const fields = parsed?.fields ?? {};
		const name = (fields.name || entry.name.slice(0, -3)).toLowerCase();
		return name.length <= MAX_NAME_LENGTH && NAME_PATTERN.test(name) ? { name, fields, body: (parsed ? content.slice(parsed.bodyStart) : content).trim(), filePath } : undefined;
	}));
	return definitions.filter((definition): definition is MarkdownDefinition => definition !== undefined);
}

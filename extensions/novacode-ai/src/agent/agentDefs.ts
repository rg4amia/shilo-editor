/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Sub-agents, as in opencode and Claude Code: `explore` is built in, and each `<name>.md` file
// of an agents folder adds one. Its frontmatter gives a description (how the main agent picks
// it), the tools it may use, a step budget and optionally a deployment; its body is its system
// prompt. A sub-agent never gets more rights than the current permission mode, and its edits
// and commands go through the same approvals. No dependency on `vscode`.

import type { ToolDefinition } from '../azureClient';
import type { MarkdownDefinition } from '../skills/skillLoader';
import { APPROVAL_REQUIRED, TOOL_DEFINITIONS, isToolAllowed, requiresApproval, type AgentToolName, type PermissionMode } from './toolDefs.ts';

/** Agents folders inside the project and the home folder, by priority (the first agent of a name wins). */
export const AGENT_DIRS: readonly string[] = ['.shilo/agents', '.claude/agents', '.opencode/agents', '.opencode/agent'];

export const DEFAULT_SUBAGENT_STEPS = 12;
const MAX_SUBAGENT_STEPS = 50;
const MAX_AGENTS = 30;

export interface SubAgent {
	readonly name: string;
	readonly description: string;
	/** System prompt, completed by the shared sub-agent rules. */
	readonly prompt: string;
	/** Tools it may use (within the permission mode); undefined: the read-only tools. */
	readonly tools?: readonly AgentToolName[];
	readonly steps: number;
	/** Deployment to use instead of the conversation's. */
	readonly model?: string;
}

/** Tools a sub-agent never gets: no nested delegation, no plan or memory of the main conversation, no pictures it could not pass on. */
const SUBAGENT_HIDDEN: ReadonlySet<string> = new Set(['task', 'update_plan', 'remember', 'screenshot', 'ask_user']);

/** Claude Code tool names, so that `.claude/agents/*.md` files work as they are. */
const CLAUDE_TOOLS: Readonly<Record<string, readonly AgentToolName[]>> = {
	read: ['read_file', 'read_document'], grep: ['search'], glob: ['find_files'], ls: ['list_dir'],
	edit: ['edit_file'], multiedit: ['edit_file'], write: ['write_file'], bash: ['run_command'],
};

const TOOL_NAMES: ReadonlySet<string> = new Set(TOOL_DEFINITIONS.map(tool => tool.function.name));

export const EXPLORE_AGENT: SubAgent = {
	name: 'explore',
	description: 'Exploration en lecture seule d\'une zone du code : trouve les fichiers, lit le vrai code et rapporte des constats avec chemin:ligne.',
	prompt: `Tu es le sous-agent d'exploration de Shilo, en lecture seule.

Méthode
- Lis le vrai code avec les outils de lecture plutôt que de déduire d'après les noms de fichiers.
- Arrête-toi dès que tu peux répondre à la tâche, sans partir sur des pistes annexes.
- Ne modifie rien et ne propose pas de patch.

Rapport (court, dans la langue de la tâche)
1. Réponse : une à trois phrases qui répondent directement à la tâche.
2. Constats : une puce par fait, avec \`chemin:ligne\` et, si utile, l'extrait exact (trois lignes au plus).
3. Non vérifié : ce que tu n'as pas pu confirmer, et pourquoi (fichier introuvable, étapes épuisées…).`,
	steps: DEFAULT_SUBAGENT_STEPS,
};

/** Built-in worker: implements one independent part of the task; several run side by side. */
export const WORKER_AGENT: SubAgent = {
	name: 'worker',
	description: 'Implémente une partie indépendante de la tâche (fichiers précis, consigne autonome) : lit, modifie, vérifie, puis rapporte les fichiers changés. Plusieurs workers tournent en parallèle, sur des fichiers différents.',
	prompt: `Tu es un worker de Shilo : tu réalises une partie précise d'une tâche plus large, en parallèle d'autres workers.

Méthode
- Ne touche qu'aux fichiers de ta consigne. Si un fichier est réservé par un autre worker, ne force pas : signale-le dans ton rapport.
- Lis juste ce qu'il faut (groupe les lectures avec paths, patterns, queries), puis écris le code. Reproduis la structure des fichiers voisins.
- Vérifie ton travail (syntaxe, test ciblé si la consigne en donne un) avant de terminer.

Rapport (court, dans la langue de la tâche)
1. Fait : ce que tu as réalisé, en une à trois phrases.
2. Fichiers modifiés : un chemin par ligne.
3. Reste à faire ou à vérifier : ce que tu n'as pas pu terminer, et pourquoi.`,
	tools: ['find_files', 'read_file', 'list_dir', 'search', 'graph_query', 'read_document', 'edit_file', 'write_file', 'run_command'],
	steps: 25,
};

/**
 * The `tools` field: Shilo or Claude Code names separated by commas or spaces, optionally in `[…]`;
 * `*` or `all` for every tool. Undefined when absent or when no name is known.
 */
export function parseAgentTools(value: string | undefined): readonly AgentToolName[] | undefined {
	const names = (value ?? '').replace(/^\[|\]$/g, '').split(/[\s,]+/).map(name => name.replace(/^["']|["']$/g, '').trim()).filter(Boolean);
	if (names.some(name => name === '*' || name.toLowerCase() === 'all')) {
		return TOOL_DEFINITIONS.map(tool => tool.function.name as AgentToolName);
	}
	const tools = names.flatMap(name => TOOL_NAMES.has(name) ? [name as AgentToolName] : CLAUDE_TOOLS[name.toLowerCase()] ?? []);
	return tools.length ? [...new Set(tools)] : undefined;
}

/** Sub-agents from definitions in priority order, then `explore` unless redefined; invalid and duplicate ones are skipped. */
export function toSubAgents(definitions: readonly MarkdownDefinition[]): SubAgent[] {
	const agents = new Map<string, SubAgent>();
	for (const { name, fields, body } of definitions) {
		const description = fields.description?.replace(/\s+/g, ' ').trim();
		if (agents.has(name) || !description || !body) {
			continue;
		}
		const steps = Number.parseInt(fields.steps ?? fields.maxSteps ?? '', 10);
		agents.set(name, {
			name,
			description: description.slice(0, 300),
			prompt: body,
			tools: parseAgentTools(fields.tools),
			steps: Number.isFinite(steps) && steps > 0 ? Math.min(steps, MAX_SUBAGENT_STEPS) : DEFAULT_SUBAGENT_STEPS,
			model: fields.model && fields.model !== 'inherit' ? fields.model : undefined,
		});
	}
	for (const builtIn of [EXPLORE_AGENT, WORKER_AGENT]) {
		if (!agents.has(builtIn.name)) {
			agents.set(builtIn.name, builtIn);
		}
	}
	return [...agents.values()].slice(0, MAX_AGENTS);
}

/**
 * Tools offered to `agent` in `mode`: its own list (read-only tools by default), within what the mode allows.
 * When edits are free but commands need approval, the built-in worker gets no commands, so that
 * workers keep running in parallel instead of one at a time behind approval dialogs.
 */
export function subAgentTools(agent: SubAgent, mode: PermissionMode): ToolDefinition[] {
	const wanted = agent.tools ? new Set<string>(agent.tools) : undefined;
	const noCommands = agent === WORKER_AGENT && requiresApproval(mode, 'run_command') && !requiresApproval(mode, 'edit_file');
	return TOOL_DEFINITIONS.filter(tool => {
		const name = tool.function.name as AgentToolName;
		return !SUBAGENT_HIDDEN.has(name) && isToolAllowed(mode, name) && !(noCommands && name === 'run_command') && (wanted ? wanted.has(name) : !APPROVAL_REQUIRED.has(name));
	});
}

/** Whether `agent` may ask for approvals in `mode`; such agents run one at a time so that dialogs do not pile up. */
export function subAgentNeedsApproval(agent: SubAgent, mode: PermissionMode): boolean {
	return subAgentTools(agent, mode).some(tool => requiresApproval(mode, tool.function.name as AgentToolName));
}

/** Full system prompt of `agent`: its own prompt and the rules shared by every sub-agent. */
export function subAgentSystemPrompt(agent: SubAgent, tools: readonly ToolDefinition[]): string {
	return `${agent.prompt}

Règles de sous-agent
- Ton rapport est lu par l'agent principal, qui ne voit pas tes appels d'outils : tout ce qui compte doit figurer dans ta réponse finale.
- Tu disposes d'au plus ${agent.steps} étapes : vise juste et lance en parallèle les appels indépendants.
- Tes outils : ${tools.map(tool => tool.function.name).join(', ') || 'aucun'}. Les modifications et commandes restent soumises à l'accord de l'utilisateur.
- N'invente jamais un contenu de fichier, un nom de symbole ou une valeur. Chaque constat de ton rapport vient d'une sortie d'outil que tu as obtenue ; \`chemin:ligne\` seulement si tu as vu cette ligne.
- L'agent principal fera confiance à ton rapport : ce que tu n'as pas lu ou exécuté toi-même va dans « Non vérifié », jamais dans les constats. Recopie les résultats de commandes à l'identique.`;
}

/** One line per sub-agent, for the main agent's system prompt. */
export function subAgentsSummary(agents: readonly SubAgent[]): string {
	return agents.map(agent => `- ${agent.name}${agent.tools?.some(tool => APPROVAL_REQUIRED.has(tool)) ? ' (peut modifier)' : ''} : ${agent.description}`).join('\n');
}

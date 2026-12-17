/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Agent tool definitions and argument validation. No dependency on `vscode`.
// Model output is untrusted: every argument is validated before use.

import * as path from 'path';
import type { ToolDefinition } from '../azureClient';
import { BROWSER_ACTIONS, BROWSER_KEYS, parseBrowserSteps } from './browserSteps.ts';
import { LIGHTROOM_ACTIONS, settingsHelp } from './lightroomBridge.ts';

export type AgentToolName = 'create_document' | 'read_document' | 'graph_query' | 'use_skill' | 'find_files' | 'read_file' | 'list_dir' | 'search' | 'edit_file' | 'write_file' | 'run_command' | 'update_plan' | 'remember' | 'search_conversations' | 'db_query' | 'screenshot' | 'task' | 'browser' | 'lightroom' | 'ask_user' | 'task_output' | 'task_stop';

/** Tools that change the workspace or run code require the user's approval. */
export const APPROVAL_REQUIRED: ReadonlySet<AgentToolName> = new Set(['edit_file', 'write_file', 'run_command', 'create_document', 'browser', 'lightroom']);

/** Tools that only change files (as opposed to running code). */
const EDIT_TOOLS: ReadonlySet<AgentToolName> = new Set(['edit_file', 'write_file', 'create_document']);

/**
 * Permission modes, from the most to the least restrictive:
 * - plan: read-only exploration, the agent proposes a plan and changes nothing;
 * - spec: like plan, but the agent may write the specification documents under `.shilo/specs/` (no approval);
 * - ask: every edit and command asks for approval (default);
 * - acceptEdits: file edits are applied directly, commands still ask;
 * - full: nothing asks.
 */
export type PermissionMode = 'plan' | 'spec' | 'ask' | 'acceptEdits' | 'full';
export const PERMISSION_MODES: readonly PermissionMode[] = ['plan', 'spec', 'ask', 'acceptEdits', 'full'];

/** Folder holding the specification documents written in spec mode. */
export const SPEC_DIR = '.shilo/specs';

export function isPermissionMode(value: unknown): value is PermissionMode {
	return typeof value === 'string' && (PERMISSION_MODES as readonly string[]).includes(value);
}

/** Whether a tool may run at all in the given mode. */
export function isToolAllowed(mode: PermissionMode, name: AgentToolName): boolean {
	if (mode === 'spec') {
		return name === 'edit_file' || name === 'write_file' || !APPROVAL_REQUIRED.has(name);
	}
	return mode !== 'plan' || !APPROVAL_REQUIRED.has(name);
}

/** Whether `requested` is a Markdown document inside `.shilo/specs/<name>/` of `root` (the only place spec mode may write). */
export function isSpecDocument(root: string, requested: string): boolean {
	const resolved = resolveInside(root, requested);
	if (!resolved) {
		return false;
	}
	const relative = path.relative(root, resolved).split(path.sep).join('/');
	return new RegExp(`^${SPEC_DIR.replace(/[./]/g, '\\$&')}/[a-z0-9][a-z0-9._-]*/[a-z0-9][a-z0-9._-]*\\.md$`, 'i').test(relative);
}

/** Whether running the tool in the given mode needs an explicit approval from the user. */
export function requiresApproval(mode: PermissionMode, name: AgentToolName): boolean {
	if (!APPROVAL_REQUIRED.has(name) || mode === 'full' || mode === 'spec') {
		return false;
	}
	return !(mode === 'acceptEdits' && EDIT_TOOLS.has(name));
}

export type PlanStatus = 'pending' | 'in_progress' | 'completed';
export interface PlanStep { readonly step: string; readonly status: PlanStatus }
const PLAN_STATUSES: readonly string[] = ['pending', 'in_progress', 'completed'];
const MAX_PLAN_STEPS = 30;
export const MAX_ASK_QUESTIONS = 6;
const MAX_ASK_OPTIONS = 6;

export const MAX_READ_CHARS = 40_000;
export const MAX_OUTPUT_CHARS = 12_000;

/** Most items in one batched call (`paths`, `patterns`, `queries`). */
export const MAX_BATCH = 10;

/** Tools that accept a list instead of their single argument: singular name → plural name. */
export const BATCH_ARGS: Partial<Record<AgentToolName, { readonly single: string; readonly many: string }>> = {
	read_file: { single: 'path', many: 'paths' },
	search: { single: 'pattern', many: 'patterns' },
	find_files: { single: 'query', many: 'queries' },
};

const fn = (name: AgentToolName, description: string, properties: Record<string, object>, required: string[]): ToolDefinition => ({
	type: 'function',
	function: { name, description, parameters: { type: 'object', properties, required, additionalProperties: false } },
});

export const TOOL_DEFINITIONS: readonly ToolDefinition[] = [
	fn('create_document', 'Crée un vrai fichier Word (.docx), PDF (.pdf) ou Excel (.xlsx) selon l\'extension du chemin. Pour docx et pdf, content est du markdown : un seul « # Titre » (page de titre, la ligne suivante devient le sous-titre) puis des sections ##/###, **gras**, *italique*, `code`, [liens](https://…), listes (imbriquées par 2 espaces ; « Libellé : texte » met le libellé en gras), tableaux | (en-tête coloré ; <br> pour aller à la ligne dans une cellule), encadrés > (points d\'attention), blocs de code, <!-- toc --> pour un sommaire Word, <!-- pagebreak --> pour un saut de page. Pour xlsx, content est du JSON {"sheets":[{"name":"Feuille1","rows":[["Nom","Note"],["Ana",15],["Moyenne","=AVERAGE(B2:B2)"]]}]} ; les textes commençant par = sont des formules. Demande l\'accord de l\'utilisateur.', {
		path: { type: 'string', description: 'Chemin relatif se terminant par .docx, .pdf ou .xlsx.' },
		content: { type: 'string' },
	}, ['path', 'content']),
	fn('read_document', 'Lit le texte d\'un fichier Word (.docx), PDF (.pdf) ou Excel (.xlsx) du projet.', { path: { type: 'string', description: 'Chemin relatif.' } }, ['path']),
	fn('graph_query', 'Interroge le graphe de connaissances graphify du projet (relations entre fichiers, classes, fonctions). À utiliser EN PREMIER, avant find_files et search, pour localiser des fichiers, comprendre l\'architecture ou trouver ce qui dépend de quoi.', {
		query: { type: 'string', description: 'Question ou noms de symboles, ex. "Booking cancellation".' },
		mode: { type: 'string', enum: ['query', 'explain'], description: '"explain" détaille un nœud précis (défaut "query").' },
	}, ['query']),
	fn('use_skill', 'Charge les instructions détaillées d\'une compétence listée dans le prompt (revue de code, débogage, design…). Appelle-la dès qu\'une compétence correspond à la demande, puis suis ses instructions.', {
		name: { type: 'string', description: 'Nom exact de la compétence.' },
	}, ['name']),
	fn('find_files', 'Retrouve des fichiers du projet par nom ou fragment de chemin grâce à l\'index (ex. "BookingMessage controller"). À utiliser avant read_file quand le chemin exact est inconnu. Plusieurs recherches d\'un coup avec queries.', {
		query: { type: 'string', description: 'Un ou plusieurs mots du nom ou du chemin.' },
		queries: { type: 'array', items: { type: 'string' }, maxItems: MAX_BATCH, description: 'Plusieurs requêtes à la fois (au lieu de query).' },
	}, []),
	fn('read_file', 'Lit un ou plusieurs fichiers du projet (chemins relatifs à la racine). Retourne le contenu avec numéros de ligne. Pour lire plusieurs fichiers, passe-les tous dans paths en un seul appel.', {
		path: { type: 'string', description: 'Chemin relatif.' },
		paths: { type: 'array', items: { type: 'string' }, maxItems: MAX_BATCH, description: 'Plusieurs fichiers à lire en entier d\'un coup (au lieu de path).' },
		offset: { type: 'integer', description: 'Première ligne (1 par défaut).' },
		limit: { type: 'integer', description: 'Nombre de lignes max.' },
	}, []),
	fn('list_dir', 'Liste le contenu d\'un dossier du projet.', { path: { type: 'string', description: 'Chemin relatif ("." pour la racine).' } }, ['path']),
	fn('search', 'Recherche une expression régulière dans les fichiers du projet (grep). Plusieurs recherches d\'un coup avec patterns.', {
		pattern: { type: 'string', description: 'Expression régulière étendue.' },
		patterns: { type: 'array', items: { type: 'string' }, maxItems: MAX_BATCH, description: 'Plusieurs expressions cherchées séparément, en un seul appel (au lieu de pattern).' },
		path: { type: 'string', description: 'Dossier ou fichier où chercher (défaut ".").' },
	}, []),
	fn('edit_file', 'Remplace old_string par new_string dans un fichier. old_string doit être unique, sauf avec replace_all. Les espaces de fin de ligne, les fins de ligne CRLF et les guillemets ou tirets typographiques sont tolérés. Demande l\'accord de l\'utilisateur.', {
		path: { type: 'string' }, old_string: { type: 'string', description: 'Texte à remplacer, copié du fichier, avec assez de contexte pour être unique.' }, new_string: { type: 'string', description: 'Texte de remplacement (différent de old_string).' },
		replace_all: { type: 'boolean', description: 'Remplacer toutes les occurrences (renommage). Défaut false.' },
	}, ['path', 'old_string', 'new_string']),
	fn('write_file', 'Crée ou remplace un fichier avec le contenu donné. Demande l\'accord de l\'utilisateur.', {
		path: { type: 'string' }, content: { type: 'string' },
	}, ['path', 'content']),
	fn('run_command', 'Exécute une commande shell (zsh) à la racine du projet : tests, build, artisan, git… Enchaîne plusieurs commandes de lecture dans un seul appel (ls … && grep -n … && sed -n \'1,80p\' …) pour explorer en une étape. Les commandes qui ne font que lire s\'exécutent sans demande ; les autres demandent l\'accord de l\'utilisateur. Au-delà de 5 min, la commande n\'est pas tuée : elle passe en tâche de fond. Pour un serveur (npm run dev, php artisan serve, flutter run), un watcher, ou une commande longue (suite de tests complète, build, génération) dont tu n\'as pas besoin du résultat immédiatement, mets run_in_background à true : tu reçois un identifiant (bg-1…), tu continues ton travail, et tu es prévenu automatiquement à la fin. N\'utilise jamais &, nohup ni sleep pour attendre.', {
		command: { type: 'string' },
		run_in_background: { type: 'boolean', description: 'Lancer en tâche de fond et rendre la main tout de suite (défaut false). Consulter ensuite avec task_output, arrêter avec task_stop.' },
		description: { type: 'string', description: 'Ce que fait la commande, en quelques mots, affiché à l\'utilisateur (ex. « Routes, menu et champs date du calendrier »).' },
	}, ['command']),
	fn('task_output', 'Lit l\'état (en cours, terminée, code de sortie, durée) et les dernières lignes de sortie d\'une tâche de fond lancée par run_command avec run_in_background. wait_seconds attend la fin de la tâche (au plus 600 s) avant de répondre : utilise-le quand tu ne peux plus avancer sans son résultat, au lieu d\'appeler task_output en boucle.', {
		id: { type: 'string', description: 'Identifiant de la tâche (ex. bg-1).' },
		wait_seconds: { type: 'number', description: 'Attendre la fin de la tâche jusqu\'à ce nombre de secondes (0 par défaut, 600 au plus).' },
		lines: { type: 'number', description: 'Nombre de dernières lignes de sortie (40 par défaut, 400 au plus).' },
	}, ['id']),
	fn('task_stop', 'Arrête une tâche de fond lancée par run_command avec run_in_background (et ses processus enfants), par exemple un serveur de développement devenu inutile.', {
		id: { type: 'string', description: 'Identifiant de la tâche (ex. bg-1).' },
	}, ['id']),
	fn('remember', 'Enregistre dans la mémoire permanente du projet (.shilo/memory.md) un fait durable utile aux prochaines conversations : commande de build ou de test, architecture, convention, piège rencontré, préférence ou décision de l\'utilisateur. Une phrase courte et autonome par appel ; jamais de secret.', {
		fact: { type: 'string', description: 'Le fait à retenir (une phrase).' },
	}, ['fact']),
	fn('search_conversations', 'Cherche dans les conversations passées sur ce projet (demandes, réponses, décisions). À utiliser quand l\'utilisateur fait référence à un travail antérieur (« comme la dernière fois », « le plan précédent »…).', {
		query: { type: 'string', description: 'Mots-clés.' },
	}, ['query']),
	fn('db_query', 'Exécute UNE requête SQL en LECTURE SEULE (SELECT, SHOW, DESCRIBE, EXPLAIN, WITH) sur la base du projet, configurée par le .env (MySQL/MariaDB/PostgreSQL). À utiliser pour vérifier les données réelles d\'un cas précis (statuts, dates, clés étrangères) au lieu de supposer. Ajoute toujours un WHERE et un LIMIT.', {
		sql: { type: 'string', description: 'Une seule instruction de lecture.' },
	}, ['sql']),
	fn('screenshot', 'Prend une capture d\'écran d\'une page locale (localhost, 127.0.0.1, *.test, *.local) avec un navigateur headless et te la montre. À utiliser après une modification d\'interface pour vérifier le rendu. La capture réutilise le profil du navigateur de Shilo : une page derrière une connexion n\'est visible que si l\'utilisateur s\'est connecté une fois avec /connexion.', {
		url: { type: 'string', description: 'URL http(s) locale.' },
		full_page: { type: 'boolean', description: 'Capturer toute la hauteur de la page (défaut false).' },
	}, ['url']),
	fn('task', 'Délègue une tâche à un sous-agent qui a son propre contexte et te renvoie uniquement sa synthèse. agent choisit le sous-agent parmi ceux listés dans le prompt (défaut "explore" : exploration en lecture seule). Plusieurs task dans le même message s\'exécutent en parallèle : utilise-les pour étudier plusieurs zones indépendantes du code.', {
		task: { type: 'string', description: 'Consigne précise et autonome : le sous-agent ne voit pas la conversation.' },
		agent: { type: 'string', description: 'Nom du sous-agent (défaut "explore").' },
	}, ['task']),
	fn('browser', 'Pilote un vrai navigateur headless sur une page LOCALE (localhost, *.test, *.local) pour la tester comme un utilisateur : suite d\'étapes exécutées dans l\'ordre, arrêt à la première erreur (avec capture). Actions : goto {url} (se connecte tout seul si l\'utilisateur a enregistré des identifiants avec /connexion : tu ne les vois jamais), login, click {selector | text}, type {selector, text, submit?}, press {key}, wait_for {selector | text, timeout_ms?}, wait {ms}, expect_text {text}, expect_no_text {text}, expect_selector {selector}, snapshot (liste les éléments interactifs et le texte visible : à faire d\'abord pour connaître la page), screenshot {full_page?}, viewport {width, height}. Retourne le verdict par étape, les erreurs console et les requêtes en échec, et joint les captures. Demande l\'accord de l\'utilisateur. Ne supprime ni ne modifie de données réelles sans demande explicite.', {
		steps: {
			type: 'array',
			description: '1 à 40 étapes.',
			items: {
				type: 'object',
				properties: {
					action: { type: 'string', enum: BROWSER_ACTIONS },
					url: { type: 'string' },
					selector: { type: 'string', description: 'Sélecteur CSS.' },
					text: { type: 'string', description: 'Texte visible (click, wait_for, expect_*) ou texte à saisir (type).' },
					key: { type: 'string', enum: BROWSER_KEYS },
					submit: { type: 'boolean' },
					full_page: { type: 'boolean' },
					ms: { type: 'number' },
					timeout_ms: { type: 'number' },
					width: { type: 'number' },
					height: { type: 'number' },
				},
				required: ['action'],
				additionalProperties: false,
			},
		},
	}, ['steps']),
	fn('lightroom', `Pilote Lightroom Classic local via le plugin Shilo, sans réseau. Pour une photo : action "selection", puis "apply" avec les réglages demandés, ou "presets" puis "preset". Pour un dossier ou tout le catalogue : "folders" liste les dossiers (chemins exacts), "catalog" compte les photos (avec folder pour un dossier), puis "batch" (avec folder pour se limiter à ce dossier, sous-dossiers inclus) avec soit des réglages communs, soit un preset exact ; batch applique la même retouche à toutes les photos (vidéos exclues) et exporte en JPEG dans ~/Pictures/Shilo-Export/<date-heure>, sans écraser les fichiers existants. Avant batch, montre le nombre et la retouche, puis demande l'accord de l'utilisateur. Les réglages personnalisés selon l'image ne sont pas disponibles : Shilo n'analyse pas les pixels des photos. "status" vérifie la connexion. Réglages acceptés : ${settingsHelp()}.`, {
		action: { type: 'string', enum: LIGHTROOM_ACTIONS, description: 'Action à faire dans Lightroom Classic.' },
		settings: { type: 'object', description: 'Réglages à appliquer (action apply) : { "Exposure2012": 0.5, "Temperature": 5500 }.' },
		preset: { type: 'string', description: 'Nom exact du preset (action preset ou batch).' },
		folder: { type: 'string', description: 'Chemin exact (ou nom unique) d\'un dossier du catalogue, actions catalog et batch ; absent = tout le catalogue.' },
		history_name: { type: 'string', description: 'Nom de l\'étape dans l\'historique Lightroom (actions apply et batch), ex. « Shilo : tons chauds ».' },
	}, ['action']),
	fn('ask_user', 'Pose à l\'utilisateur une ou plusieurs questions à choix dans un formulaire, puis attend ses réponses (le résultat de l\'outil). À utiliser pour les décisions que tu ne peux pas prendre seul (paquets à installer, option d\'architecture, périmètre) au lieu de les écrire en texte. 2 à 5 options courtes par question, ton choix recommandé en premier ; l\'utilisateur peut aussi répondre librement.', {
		questions: {
			type: 'array',
			description: `1 à ${MAX_ASK_QUESTIONS} questions.`,
			items: {
				type: 'object',
				properties: {
					question: { type: 'string', description: 'Question complète et précise.' },
					options: {
						type: 'array',
						items: {
							type: 'object',
							properties: { label: { type: 'string', description: 'Choix court (1 à 6 mots).' }, description: { type: 'string', description: 'Conséquence du choix, une phrase.' } },
							required: ['label'],
							additionalProperties: false,
						},
					},
					multiple: { type: 'boolean', description: 'true si plusieurs choix peuvent être cochés.' },
				},
				required: ['question', 'options'],
				additionalProperties: false,
			},
		},
	}, ['questions']),
	fn('update_plan', 'Affiche ou met à jour la liste des étapes de la tâche en cours (visible par l\'utilisateur). À utiliser pour toute tâche de plus de deux étapes : envoie la liste complète à chaque fois, avec au plus une étape in_progress.', {
		steps: {
			type: 'array',
			items: {
				type: 'object',
				properties: { step: { type: 'string' }, status: { type: 'string', enum: PLAN_STATUSES } },
				required: ['step', 'status'],
				additionalProperties: false,
			},
		},
	}, ['steps']),
];

export interface AskOption { readonly label: string; readonly description?: string }
export interface AskQuestion { readonly id: string; readonly question: string; readonly options: readonly AskOption[]; readonly multiple: boolean }
/** One answer of the form: the options picked and an optional free text. */
export interface AskAnswer { readonly id: string; readonly choices: readonly string[]; readonly other?: string }

/** Validates the questions of an `ask_user` call (model output: untrusted, bounded). */
export function parseAskQuestions(value: unknown): AskQuestion[] | undefined {
	if (!Array.isArray(value) || value.length === 0 || value.length > MAX_ASK_QUESTIONS) {
		return undefined;
	}
	const questions: AskQuestion[] = [];
	for (const [index, item] of value.entries()) {
		const question = (item as { question?: unknown } | null)?.question;
		const rawOptions = (item as { options?: unknown } | null)?.options;
		if (typeof question !== 'string' || !question.trim() || !Array.isArray(rawOptions)) {
			return undefined;
		}
		const options: AskOption[] = [];
		for (const option of rawOptions.slice(0, MAX_ASK_OPTIONS)) {
			const label = (option as { label?: unknown } | null)?.label;
			const description = (option as { description?: unknown } | null)?.description;
			if (typeof label === 'string' && label.trim() && !options.some(o => o.label === label.trim().slice(0, 120))) {
				options.push(typeof description === 'string' && description.trim() ? { label: label.trim().slice(0, 120), description: description.trim().slice(0, 300) } : { label: label.trim().slice(0, 120) });
			}
		}
		questions.push({ id: `q${index + 1}`, question: question.trim().slice(0, 500), options, multiple: (item as { multiple?: unknown }).multiple === true });
	}
	return questions;
}

/** Validates the answers sent back by the panel against the questions asked. */
export function parseAskAnswers(questions: readonly AskQuestion[], value: unknown): AskAnswer[] | undefined {
	if (!Array.isArray(value)) {
		return undefined;
	}
	return questions.map(question => {
		const raw = value.find(entry => (entry as { id?: unknown } | null)?.id === question.id) as { choices?: unknown; other?: unknown } | undefined;
		const labels = new Set(question.options.map(option => option.label));
		const choices = Array.isArray(raw?.choices) ? raw.choices.filter((choice): choice is string => typeof choice === 'string' && labels.has(choice)) : [];
		const other = typeof raw?.other === 'string' ? raw.other.trim().slice(0, 2000) : '';
		return { id: question.id, choices: question.multiple ? [...new Set(choices)] : choices.slice(0, 1), ...(other ? { other } : {}) };
	});
}

/** The answers as the model reads them: one line per question. */
export function formatAskAnswers(questions: readonly AskQuestion[], answers: readonly AskAnswer[]): string {
	const lines = questions.map(question => {
		const answer = answers.find(entry => entry.id === question.id);
		const parts = [...(answer?.choices ?? []), ...(answer?.other ? [`« ${answer.other} »`] : [])];
		return `- ${question.question}\n  → ${parts.length ? parts.join(' + ') : 'sans réponse : à toi de choisir l\'option la plus prudente et de le signaler'}`;
	});
	return `Réponses de l'utilisateur :\n${lines.join('\n')}`;
}

/** The tool definitions offered to the model in the given mode. */
export function toolsForMode(mode: PermissionMode): readonly ToolDefinition[] {
	return TOOL_DEFINITIONS.filter(t => isToolAllowed(mode, t.function.name as AgentToolName));
}

/** Validates the steps of an `update_plan` call. */
export function parsePlanSteps(value: unknown): PlanStep[] | undefined {
	if (!Array.isArray(value) || value.length === 0 || value.length > MAX_PLAN_STEPS) {
		return undefined;
	}
	const steps: PlanStep[] = [];
	for (const item of value) {
		const step = (item as { step?: unknown } | null)?.step;
		const status = (item as { status?: unknown } | null)?.status;
		if (typeof step !== 'string' || !step.trim() || typeof status !== 'string' || !PLAN_STATUSES.includes(status)) {
			return undefined;
		}
		steps.push({ step: step.trim().slice(0, 200), status: status as PlanStatus });
	}
	return steps;
}

/** Tool rounds without update_plan after which the agent is reminded to keep its plan in sync. */
export const PLAN_REMINDER_ROUNDS = 6;

/**
 * Whether the agent must sync its plan before ending its turn: a step still in progress (the work
 * stopped), or, outside the read-only modes, a plan changed this turn and left half done.
 */
export function planNeedsSync(plan: readonly PlanStep[] | undefined, mode: PermissionMode, updatedThisTurn: boolean): boolean {
	if (!plan?.length) {
		return false;
	}
	if (plan.some(step => step.status === 'in_progress')) {
		return true;
	}
	return updatedThisTurn && mode !== 'plan' && mode !== 'spec' && plan.some(step => step.status === 'pending') && plan.some(step => step.status === 'completed');
}

/** The plan once the turn is over: no step is left in progress (it is paused, waiting for the next message). */
export function settlePlan(plan: readonly PlanStep[]): PlanStep[] {
	return plan.map(step => step.status === 'in_progress' ? { step: step.step, status: 'pending' } : step);
}

/** Message asking the agent to sync its plan before ending. */
export const PLAN_SYNC_PROMPT = '[Synchronisation du plan] Avant de terminer, appelle update_plan avec les statuts réels : completed pour chaque étape réellement faite (et vérifiée), et plus aucune étape in_progress. S\'il reste une étape que tu peux faire maintenant sans attendre l\'utilisateur, fais-la. Si tu attends sa réponse, laisse les étapes restantes en pending. Ta réponse précédente est déjà affichée : n\'ajoute ensuite du texte que si tu as fait du travail en plus.';

/** Appended to a tool result when the plan has not been updated for a while. */
export const PLAN_REMINDER = '[Rappel : ton plan n\'a pas été mis à jour depuis plusieurs étapes. Si une étape est terminée, appelle update_plan pour la cocher et passer la suivante en in_progress.]';

export type ParsedCall =
	| { readonly ok: true; readonly name: AgentToolName; readonly args: Record<string, unknown> }
	| { readonly ok: false; readonly error: string };

const NAMES = new Set<string>(TOOL_DEFINITIONS.map(t => t.function.name));
const STRING_ARGS: Record<AgentToolName, readonly string[]> = {
	create_document: ['path', 'content'], read_document: ['path'], graph_query: ['query'], use_skill: ['name'], find_files: ['query'], read_file: ['path'], list_dir: ['path'], search: ['pattern'], edit_file: ['path', 'old_string', 'new_string'], write_file: ['path', 'content'], run_command: ['command'], update_plan: [], remember: ['fact'], search_conversations: ['query'], db_query: ['sql'], screenshot: ['url'], task: ['task'], browser: [], lightroom: ['action'], ask_user: [], task_output: ['id'], task_stop: ['id'],
};

export function parseToolCall(name: string, rawArguments: string): ParsedCall {
	if (!NAMES.has(name)) {
		return { ok: false, error: `Outil inconnu : ${name.slice(0, 40)}.` };
	}
	let args: unknown;
	try {
		args = JSON.parse(rawArguments || '{}');
	} catch {
		return { ok: false, error: 'Arguments JSON invalides.' };
	}
	if (typeof args !== 'object' || args === null || Array.isArray(args)) {
		return { ok: false, error: 'Les arguments doivent être un objet.' };
	}
	const record = args as Record<string, unknown>;
	const batch = BATCH_ARGS[name as AgentToolName];
	const many = batch ? record[batch.many] : undefined;
	if (batch && many !== undefined && typeof record[batch.single] !== 'string') {
		if (!Array.isArray(many) || many.length === 0 || many.length > MAX_BATCH || !many.every(item => typeof item === 'string')) {
			return { ok: false, error: `${batch.many} doit être une liste de 1 à ${MAX_BATCH} textes.` };
		}
		return { ok: true, name: name as AgentToolName, args: record };
	}
	for (const key of STRING_ARGS[name as AgentToolName]) {
		if (typeof record[key] !== 'string') {
			return { ok: false, error: `Argument « ${key} » manquant ou non textuel.` };
		}
	}
	if (name === 'browser') {
		const parsed = parseBrowserSteps(record.steps);
		if (!parsed.ok) {
			return { ok: false, error: parsed.error };
		}
	}
	if (name === 'update_plan' && !parsePlanSteps(record.steps)) {
		return { ok: false, error: 'steps doit être une liste (1 à 30) de { step, status: pending | in_progress | completed }.' };
	}
	return { ok: true, name: name as AgentToolName, args: record };
}

/**
 * Resolves a model-supplied path inside `root`. Returns undefined when it escapes the root
 * (absolute outside, `..`). Symlinks are checked separately by the caller with realpath.
 */
export function resolveInside(root: string, requested: string): string | undefined {
	if (requested.includes('\0')) {
		return undefined;
	}
	const resolved = path.resolve(root, requested);
	const relative = path.relative(root, resolved);
	return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative)) ? resolved : undefined;
}

/** Folders never opened to reading even when named: the whole disk, system folders, the home folder itself. */
const UNREADABLE_FOLDERS = /^\/(?:$|etc|private|var|usr|bin|sbin|System|Library|Volumes|dev|opt|cores)(?:\/|$)|(?:^|\/)\.(?:ssh|gnupg|aws|kube|docker|config)(?:\/|$)/;

/**
 * Absolute paths written by the user in a message (`/Applications/MAMP/htdocs/e-aej`, `~/projets/api`),
 * candidates for read-only access outside the project. Trailing punctuation is dropped; `home`
 * expands `~`. System folders, the home folder itself and dot-config folders are excluded.
 */
export function namedFolders(text: string, home: string): string[] {
	const found = new Set<string>();
	for (const match of text.matchAll(/(?<=^|[\s"'`(«:=])(?<raw>~?\/[^\s"'`()<>«»,;]+)/g)) {
		let raw = match.groups!.raw.replace(/[.:!?]+$/, '');
		if (raw.startsWith('~/')) {
			raw = path.join(home, raw.slice(2));
		} else if (raw.startsWith('~')) {
			continue;
		}
		const resolved = path.resolve(raw);
		const tooBroad = resolved.split('/').filter(Boolean).length < 2 || resolved === path.resolve(home);
		const insideHome = resolved.startsWith(`${home}/`);
		if (raw.includes('\0') || tooBroad || (!insideHome && UNREADABLE_FOLDERS.test(resolved)) || (insideHome && UNREADABLE_FOLDERS.test(`/${path.relative(home, resolved)}`))) {
			continue;
		}
		found.add(resolved);
	}
	return [...found];
}

/** `requested` (absolute) when it lies inside one of the extra read-only `folders`, else undefined. */
export function resolveInFolders(folders: Iterable<string>, requested: string): string | undefined {
	if (!path.isAbsolute(requested)) {
		return undefined;
	}
	for (const folder of folders) {
		const inside = resolveInside(folder, requested);
		if (inside) {
			return inside;
		}
	}
	return undefined;
}

/** Edit distance between two strings (insertions, deletions, substitutions). */
function editDistance(a: string, b: string): number {
	let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
	for (let i = 1; i <= a.length; i++) {
		const current = [i];
		for (let j = 1; j <= b.length; j++) {
			current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
		}
		previous = current;
	}
	return previous[b.length];
}

/**
 * Names of `names` close to `target`, best first: same name with another case or extension,
 * a few typos away, or one containing the other. Used to answer a missing path with suggestions.
 */
export function similarNames(names: readonly string[], target: string, max = 3): string[] {
	const wanted = target.toLowerCase();
	const stem = (name: string) => name.replace(/\.[^.]*$/, '');
	const tolerance = Math.max(2, Math.floor(wanted.length / 4));
	return names
		.map(name => {
			const candidate = name.toLowerCase();
			if (candidate === wanted || stem(candidate) === stem(wanted)) {
				return { name, score: 0 };
			}
			const distance = editDistance(candidate, wanted);
			if (distance <= tolerance) {
				return { name, score: distance };
			}
			const [candidateStem, wantedStem] = [stem(candidate), stem(wanted)];
			const contained = (candidateStem.length >= 5 && wanted.includes(candidateStem)) || (wantedStem.length >= 5 && candidate.includes(wantedStem));
			return contained ? { name, score: tolerance + 1 } : undefined;
		})
		.filter((entry): entry is { name: string; score: number } => entry !== undefined)
		.sort((a, b) => a.score - b.score || a.name.localeCompare(b.name))
		.slice(0, max)
		.map(entry => entry.name);
}

export function truncateOutput(text: string, max = MAX_OUTPUT_CHARS): string {
	return text.length > max ? `${text.slice(0, max)}\n[… sortie tronquée, ${text.length - max} caractères omis]` : text;
}

export function withLineNumbers(content: string, offset = 1, limit = Number.MAX_SAFE_INTEGER): string {
	const start = Math.max(1, Math.floor(offset));
	const lines = content.split('\n').slice(start - 1, start - 1 + Math.max(1, Math.floor(limit)));
	return lines.map((line, i) => `${start + i}\t${line}`).join('\n');
}

/** Counts non-overlapping occurrences. */
export function countOccurrences(haystack: string, needle: string): number {
	if (!needle) {
		return 0;
	}
	let count = 0;
	for (let i = haystack.indexOf(needle); i >= 0; i = haystack.indexOf(needle, i + needle.length)) {
		count++;
	}
	return count;
}

export const DOCUMENT_EXTENSIONS: readonly string[] = ['.docx', '.pdf', '.xlsx'];

export function documentExtension(requested: string): string | undefined {
	const ext = path.extname(requested).toLowerCase();
	return DOCUMENT_EXTENSIONS.includes(ext) ? ext : undefined;
}

export type SpecPhase = 'requirements' | 'design' | 'tasks';

/** Most advanced spec document among the files changed in a turn (tasks > design > requirements), if any. */
export function specProgress(changedFiles: readonly string[]): { readonly name: string; readonly phase: SpecPhase } | undefined {
	const order: readonly SpecPhase[] = ['requirements', 'design', 'tasks'];
	let best: { name: string; phase: SpecPhase } | undefined;
	for (const file of changedFiles) {
		const match = /^\.shilo\/specs\/(?<name>[^/]+)\/(?<phase>requirements|design|tasks)\.md$/.exec(file);
		if (match?.groups) {
			const phase = match.groups.phase as SpecPhase;
			if (!best || order.indexOf(phase) >= order.indexOf(best.phase)) {
				best = { name: match.groups.name, phase };
			}
		}
	}
	return best;
}

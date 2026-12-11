/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Chat options shared by the panel and the extension: slash commands, @-mentions,
// reasoning effort and project instruction files. No dependency on `vscode`.

import { CONTEXT_MENTION_NAMES, type ContextMentionName } from './contextMentions.ts';

/** What a slash command does: run in the panel, or expand into a prompt sent to the agent. */
export type SlashKind = 'panel' | 'prompt';

export interface SlashCommand {
	readonly name: string;
	readonly description: string;
	readonly kind: SlashKind;
}

export const SLASH_COMMANDS: readonly SlashCommand[] = [
	{ name: 'help', description: 'Liste les commandes et raccourcis', kind: 'panel' },
	{ name: 'new', description: 'Nouvelle conversation', kind: 'panel' },
	{ name: 'clear', description: 'Efface la conversation en cours', kind: 'panel' },
	{ name: 'compact', description: 'Résume la conversation pour libérer du contexte', kind: 'panel' },
	{ name: 'history', description: 'Reprendre une conversation précédente', kind: 'panel' },
	{ name: 'undo', description: 'Annuler les modifications du dernier message', kind: 'panel' },
	{ name: 'diff', description: 'Afficher les modifications en cours du dépôt git', kind: 'panel' },
	{ name: 'map', description: 'Afficher la carte des symboles du projet (repo map)', kind: 'panel' },
	{ name: 'plan', description: 'Mode Plan : explorer et proposer sans rien modifier', kind: 'panel' },
	{ name: 'spec', description: 'Mode Spec : exigences, conception et tâches validées avant d\'implémenter (/spec <fonctionnalité>)', kind: 'panel' },
	{ name: 'connexion', description: 'Enregistrer vos identifiants d\'un site local : Shilo s\'y connecte seul pour tester (/connexion <url>, /connexion oublier <url>)', kind: 'panel' },
	{ name: 'navigateur', description: 'Ouvrir le navigateur de Shilo pour une connexion manuelle (SSO, double authentification) : /navigateur <url>', kind: 'panel' },
	{ name: 'mode', description: 'Changer le mode de permission', kind: 'panel' },
	{ name: 'model', description: 'Choisir le déploiement (modèle)', kind: 'panel' },
	{ name: 'effort', description: 'Choisir l\'effort de raisonnement', kind: 'panel' },
	{ name: 'memory', description: 'Ouvrir la mémoire Shilo du projet (/memory instructions : AGENTS.md)', kind: 'panel' },
	{ name: 'attach', description: 'Joindre des fichiers', kind: 'panel' },
	{ name: 'config', description: 'Configuration Azure OpenAI et outils', kind: 'panel' },
	{ name: 'projet', description: 'Concevoir et construire un projet complet avec le harness : spécification, tâches, implémentation avec les skills, validation (/projet <idée>)', kind: 'prompt' },
	{ name: 'init', description: 'Analyser le projet et créer AGENTS.md', kind: 'prompt' },
	{ name: 'review', description: 'Revoir les modifications non commitées', kind: 'prompt' },
	{ name: 'explain', description: 'Expliquer le fichier ou la sélection active', kind: 'prompt' },
	{ name: 'fix', description: 'Corriger les problèmes du fichier actif', kind: 'prompt' },
	{ name: 'tests', description: 'Écrire ou compléter les tests', kind: 'prompt' },
	{ name: 'context', description: 'Joindre le contexte de l\'éditeur : problems, terminal, git-changes, url <adresse>', kind: 'prompt' },
	{ name: 'commit', description: 'Proposer un message de commit pour les changements', kind: 'prompt' },
];

const PROMPTS: Record<string, string> = {
	projet: 'Conçois et construis un projet complet en suivant la compétence project-harness (charge-la avec use_skill si ce n\'est pas déjà fait) : clarifier, écrire requirements.md, design.md et tasks.md dans .shilo/specs/, générer le squelette, implémenter tâche par tâche avec les bonnes compétences, valider avec des preuves (tests, lint, build), puis rapporter. Coche chaque tâche dans tasks.md seulement après vérification. Le projet à réaliser :',
	init: 'Analyse ce projet (structure, langages, commandes de build et de test, conventions de code, architecture) puis crée à la racine un fichier AGENTS.md concis qui servira d\'instructions permanentes pour les agents de code. S\'il existe déjà, améliore-le sans perdre son contenu utile.',
	review: 'Fais une revue de code des modifications non commitées : lance `git status` et `git diff` (et `git diff --staged`), lis le code concerné, puis donne une liste priorisée de problèmes concrets (fichier:ligne, pourquoi, correctif). Ne modifie rien sans me le demander.',
	explain: 'Explique clairement le code du fichier ou de la sélection joint(e) : rôle, fonctionnement, points d\'attention.',
	fix: 'Trouve et corrige les bugs et problèmes du fichier ou de la sélection joint(e), puis vérifie avec les tests ou le linter si c\'est pertinent.',
	test: 'Lance la commande de test indiquée (sans commande, celle du projet d\'après AGENTS.md ou package.json) avec run_command, lis les échecs, corrige le code responsable, puis relance jusqu\'à ce que les tests passent. Ne désactive ni ne modifie un test pour le faire passer ; si l\'échec vient du test lui-même, explique-le. Commande :',
	tests: 'Écris ou complète les tests unitaires du code joint (ou de la zone indiquée), en suivant les conventions de test existantes du projet, puis lance-les.',
	commit: 'Lance `git status` et `git diff --staged` (ou `git diff` si rien n\'est indexé) et propose un message de commit clair (titre court + corps). Ne commite pas.',
	context: 'Analyse le contexte joint à ce message (problèmes de l\'éditeur, dernière sortie de commande, modifications git ou page web) et aide-moi à partir de lui. Contexte demandé :',
};

/** Prompt commands that benefit from the active file being attached. */
export const CONTEXT_PROMPTS: ReadonlySet<string> = new Set(['explain', 'fix', 'tests']);

/**
 * Expands `/name extra text` into the agent prompt. Returns undefined when `text` is not a prompt command.
 */
export function expandSlashPrompt(text: string): { readonly name: string; readonly prompt: string } | undefined {
	const match = /^\/(?<name>[a-z]+)(?:\s+(?<rest>[\s\S]*))?$/.exec(text.trim());
	const name = match?.groups?.name;
	if (!name || !PROMPTS[name]) {
		return undefined;
	}
	const rest = match.groups?.rest?.trim();
	return { name, prompt: rest ? `${PROMPTS[name]}\n\nPrécision de l'utilisateur : ${rest}` : PROMPTS[name] };
}

export interface Mention {
	readonly path: string;
	readonly startLine?: number;
	readonly endLine?: number;
}

const MAX_MENTIONS = 10;

/** Extracts `@path` and `@path#L10-20` mentions (deduplicated, at most 10). Emails are ignored. */
export function extractMentions(text: string): Mention[] {
	const found = new Map<string, Mention>();
	for (const match of text.matchAll(/(?<=^|[\s(])@(?<path>[\w.][\w./-]*)(?:#L(?<start>\d+)(?:-L?(?<end>\d+))?)?/g)) {
		const path = (match.groups?.path ?? '').replace(/\.+$/, '');
		// `@problems`, `@terminal`, `@git-changes` and `@url` are context mentions, not file paths.
		if (!path || path.includes('..') || path.startsWith('/') || CONTEXT_MENTION_NAMES.includes(path as ContextMentionName)) {
			continue;
		}
		const start = match.groups?.start ? Number(match.groups.start) : undefined;
		const end = match.groups?.end ? Number(match.groups.end) : start;
		const mention: Mention = start ? { path, startLine: start, endLine: Math.max(start, end ?? start) } : { path };
		found.set(`${path}#${start ?? ''}-${mention.endLine ?? ''}`, mention);
		if (found.size >= MAX_MENTIONS) {
			break;
		}
	}
	return [...found.values()];
}

export type ReasoningEffort = 'default' | 'minimal' | 'low' | 'medium' | 'high';
export const REASONING_EFFORTS: readonly ReasoningEffort[] = ['default', 'minimal', 'low', 'medium', 'high'];

export function isReasoningEffort(value: unknown): value is ReasoningEffort {
	return typeof value === 'string' && (REASONING_EFFORTS as readonly string[]).includes(value);
}

// Instruction sources (AGENTS.md, CLAUDE.md, .clinerules, rule folders) live in one registry:
// see `agentSources.ts`.

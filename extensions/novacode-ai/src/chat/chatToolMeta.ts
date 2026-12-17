/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// How the Shilo panel presents each agent tool in the activity timeline. No dependency on `vscode`.

import type { AgentToolName } from '../agent/toolDefs';
import type { IconName } from './chatIcons';

/** Family a tool belongs to; drives the activity summary (« 9 fichiers lus · 1 modifié »). */
export type ToolKind = 'read' | 'search' | 'edit' | 'command' | 'other';

/** Where the human target of a call comes from in its arguments. */
type TargetSource = 'path' | 'pattern' | 'command' | 'query' | 'sql' | 'url' | 'task' | 'name' | 'fact' | 'none';

/** Presentation of one tool in the panel. */
export interface ToolMeta {
	readonly icon: IconName;
	/** Short French verb or noun shown before the target. */
	readonly label: string;
	readonly kind: ToolKind;
	readonly target: TargetSource;
}

/**
 * Tool name → icon, label and target. Typed on `AgentToolName`, so adding a tool without
 * describing it here is a compile error. Unknown names fall back to a generic row in the panel.
 */
export const TOOL_META: Record<AgentToolName, ToolMeta> = {
	read_file: { icon: 'file', label: 'Lecture', kind: 'read', target: 'path' },
	read_document: { icon: 'file', label: 'Lecture', kind: 'read', target: 'path' },
	list_dir: { icon: 'folder-opened', label: 'Dossier', kind: 'search', target: 'path' },
	find_files: { icon: 'go-to-file', label: 'Fichiers', kind: 'search', target: 'query' },
	search: { icon: 'search', label: 'Recherche', kind: 'search', target: 'pattern' },
	graph_query: { icon: 'type-hierarchy', label: 'Graphe', kind: 'search', target: 'query' },
	search_conversations: { icon: 'history', label: 'Historique', kind: 'search', target: 'query' },
	db_query: { icon: 'search', label: 'Base de données', kind: 'search', target: 'sql' },
	screenshot: { icon: 'file', label: 'Capture', kind: 'other', target: 'url' },
	browser: { icon: 'tools', label: 'Navigateur', kind: 'other', target: 'none' },
	lightroom: { icon: 'file', label: 'Lightroom', kind: 'other', target: 'none' },
	task: { icon: 'type-hierarchy', label: 'Sous-agent', kind: 'search', target: 'task' },
	edit_file: { icon: 'edit', label: 'Modification', kind: 'edit', target: 'path' },
	write_file: { icon: 'new-file', label: 'Écriture', kind: 'edit', target: 'path' },
	create_document: { icon: 'new-file', label: 'Document', kind: 'edit', target: 'path' },
	run_command: { icon: 'terminal', label: 'Commande', kind: 'command', target: 'command' },
	remember: { icon: 'lightbulb', label: 'Mémoire', kind: 'other', target: 'fact' },
	use_skill: { icon: 'book', label: 'Compétence', kind: 'other', target: 'name' },
	update_plan: { icon: 'checklist', label: 'Plan', kind: 'other', target: 'none' },
	ask_user: { icon: 'lightbulb', label: 'Question', kind: 'other', target: 'none' },
	task_output: { icon: 'terminal', label: 'Tâche de fond', kind: 'command', target: 'none' },
	task_stop: { icon: 'terminal', label: 'Arrêt de tâche', kind: 'command', target: 'none' },
};

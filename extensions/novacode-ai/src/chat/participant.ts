/*---------------------------------------------------------------------------------------------
 *  Shilo. Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// Default participant of the native chat. Step 0: answers with the model picked in the chat, no tools yet.

import * as vscode from 'vscode';
import { BASE_IDENTITY } from './agentSources';

/** Participant id, also declared under `chatParticipants` in package.json. */
export const PARTICIPANT_ID = 'shilo.agent';

const SYSTEM_PROMPT = `${BASE_IDENTITY} Réponds dans la langue de l'utilisateur, de façon concise et concrète.`;

/** Previous turns of this conversation, as model messages. */
function historyMessages(history: vscode.ChatContext['history']): vscode.LanguageModelChatMessage[] {
	const messages: vscode.LanguageModelChatMessage[] = [];
	for (const turn of history) {
		if (turn instanceof vscode.ChatRequestTurn) {
			messages.push(vscode.LanguageModelChatMessage.User(turn.prompt));
		} else if (turn instanceof vscode.ChatResponseTurn) {
			const text = turn.response.map(part => part instanceof vscode.ChatResponseMarkdownPart ? part.value.value : '').join('');
			if (text) {
				messages.push(vscode.LanguageModelChatMessage.Assistant(text));
			}
		}
	}
	return messages;
}

const handler: vscode.ChatRequestHandler = async (request, context, stream, token) => {
	const messages = [
		vscode.LanguageModelChatMessage.User(SYSTEM_PROMPT),
		...historyMessages(context.history),
		vscode.LanguageModelChatMessage.User(request.prompt),
	];
	const response = await request.model.sendRequest(messages, {}, token);
	for await (const fragment of response.text) {
		stream.markdown(fragment);
	}
	return {};
};

export function registerParticipant(extensionUri: vscode.Uri): vscode.Disposable {
	const participant = vscode.chat.createChatParticipant(PARTICIPANT_ID, handler);
	participant.iconPath = vscode.Uri.joinPath(extensionUri, 'media', 'brand', 'shilo-icon.svg');
	return participant;
}

import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import fengari from 'fengari';
import { decodeResponse, encodeRequest } from '../agent/lightroomBridge.ts';

// Runs the real Lua files of the Lightroom plugin (Json.lua, Process.lua) in a Lua VM (fengari)
// with fake Lightroom modules, fed by a request encoded by Shilo. No Lightroom needed.

const { lua, lauxlib, lualib, to_luastring } = fengari;

function findPluginDir(): string {
	for (const base of [process.cwd(), path.join(process.cwd(), 'extensions', 'novacode-ai')]) {
		const candidate = path.join(base, 'lightroom', 'Shilo.lrplugin');
		if (fs.existsSync(path.join(candidate, 'Json.lua'))) {
			return candidate;
		}
	}
	throw new Error('Dossier Shilo.lrplugin introuvable. Lance les tests depuis extensions/novacode-ai.');
}

const pluginDir = findPluginDir();

const LIGHTROOM_STUBS = `
capturedSettings = nil
capturedName = nil
capturedPreset = nil
capturedApplied = {}
capturedExport = nil
local directories = {}
local function makePhoto(name, filePath, isVideo)
	return {
		name = name,
		path = filePath,
		isVideo = isVideo,
		getDevelopSettings = function() return { Exposure2012 = 0, Contrast2012 = 0 } end,
		getFormattedMetadata = function(self, key) return self.name end,
		getRawMetadata = function(self, key)
			if key == 'isVideo' then return self.isVideo end
			return self.path
		end,
		applyDevelopSettings = function(self, settings, historyName)
			capturedSettings = settings
			capturedName = historyName
			capturedApplied[#capturedApplied + 1] = { photo = self.name, settings = settings }
		end,
		applyDevelopPreset = function(self, preset, format, amount)
			capturedPreset = preset.name
			capturedApplied[#capturedApplied + 1] = { photo = self.name, preset = preset.name }
		end,
	}
end
local photo = makePhoto('photo.jpg', '/tmp/photo.jpg', false)
local photo2 = makePhoto('photo-2.jpg', '/tmp/photo-2.jpg', false)
local video = makePhoto('video.mov', '/tmp/video.mov', true)
local photo3 = makePhoto('autre.jpg', '/tmp/autre.jpg', false)
local photos = { photo, photo2, video, photo3 }
local subFolder = { getName = function() return 'Mariage' end, getPath = function() return '/tmp/Shoots/Mariage' end, getChildren = function() return {} end, getPhotos = function() return { photo, video } end }
local rootFolder = { getName = function() return 'Shoots' end, getPath = function() return '/tmp/Shoots' end, getChildren = function() return { subFolder } end, getPhotos = function() return { photo, photo2, video } end }
local catalog = {
	getTargetPhoto = function() return photo end,
	getTargetPhotos = function() return { photo } end,
	getAllPhotos = function() return photos end,
	getFolders = function() return { rootFolder } end,
	getPath = function() return '/tmp/catalog.lrcat' end,
	withWriteAccessDo = function(self, name, func, options) func() end,
}
local LrApplication = {
	activeCatalog = function() return catalog end,
	developPresetFolders = function() return {} end,
}
local LrTasks = {
	pcall = pcall,
	sleep = function() end,
	startAsyncTask = function() end,
}
local LrFileUtils = {
	createAllDirectories = function(path) directories[path] = true end,
	exists = function(path)
		return directories[path] == true or path == '/tmp/photo.jpg' or path == '/tmp/photo-2.jpg' or path == '/tmp/autre.jpg'
	end,
}
local LrPathUtils = { child = function(parent, child) return parent .. '/' .. child end }
local LrExportSession = function(args)
	capturedExport = args
	return {
		doExportOnCurrentTask = function() end,
		renditions = function()
			local results = {}
			for index, exportedPhoto in ipairs(args.photosToExport) do
				results[index] = {
					photo = exportedPhoto,
					waitForRender = function() return true, '/tmp/export-' .. index .. '.jpg' end,
				}
			end
			return ipairs(results)
		end,
	}
end
function import(name)
	if name == 'LrApplication' then return LrApplication end
	if name == 'LrExportSession' then return LrExportSession end
	if name == 'LrFileUtils' then return LrFileUtils end
	if name == 'LrPathUtils' then return LrPathUtils end
	if name == 'LrTasks' then return LrTasks end
	return {}
end
`;

const HELPERS = `
function shiloProcess(raw)
	return Json.encode(Process.process(Json.decode(raw)))
end
function shiloCaptured()
	return Json.encode({
		settings = capturedSettings,
		name = capturedName,
		preset = capturedPreset,
		applied = capturedApplied,
		exportSettings = capturedExport and capturedExport.exportSettings or nil,
		exportPhotos = capturedExport and #capturedExport.photosToExport or 0,
	})
end
`;

function luaError(L: unknown): string {
	const raw = lua.lua_tostring(L, -1);
	const text = raw ? Buffer.from(raw).toString('utf8') : 'erreur inconnue';
	lua.lua_pop(L, 1);
	return text;
}

function loadModule(L: unknown, file: string, globalName: string): void {
	const source = fs.readFileSync(file, 'utf8');
	let status = lauxlib.luaL_loadbuffer(L, to_luastring(source), null, to_luastring(path.basename(file)));
	if (status !== lua.LUA_OK) {
		throw new Error(`Compilation Lua de ${path.basename(file)} : ${luaError(L)}`);
	}
	status = lua.lua_pcall(L, 0, 1, 0);
	if (status !== lua.LUA_OK) {
		throw new Error(`Exécution Lua de ${path.basename(file)} : ${luaError(L)}`);
	}
	lua.lua_setglobal(L, to_luastring(globalName));
}

function runLua(L: unknown, source: string, name: string): void {
	let status = lauxlib.luaL_loadbuffer(L, to_luastring(source), null, to_luastring(name));
	if (status !== lua.LUA_OK) {
		throw new Error(`Compilation Lua (${name}) : ${luaError(L)}`);
	}
	status = lua.lua_pcall(L, 0, 0, 0);
	if (status !== lua.LUA_OK) {
		throw new Error(`Exécution Lua (${name}) : ${luaError(L)}`);
	}
}

function newPluginState(): unknown {
	const L = lauxlib.luaL_newstate();
	lualib.luaL_openlibs(L);
	runLua(L, LIGHTROOM_STUBS, 'stubs');
	loadModule(L, path.join(pluginDir, 'Json.lua'), 'Json');
	loadModule(L, path.join(pluginDir, 'Process.lua'), 'Process');
	runLua(L, HELPERS, 'helpers');
	return L;
}

function callLuaString(L: unknown, fn: string, arg?: string): string {
	lua.lua_getglobal(L, to_luastring(fn));
	let argc = 0;
	if (arg !== undefined) {
		lua.lua_pushstring(L, to_luastring(arg));
		argc = 1;
	}
	const status = lua.lua_pcall(L, argc, 1, 0);
	if (status !== lua.LUA_OK) {
		throw new Error(`Lua ${fn} : ${luaError(L)}`);
	}
	const raw = lua.lua_tostring(L, -1);
	const text = raw ? Buffer.from(raw).toString('utf8') : '';
	lua.lua_pop(L, 1);
	return text;
}

test('le plugin Lua reçoit une vraie demande apply de Shilo avec des réglages négatifs', () => {
	const L = newPluginState();
	const settings = {
		Exposure2012: -0.75,
		Contrast2012: -20,
		Highlights2012: -60,
		Shadows2012: 40,
		Whites2012: -15,
		Blacks2012: -35,
		Temperature: 4200,
		Tint: -12.5,
		Saturation: -15,
		PostCropVignetteAmount: -30,
	};
	const request = encodeRequest({ id: 'req-test-1', action: 'apply', settings, historyName: 'Shilo : plus sombre' });

	const rawReply = callLuaString(L, 'shiloProcess', request);
	const reply = decodeResponse(rawReply);
	assert.ok(reply, `réponse illisible : ${rawReply}`);
	assert.equal(reply.ok, true, reply.error);
	assert.deepEqual(reply.data.applied, settings);

	const photo = reply.data.photo as { fileName: string };
	assert.equal(photo.fileName, 'photo.jpg');

	const captured = JSON.parse(callLuaString(L, 'shiloCaptured')) as { settings: Record<string, number>; name: string };
	assert.deepEqual(captured.settings, settings);
	assert.equal(captured.name, 'Shilo : plus sombre');
});

test('le plugin Lua refuse une action inconnue et renvoie un message lisible avec accents', () => {
	const L = newPluginState();
	const request = encodeRequest({ id: 'req-test-2', action: 'apply', settings: { Exposure2012: 0.5 }, historyName: 'Shilo' });
	const reply = decodeResponse(callLuaString(L, 'shiloProcess', request));
	assert.ok(reply);
	assert.equal(reply.ok, true);

	const badPreset = encodeRequest({ id: 'req-test-3', action: 'preset', preset: "N'existe pas — été" });
	const presetReply = decodeResponse(callLuaString(L, 'shiloProcess', badPreset));
	assert.ok(presetReply);
	assert.equal(presetReply.ok, false);
	assert.match(presetReply.error ?? '', /Preset introuvable : N'existe pas — été/);

	const badAction = encodeRequest({ id: 'req-test-4', action: 'inconnue' as never });
	const actionReply = decodeResponse(callLuaString(L, 'shiloProcess', badAction));
	assert.ok(actionReply);
	assert.equal(actionReply.ok, false);
	assert.match(actionReply.error ?? '', /Action inconnue : inconnue/);
});

test('le plugin applique une retouche commune à toutes les photos du catalogue puis exporte en JPEG sans écraser', () => {
	const L = newPluginState();
	const catalogReply = decodeResponse(callLuaString(L, 'shiloProcess', encodeRequest({ id: 'req-catalog', action: 'catalog' })));
	assert.ok(catalogReply);
	assert.equal(catalogReply.ok, true);
	assert.equal(catalogReply.data.photos, 3);
	assert.equal(catalogReply.data.videos, 1);

	const exportRoot = path.join(os.homedir(), 'Pictures', 'Shilo-Export');
	const request = encodeRequest({
		id: 'req-batch',
		action: 'batch',
		settings: { Exposure2012: 0.4, Temperature: 5500 },
		historyName: 'Shilo : catalogue lumineux',
		exportRoot,
		expectedPhotoCount: 3,
		expectedCatalog: '/tmp/catalog.lrcat',
	});
	const reply = decodeResponse(callLuaString(L, 'shiloProcess', request));
	assert.ok(reply);
	assert.equal(reply.ok, true, reply.error);
	assert.equal(reply.data.appliedCount, 3);
	assert.equal(reply.data.exportedCount, 3);
	assert.equal(reply.data.applyFailureCount, 0);
	assert.equal(reply.data.exportFailureCount, 0);
	assert.match(reply.data.exportFolder as string, /Shilo-Export\/\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}$/);

	const captured = JSON.parse(callLuaString(L, 'shiloCaptured')) as {
		applied: Array<{ photo: string; settings: Record<string, number> }>;
		exportSettings: Record<string, unknown>;
		exportPhotos: number;
	};
	assert.deepEqual(captured.applied.map(item => item.photo), ['photo.jpg', 'photo-2.jpg', 'autre.jpg']);
	assert.ok(captured.applied.every(item => item.settings.Exposure2012 === 0.4));
	assert.equal(captured.exportPhotos, 3);
	assert.equal(captured.exportSettings.LR_format, 'JPEG');
	assert.equal(captured.exportSettings.LR_collisionHandling, 'rename');
	assert.equal(captured.exportSettings.LR_export_colorSpace, 'sRGB');
});

test('le plugin n’applique rien si le catalogue a changé depuis la confirmation', () => {
	const L = newPluginState();
	const reply = decodeResponse(callLuaString(L, 'shiloProcess', encodeRequest({
		id: 'req-stale-catalog',
		action: 'batch',
		settings: { Exposure2012: 0.4 },
		exportRoot: path.join(os.homedir(), 'Pictures', 'Shilo-Export'),
		expectedPhotoCount: 1,
		expectedCatalog: '/tmp/catalog.lrcat',
	})));
	assert.ok(reply);
	assert.equal(reply.ok, false);
	assert.match(reply.error ?? '', /nombre de photos a changé/);
	const captured = JSON.parse(callLuaString(L, 'shiloCaptured')) as { applied: Record<string, unknown> };
	assert.equal(Object.keys(captured.applied).length, 0);
});

test('le plugin liste les dossiers et limite la retouche à un dossier choisi', () => {
	const L = newPluginState();
	const folders = decodeResponse(callLuaString(L, 'shiloProcess', encodeRequest({ id: 'req-folders', action: 'folders' })));
	assert.ok(folders);
	assert.deepEqual(folders.data.folders, [{ name: 'Shoots', path: '/tmp/Shoots' }, { name: 'Mariage', path: '/tmp/Shoots/Mariage' }]);

	const summary = decodeResponse(callLuaString(L, 'shiloProcess', encodeRequest({ id: 'req-folder-count', action: 'catalog', folder: 'Mariage' })));
	assert.ok(summary);
	assert.equal(summary.data.photos, 1);
	assert.equal(summary.data.videos, 1);

	const reply = decodeResponse(callLuaString(L, 'shiloProcess', encodeRequest({
		id: 'req-folder-batch',
		action: 'batch',
		folder: '/tmp/Shoots/Mariage',
		settings: { Exposure2012: 0.3 },
		exportRoot: path.join(os.homedir(), 'Pictures', 'Shilo-Export'),
		expectedPhotoCount: 1,
		expectedCatalog: '/tmp/catalog.lrcat',
	})));
	assert.ok(reply);
	assert.equal(reply.ok, true, reply.error);
	assert.equal(reply.data.appliedCount, 1);
	const captured = JSON.parse(callLuaString(L, 'shiloCaptured')) as { applied: Array<{ photo: string }> };
	assert.deepEqual(captured.applied.map(item => item.photo), ['photo.jpg']);

	const missing = decodeResponse(callLuaString(L, 'shiloProcess', encodeRequest({ id: 'req-folder-missing', action: 'catalog', folder: 'Inconnu' })));
	assert.equal(missing?.ok, false);
	assert.match(missing?.error ?? '', /Dossier introuvable/);
});

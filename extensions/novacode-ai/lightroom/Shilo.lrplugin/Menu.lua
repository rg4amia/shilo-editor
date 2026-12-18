-- Menu.lua : démarre la liaison Shilo si besoin et affiche son état
-- (menu Bibliothèque > Extensions > Shilo : état de la connexion).

local LrDialogs = import 'LrDialogs'
local LrPathUtils = import 'LrPathUtils'
local LrTasks = import 'LrTasks'

local okHome, sdkHome = pcall(function() return LrPathUtils.getStandardFilePath('home') end)
local home = (okHome and type(sdkHome) == 'string' and sdkHome ~= '') and sdkHome or os.getenv('HOME') or os.getenv('USERPROFILE') or ''
local dir = LrPathUtils.child(LrPathUtils.child(home, '.shilo'), 'lightroom')

LrTasks.startAsyncTask(function()
	local lines = {}
	local wasRunning = _G.__shiloLightroomRunning == true
	lines[#lines + 1] = 'Démarrage automatique déjà actif : ' .. (wasRunning and 'oui' or 'non')
	lines[#lines + 1] = 'Dossier personnel : ' .. (home ~= '' and home or '(introuvable)')

	if not wasRunning then
		local ok, err = pcall(function() dofile(LrPathUtils.child(_PLUGIN.path, 'Init.lua')) end)
		lines[#lines + 1] = 'Démarrage manuel : ' .. (ok and 'lancé' or ('ERREUR ' .. tostring(err)))
		LrTasks.sleep(2)
	end

	local handle = io.open(LrPathUtils.child(dir, 'status.json'), 'r')
	if handle then
		handle:close()
		lines[#lines + 1] = 'status.json présent : la connexion avec Shilo est active.'
	else
		lines[#lines + 1] = 'status.json absent : la connexion avec Shilo n\'est pas active.'
	end
	lines[#lines + 1] = 'Dossier d\'échange : ' .. dir

	LrDialogs.message('Shilo', table.concat(lines, '\n'), 'info')
end)

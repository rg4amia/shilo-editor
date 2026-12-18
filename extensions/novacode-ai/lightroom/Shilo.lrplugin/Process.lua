-- Process.lua : exécute une demande envoyée par Shilo dans le catalogue Lightroom Classic.

local LrApplication = import 'LrApplication'
local LrExportSession = import 'LrExportSession'
local LrFileUtils = import 'LrFileUtils'
local LrPathUtils = import 'LrPathUtils'
local LrTasks = import 'LrTasks'

local VERSION = '1.2.0'

local SETTING_KEYS = {
	'Exposure2012', 'Contrast2012', 'Highlights2012', 'Shadows2012', 'Whites2012', 'Blacks2012',
	'Clarity2012', 'Dehaze', 'Texture', 'Vibrance', 'Saturation', 'Temperature', 'Tint',
	'Sharpness', 'LuminanceSmoothing', 'ColorNoiseReduction', 'PostCropVignetteAmount',
}
local SETTING_KEY_SET = {}
for _, key in ipairs(SETTING_KEYS) do SETTING_KEY_SET[key] = true end
local allPresets

-- Dossier personnel : méthode du SDK d'abord, variables d'environnement ensuite.
local function homeDir()
	local ok, home = pcall(function() return LrPathUtils.getStandardFilePath('home') end)
	if ok and type(home) == 'string' and home ~= '' then return home end
	return os.getenv('HOME') or os.getenv('USERPROFILE') or ''
end

local function activeCatalog()
	local ok, catalog = LrTasks.pcall(function() return LrApplication.activeCatalog() end)
	if ok then return catalog end
	return nil
end

local function photoInfo(photo)
	local settings = photo:getDevelopSettings() or {}
	local picked = {}
	for _, key in ipairs(SETTING_KEYS) do
		local value = settings[key]
		if type(value) == 'number' then picked[key] = value end
	end
	return {
		fileName = photo:getFormattedMetadata('fileName') or '',
		path = photo:getRawMetadata('path') or '',
		settings = picked,
	}
end

local function targetPhoto()
	local catalog = activeCatalog()
	if not catalog then return nil end
	return catalog:getTargetPhoto()
end

local function status()
	local catalog = activeCatalog()
	local catalogPath = ''
	if catalog then
		local ok, p = LrTasks.pcall(function() return catalog:getPath() end)
		if ok and type(p) == 'string' then catalogPath = p end
	end
	return { ok = true, version = VERSION, catalog = catalogPath }
end

local function selection()
	local catalog = activeCatalog()
	if not catalog then return { ok = false, error = 'Aucun catalogue Lightroom ouvert.' } end
	local photo = catalog:getTargetPhoto()
	if not photo then return { ok = false, error = 'Aucune photo sélectionnée dans Lightroom Classic. Sélectionne une photo puis relance.' } end
	local ok, photos = LrTasks.pcall(function() return catalog:getTargetPhotos() end)
	local out, count = {}, 0
	if ok and type(photos) == 'table' then
		for _, p in ipairs(photos) do
			count = count + 1
			if count <= 20 then out[#out + 1] = photoInfo(p) end
		end
	else
		out[1] = photoInfo(photo)
		count = 1
	end
	return { ok = true, photos = out, count = count }
end

local function collectFolders(list, out, depth)
	if type(list) ~= 'table' or depth > 12 then return end
	for _, folder in ipairs(list) do
		if #out >= 500 then return end
		local okName, name = LrTasks.pcall(function() return folder:getName() end)
		local okPath, folderPath = LrTasks.pcall(function() return folder:getPath() end)
		if okName and okPath and type(name) == 'string' and type(folderPath) == 'string' then
			out[#out + 1] = { name = name, path = folderPath, folder = folder }
		end
		local okKids, kids = LrTasks.pcall(function() return folder:getChildren() end)
		if okKids then collectFolders(kids, out, depth + 1) end
	end
end

local function allFolders(catalog)
	local out = {}
	local ok, roots = LrTasks.pcall(function() return catalog:getFolders() end)
	if ok then collectFolders(roots, out, 0) end
	return out
end

-- Trouve un dossier du catalogue par chemin exact, sinon par nom unique.
local function findFolder(catalog, ref)
	local entries = allFolders(catalog)
	for _, entry in ipairs(entries) do
		if entry.path == ref then return entry.folder end
	end
	local matches = {}
	for _, entry in ipairs(entries) do
		if entry.name == ref then matches[#matches + 1] = entry end
	end
	if #matches == 1 then return matches[1].folder end
	if #matches > 1 then
		return nil, 'Plusieurs dossiers s’appellent « ' .. ref .. ' » : indique le chemin complet (action folders).'
	end
	return nil, 'Dossier introuvable dans le catalogue : ' .. ref .. '. Utilise l’action folders pour voir les chemins exacts.'
end

local function catalogPhotos(folderRef)
	local catalog = activeCatalog()
	if not catalog then return nil, 'Aucun catalogue Lightroom ouvert.' end
	local source = catalog
	if type(folderRef) == 'string' and folderRef ~= '' then
		local folder, folderErr = findFolder(catalog, folderRef)
		if not folder then return nil, folderErr end
		source = folder
	end
	local ok, photos = LrTasks.pcall(function()
		if source == catalog then return catalog:getAllPhotos() end
		return source:getPhotos(true)
	end)
	if not ok or type(photos) ~= 'table' then
		return nil, 'Impossible de lire les photos du catalogue ou du dossier.'
	end
	local images, videos = {}, 0
	for _, photo in ipairs(photos) do
		local okVideo, isVideo = LrTasks.pcall(function() return photo:getRawMetadata('isVideo') end)
		if okVideo and isVideo then
			videos = videos + 1
		else
			images[#images + 1] = photo
		end
	end
	return images, nil, videos, catalog
end

local function catalogSummary(req)
	local photos, err, videos, catalog = catalogPhotos(req.folder)
	if not photos then return { ok = false, error = err } end
	local ok, catalogPath = LrTasks.pcall(function() return catalog:getPath() end)
	return {
		ok = true,
		photos = #photos,
		videos = videos,
		catalog = ok and catalogPath or '',
		folder = type(req.folder) == 'string' and req.folder or '',
	}
end

local function listFolders()
	local catalog = activeCatalog()
	if not catalog then return { ok = false, error = 'Aucun catalogue Lightroom ouvert.' } end
	local out = {}
	for _, entry in ipairs(allFolders(catalog)) do
		out[#out + 1] = { name = entry.name, path = entry.path }
	end
	return { ok = true, folders = out }
end

local function exportFolder(root)
	if type(root) ~= 'string' or root == '' then
		return nil, 'Dossier d’export manquant.'
	end
	local home = homeDir()
	local expectedRoot = LrPathUtils.child(LrPathUtils.child(home, 'Pictures'), 'Shilo-Export')
	if home == '' or root ~= expectedRoot then
		return nil, 'Le dossier d’export doit être ~/Pictures/Shilo-Export.'
	end
	LrFileUtils.createAllDirectories(root)
	local base = LrPathUtils.child(root, os.date('%Y-%m-%d_%H-%M-%S'))
	local folder, suffix = base, 1
	while LrFileUtils.exists(folder) do
		suffix = suffix + 1
		folder = base .. '-' .. suffix
	end
	LrFileUtils.createAllDirectories(folder)
	if not LrFileUtils.exists(folder) then
		return nil, 'Impossible de créer le dossier d’export : ' .. folder
	end
	return folder
end

local function batch(req)
	local settings = req.settings
	local presetName = req.preset
	if (type(settings) == 'table') == (type(presetName) == 'string' and presetName ~= '') then
		return { ok = false, error = 'Indique soit des réglages, soit un preset exact.' }
	end
	local chosen
	if type(presetName) == 'string' and presetName ~= '' then
		for _, entry in ipairs(allPresets()) do
			if entry.name == presetName then chosen = entry.preset break end
		end
		if not chosen then return { ok = false, error = 'Preset introuvable : ' .. presetName } end
	end
	if type(settings) == 'table' then
		if next(settings) == nil then return { ok = false, error = 'settings est vide.' } end
		for key, value in pairs(settings) do
			if not SETTING_KEY_SET[key] or type(value) ~= 'number' or value ~= value or value == math.huge or value == -math.huge then
				return { ok = false, error = 'Réglage invalide dans la demande de catalogue : ' .. tostring(key) }
			end
		end
	end
	local photos, photosError, _, catalog = catalogPhotos(req.folder)
	if not photos then return { ok = false, error = photosError } end
	if #photos == 0 then return { ok = false, error = 'Aucune photo à traiter dans ' .. ((type(req.folder) == 'string' and req.folder ~= '') and 'ce dossier.' or 'le catalogue.') } end
	local okPath, catalogPath = LrTasks.pcall(function() return catalog:getPath() end)
	if not okPath or type(catalogPath) ~= 'string' or catalogPath == '' or req.expectedCatalog ~= catalogPath then
		return { ok = false, error = 'Le catalogue Lightroom a changé depuis la confirmation ; vérifie le catalogue et relance.' }
	end
	if type(req.expectedPhotoCount) ~= 'number' or req.expectedPhotoCount ~= #photos then
		return { ok = false, error = 'Le nombre de photos a changé depuis la confirmation ; relance pour confirmer le nouveau total.' }
	end
	local historyName = req.historyName
	if type(historyName) ~= 'string' or historyName == '' then historyName = 'Shilo : catalogue' end
	local folder, folderError = exportFolder(req.exportRoot)
	if not folder then return { ok = false, error = folderError } end
	local applied, applyFailures, exportFailures = {}, {}, {}
	local okWrite, writeError = LrTasks.pcall(function()
		catalog:withWriteAccessDo(historyName, function()
			for _, photo in ipairs(photos) do
				local okPhoto, err = LrTasks.pcall(function()
					if chosen then
						photo:applyDevelopPreset(chosen, nil, 100)
					else
						photo:applyDevelopSettings(settings, historyName)
					end
				end)
				if okPhoto then
					applied[#applied + 1] = photo
				else
					local okName, name = LrTasks.pcall(function() return photo:getFormattedMetadata('fileName') end)
					if not okName or not name then name = 'photo inconnue' end
					if #applyFailures < 10 then applyFailures[#applyFailures + 1] = name .. ': ' .. tostring(err) end
				end
			end
		end, { timeout = 60 })
	end)
	if not okWrite then
		return { ok = false, error = 'Lightroom a refusé les modifications du catalogue : ' .. tostring(writeError) }
	end
	if #applied == 0 then
		return { ok = false, error = 'Aucune photo n’a pu être retouchée. Dossier d’export vide : ' .. folder }
	end

	local available = {}
	for _, photo in ipairs(applied) do
		local okPath, photoPath = LrTasks.pcall(function() return photo:getRawMetadata('path') end)
		if okPath and type(photoPath) == 'string' and photoPath ~= '' and LrFileUtils.exists(photoPath) then
			available[#available + 1] = photo
		else
			if #exportFailures < 10 then
				local okName, name = LrTasks.pcall(function() return photo:getFormattedMetadata('fileName') end)
				if not okName or not name then name = 'photo inconnue' end
				exportFailures[#exportFailures + 1] = name .. ': fichier source indisponible'
			end
		end
	end
	local exported = 0
	if #available > 0 then
		local okExport, exportError = LrTasks.pcall(function()
			local session = LrExportSession {
				photosToExport = available,
				exportSettings = {
					LR_exportServiceProvider = 'com.adobe.ag.export.file',
					LR_export_destinationType = 'specificFolder',
					LR_export_destinationPathPrefix = folder,
					LR_export_useSubfolder = false,
					LR_collisionHandling = 'rename',
					LR_renamingTokensOn = false,
					LR_format = 'JPEG',
					LR_jpeg_quality = 0.9,
					LR_export_colorSpace = 'sRGB',
					LR_size_doConstrain = false,
					LR_outputSharpeningOn = false,
					LR_embeddedMetadataOption = 'all',
					LR_reimportExportedPhoto = false,
					LR_useWatermark = false,
					LR_includeVideoFiles = false,
				},
			}
			session:doExportOnCurrentTask()
			for _, rendition in session:renditions() do
				local okRender, message = rendition:waitForRender()
				if okRender then
					exported = exported + 1
				elseif #exportFailures < 10 then
					exportFailures[#exportFailures + 1] = tostring(message)
				end
			end
		end)
		if not okExport then
			return { ok = false, error = #applied .. ' photo(s) ont été retouchées, mais l’export Lightroom a échoué dans ' .. folder .. ' : ' .. tostring(exportError) }
		end
	end
	local failures = {}
	for _, failure in ipairs(applyFailures) do failures[#failures + 1] = failure end
	for _, failure in ipairs(exportFailures) do failures[#failures + 1] = failure end
	return {
		ok = true,
		appliedCount = #applied,
		applyFailureCount = #photos - #applied,
		exportedCount = exported,
		exportFailureCount = #applied - exported,
		exportFolder = folder,
		failures = failures,
	}
end

local function applySettings(req)
	local settings = req.settings
	if type(settings) ~= 'table' then return { ok = false, error = 'settings manquant.' } end
	local photo = targetPhoto()
	if not photo then return { ok = false, error = 'Aucune photo sélectionnée dans Lightroom Classic.' } end
	local historyName = req.historyName
	if type(historyName) ~= 'string' or historyName == '' then historyName = 'Shilo' end
	local catalog = activeCatalog()
	if not catalog then return { ok = false, error = 'Aucun catalogue Lightroom ouvert.' } end
	local ok, err = LrTasks.pcall(function()
		catalog:withWriteAccessDo(historyName, function()
			photo:applyDevelopSettings(settings, historyName)
		end, { timeout = 10 })
	end)
	if not ok then return { ok = false, error = 'Lightroom a refusé les réglages : ' .. tostring(err) } end
	return { ok = true, photo = photoInfo(photo), applied = settings }
end

allPresets = function()
	local found = {}
	local ok, folders = LrTasks.pcall(function() return LrApplication.developPresetFolders() end)
	if ok and type(folders) == 'table' then
		for _, folder in ipairs(folders) do
			local okList, presets = LrTasks.pcall(function() return folder:getDevelopPresets() end)
			if okList and type(presets) == 'table' then
				for _, preset in ipairs(presets) do
					local okName, name = LrTasks.pcall(function() return preset:getName() end)
					if okName and type(name) == 'string' and #found < 200 then
						found[#found + 1] = { name = name, preset = preset }
					end
				end
			end
		end
	end
	return found
end

local function listPresets()
	local names = {}
	for _, entry in ipairs(allPresets()) do names[#names + 1] = entry.name end
	return { ok = true, presets = names }
end

local function applyPreset(req)
	local wanted = req.preset
	if type(wanted) ~= 'string' or wanted == '' then return { ok = false, error = 'preset manquant.' } end
	local chosen
	for _, entry in ipairs(allPresets()) do
		if entry.name == wanted then chosen = entry.preset break end
	end
	if not chosen then return { ok = false, error = 'Preset introuvable : ' .. wanted .. '. Utilise l\'action presets pour voir les noms exacts.' } end
	local photo = targetPhoto()
	if not photo then return { ok = false, error = 'Aucune photo sélectionnée dans Lightroom Classic.' } end
	local catalog = activeCatalog()
	if not catalog then return { ok = false, error = 'Aucun catalogue Lightroom ouvert.' } end
	local ok, err = LrTasks.pcall(function()
		catalog:withWriteAccessDo('Shilo : ' .. wanted, function()
			photo:applyDevelopPreset(chosen, nil, 100)
		end, { timeout = 10 })
	end)
	if not ok then return { ok = false, error = 'Lightroom a refusé le preset : ' .. tostring(err) } end
	return { ok = true, photo = photoInfo(photo), preset = wanted }
end

local function process(req)
	if type(req) ~= 'table' then return { ok = false, error = 'Demande illisible.' } end
	local action = req.action
	if action == 'status' then return status()
	elseif action == 'selection' then return selection()
	elseif action == 'apply' then return applySettings(req)
	elseif action == 'presets' then return listPresets()
	elseif action == 'preset' then return applyPreset(req)
	elseif action == 'catalog' then return catalogSummary(req)
	elseif action == 'folders' then return listFolders()
	elseif action == 'batch' then return batch(req)
	end
	return { ok = false, error = 'Action inconnue : ' .. tostring(action) }
end

return { process = process, VERSION = VERSION, homeDir = homeDir }

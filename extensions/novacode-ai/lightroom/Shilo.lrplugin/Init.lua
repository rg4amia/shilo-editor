-- Init.lua : démarre la boucle qui échange avec Shilo via ~/.shilo/lightroom.
-- Aucun port, aucun réseau : le plugin lit les demandes JSON dans inbox/ et écrit sa réponse
-- dans outbox/. Il réécrit status.json environ une fois par seconde (signe de vie).
-- Les erreurs de démarrage sont écrites dans le journal Lightroom « Shilo.log »
-- (Documents/LrClassicLogs).

local LrApplication = import 'LrApplication'
local LrFileUtils = import 'LrFileUtils'
local LrLogger = import 'LrLogger'
local LrPathUtils = import 'LrPathUtils'
local LrTasks = import 'LrTasks'

local logger = LrLogger('Shilo')
logger:enable('logfile')

local function start()
	if _G.__shiloLightroomRunning then return end

	local function load(name)
		local file = LrPathUtils.child(_PLUGIN.path, name .. '.lua')
		local ok, module = pcall(function() return dofile(file) end)
		if ok and module then return module end
		return require(name)
	end

	local Json = load('Json')
	local Process = load('Process')

	local home = Process.homeDir()
	if not home or home == '' then
		logger:error('Dossier personnel introuvable : plugin Shilo non démarré.')
		return
	end
	local dir = LrPathUtils.child(LrPathUtils.child(home, '.shilo'), 'lightroom')
	local inbox = LrPathUtils.child(dir, 'inbox')
	local outbox = LrPathUtils.child(dir, 'outbox')
	local statusFile = LrPathUtils.child(dir, 'status.json')

	LrFileUtils.createAllDirectories(inbox)
	LrFileUtils.createAllDirectories(outbox)
	if not LrFileUtils.exists(inbox) then
		logger:error('Impossible de créer ' .. inbox)
		return
	end

	local function readFile(file)
		local handle = io.open(file, 'r')
		if not handle then return nil end
		local content = handle:read('*a')
		handle:close()
		return content
	end

	local function writeFile(file, content)
		local temp = file .. '.tmp'
		local handle = io.open(temp, 'w')
		if not handle then return false end
		handle:write(content)
		handle:close()
		-- Le module os de Lightroom n'a ni remove ni rename : on passe par LrFileUtils.
		if LrFileUtils.exists(file) then LrFileUtils.delete(file) end
		local ok = LrFileUtils.move(temp, file)
		if not ok and LrFileUtils.exists(temp) then LrFileUtils.delete(temp) end
		return ok
	end

	local function writeStatus()
		local catalogPath = ''
		local okCat, catalog = LrTasks.pcall(function() return LrApplication.activeCatalog() end)
		if okCat and catalog then
			local okPath, p = LrTasks.pcall(function() return catalog:getPath() end)
			if okPath and type(p) == 'string' then catalogPath = p end
		end
		writeFile(statusFile, Json.encode({
			plugin = 'shilo-lightroom',
			version = Process.VERSION,
			time = os.time(),
			catalog = catalogPath,
		}))
	end

	local function answerFile(id, response)
		local safeId = tostring(id or 'inconnu'):gsub('[^%w%-_]', '_')
		writeFile(LrPathUtils.child(outbox, safeId .. '.json'), Json.encode(response))
	end

	-- LrFileUtils.directoryEntries renvoie des chemins complets.
	local function handleRequest(path)
		local raw = readFile(path)
		if not raw then return end
		LrFileUtils.delete(path)
		local okDecode, req = LrTasks.pcall(function() return Json.decode(raw) end)
		if not okDecode or type(req) ~= 'table' then
			answerFile('inconnu', { ok = false, error = 'Demande JSON illisible.' })
			return
		end
		local okRun, result = LrTasks.pcall(function() return Process.process(req) end)
		if not okRun then
			result = { ok = false, error = 'Erreur du plugin : ' .. tostring(result) }
		end
		answerFile(req.id, result)
	end

	_G.__shiloLightroomRunning = true
	logger:info('Plugin Shilo démarré, échange dans ' .. dir)

	LrTasks.startAsyncTask(function()
		local lastStatus = 0
		while true do
			local okLoop, err = LrTasks.pcall(function()
				local now = os.time()
				if now - lastStatus >= 1 then
					writeStatus()
					lastStatus = now
				end
				local entries = LrFileUtils.directoryEntries(inbox)
				if entries then
					for entry in entries do
						if type(entry) == 'string' and entry:match('%.json$') then
							handleRequest(entry)
						end
					end
				end
			end)
			if not okLoop then
				-- Ne pas s'arrêter sur une demande ratée : la suivante doit passer.
				logger:error(tostring(err))
				writeFile(LrPathUtils.child(dir, 'last-error.txt'), tostring(err))
			end
			LrTasks.sleep(0.25)
		end
	end)
end

local ok, err = pcall(start)
if not ok then
	logger:error('Démarrage du plugin Shilo : ' .. tostring(err))
end

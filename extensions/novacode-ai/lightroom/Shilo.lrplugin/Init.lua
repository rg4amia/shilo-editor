-- Init.lua : démarre la boucle qui échange avec Shilo via ~/.shilo/lightroom.
-- Aucun port, aucun réseau : le plugin lit les demandes JSON dans inbox/ et écrit sa réponse
-- dans outbox/. Il réécrit status.json environ une fois par seconde (signe de vie).

local LrApplication = import 'LrApplication'
local LrFileUtils = import 'LrFileUtils'
local LrPathUtils = import 'LrPathUtils'
local LrTasks = import 'LrTasks'

if _G.__shiloLightroomRunning then return end
_G.__shiloLightroomRunning = true

local Json = dofile(LrPathUtils.child(_PLUGIN.path, 'Json.lua'))
local Process = dofile(LrPathUtils.child(_PLUGIN.path, 'Process.lua'))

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
	os.remove(file)
	local ok = os.rename(temp, file)
	if not ok then os.remove(temp) end
	return ok
end

local function exchangeDir()
	local home = os.getenv('HOME') or os.getenv('USERPROFILE')
	if not home or home == '' then return nil end
	return LrPathUtils.child(LrPathUtils.child(home, '.shilo'), 'lightroom')
end

local dir = exchangeDir()
if not dir then return end

local inbox = LrPathUtils.child(dir, 'inbox')
local outbox = LrPathUtils.child(dir, 'outbox')
local statusFile = LrPathUtils.child(dir, 'status.json')

LrFileUtils.createAllDirectories(inbox)
LrFileUtils.createAllDirectories(outbox)

local function writeStatus()
	local catalogPath = ''
	local okCat, catalog = LrTasks.pcall(function() return LrApplication.activeCatalog() end)
	if okCat and catalog then
		local okPath, p = LrTasks.pcall(function() return catalog:getPath() end)
		if okPath and type(p) == 'string' then catalogPath = p end
	end
	writeFile(statusFile, Json.encode({ plugin = 'shilo-lightroom', version = Process.VERSION, time = os.time(), catalog = catalogPath }))
end

local function answerFile(id, response)
	local safeId = type(id) == 'string' and id:match('^[%w%-]+$') or 'inconnu'
	writeFile(LrPathUtils.child(outbox, safeId .. '.json'), Json.encode(response))
end

local function handleRequest(file)
	local raw = readFile(file)
	os.remove(file)
	if not raw then return end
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
				for _, file in ipairs(entries) do
					if file:match('%.json$') then
						handleRequest(file)
					end
				end
			end
		end)
		if not okLoop then
			-- Ne pas s'arrêter sur une demande ratée : la suivante doit passer.
			writeFile(LrPathUtils.child(dir, 'last-error.txt'), tostring(err))
		end
		LrTasks.sleep(0.25)
	end
end)

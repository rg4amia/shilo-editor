-- Json.lua : encodage et décodage JSON minimaux pour le plugin Lightroom (Lua 5.1, sans dépendance).

local Json = {}

local function encodeString(s)
	return '"' .. s:gsub('[%c"\\]', function(c)
		if c == '"' then return '\\"'
		elseif c == '\\' then return '\\\\'
		elseif c == '\n' then return '\\n'
		elseif c == '\r' then return '\\r'
		elseif c == '\t' then return '\\t'
		else return string.format('\\u%04x', string.byte(c)) end
	end) .. '"'
end

local function encodeValue(v)
	local t = type(v)
	if v == nil then return 'null'
	elseif t == 'boolean' then return v and 'true' or 'false'
	elseif t == 'number' then
		if v ~= v or v == math.huge or v == -math.huge then return 'null' end
		if v == math.floor(v) then return string.format('%d', v) end
		return string.format('%.6g', v)
	elseif t == 'string' then return encodeString(v)
	elseif t == 'table' then
		local count = 0
		for _ in pairs(v) do count = count + 1 end
		local isArray = count > 0 and #v == count
		if isArray then
			local parts = {}
			for i = 1, #v do parts[i] = encodeValue(v[i]) end
			return '[' .. table.concat(parts, ',') .. ']'
		end
		local keys = {}
		for k in pairs(v) do keys[#keys + 1] = tostring(k) end
		table.sort(keys)
		local parts = {}
		for _, k in ipairs(keys) do parts[#parts + 1] = encodeString(k) .. ':' .. encodeValue(v[k]) end
		return '{' .. table.concat(parts, ',') .. '}'
	end
	return 'null'
end

function Json.encode(value)
	return encodeValue(value)
end

local function utf8Encode(code)
	if code < 0x80 then return string.char(code)
	elseif code < 0x800 then return string.char(0xC0 + math.floor(code / 0x40), 0x80 + code % 0x40)
	elseif code < 0x10000 then return string.char(0xE0 + math.floor(code / 0x1000), 0x80 + math.floor(code / 0x40) % 0x40, 0x80 + code % 0x40)
	else return string.char(0xF0 + math.floor(code / 0x40000), 0x80 + math.floor(code / 0x1000) % 0x40, 0x80 + math.floor(code / 0x40) % 0x40, 0x80 + code % 0x40) end
end

local function skip(self)
	while true do
		local c = self.text:sub(self.pos, self.pos)
		if c == ' ' or c == '\t' or c == '\n' or c == '\r' then self.pos = self.pos + 1 else break end
	end
end

local function peek(self)
	return self.text:sub(self.pos, self.pos)
end

local parseValue

local function parseString(self)
	self.pos = self.pos + 1
	local out = {}
	while true do
		local c = self.text:sub(self.pos, self.pos)
		if c == '' then error('chaîne non terminée', 0) end
		if c == '"' then self.pos = self.pos + 1 break end
		if c == '\\' then
			local e = self.text:sub(self.pos + 1, self.pos + 1)
			if e == '"' or e == '\\' or e == '/' then out[#out + 1] = e; self.pos = self.pos + 2
			elseif e == 'b' then out[#out + 1] = '\b'; self.pos = self.pos + 2
			elseif e == 'f' then out[#out + 1] = '\f'; self.pos = self.pos + 2
			elseif e == 'n' then out[#out + 1] = '\n'; self.pos = self.pos + 2
			elseif e == 'r' then out[#out + 1] = '\r'; self.pos = self.pos + 2
			elseif e == 't' then out[#out + 1] = '\t'; self.pos = self.pos + 2
			elseif e == 'u' then
				local hex = self.text:sub(self.pos + 2, self.pos + 5)
				local code = tonumber(hex, 16)
				if not code then error('\\u invalide', 0) end
				out[#out + 1] = utf8Encode(code)
				self.pos = self.pos + 6
			else error('échappement invalide', 0) end
		else
			out[#out + 1] = c
			self.pos = self.pos + 1
		end
	end
	return table.concat(out)
end

local function parseNumber(self)
	local start = self.pos
	while true do
		local c = self.text:sub(self.pos, self.pos)
		if c == '' or not c:match('[%-%+%.eE0-9]') then break end
		self.pos = self.pos + 1
	end
	local value = tonumber(self.text:sub(start, self.pos - 1))
	if value == nil then error('nombre invalide', 0) end
	return value
end

local function parseArray(self)
	self.pos = self.pos + 1
	local out = {}
	skip(self)
	if peek(self) == ']' then self.pos = self.pos + 1 return out end
	while true do
		out[#out + 1] = parseValue(self)
		skip(self)
		local c = peek(self)
		if c == ',' then self.pos = self.pos + 1
		elseif c == ']' then self.pos = self.pos + 1 break
		else error('tableau invalide', 0) end
	end
	return out
end

local function parseObject(self)
	self.pos = self.pos + 1
	local out = {}
	skip(self)
	if peek(self) == '}' then self.pos = self.pos + 1 return out end
	while true do
		skip(self)
		if peek(self) ~= '"' then error('clé attendue', 0) end
		local key = parseString(self)
		skip(self)
		if peek(self) ~= ':' then error('deux-points attendus', 0) end
		self.pos = self.pos + 1
		local value = parseValue(self)
		if value ~= nil then out[key] = value end
		skip(self)
		local c = peek(self)
		if c == ',' then self.pos = self.pos + 1
		elseif c == '}' then self.pos = self.pos + 1 break
		else error('objet invalide', 0) end
	end
	return out
end

parseValue = function(self)
	skip(self)
	local c = peek(self)
	if c == '{' then return parseObject(self)
	elseif c == '[' then return parseArray(self)
	elseif c == '"' then return parseString(self)
	elseif c == 't' then
		if self.text:sub(self.pos, self.pos + 3) == 'true' then self.pos = self.pos + 4 return true end
		error('littéral invalide', 0)
	elseif c == 'f' then
		if self.text:sub(self.pos, self.pos + 4) == 'false' then self.pos = self.pos + 5 return false end
		error('littéral invalide', 0)
	elseif c == 'n' then
		if self.text:sub(self.pos, self.pos + 3) == 'null' then self.pos = self.pos + 4 return nil end
		error('littéral invalide', 0)
	elseif c == '-' or c:match('%d') then
		return parseNumber(self)
	end
	error('caractère inattendu en position ' .. tostring(self.pos), 0)
end

function Json.decode(text)
	if type(text) ~= 'string' then error('texte attendu', 0) end
	local self = { text = text, pos = 1 }
	local value = parseValue(self)
	skip(self)
	if self.pos <= #self.text then error('contenu en trop après le JSON', 0) end
	return value
end

return Json

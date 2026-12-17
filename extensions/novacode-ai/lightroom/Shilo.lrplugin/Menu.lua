-- Menu.lua : affiche l'état de la connexion Shilo (menu Bibliothèque > Extensions).

local LrDialogs = import 'LrDialogs'
local LrPathUtils = import 'LrPathUtils'

local home = os.getenv('HOME') or os.getenv('USERPROFILE') or ''
local dir = LrPathUtils.child(LrPathUtils.child(home, '.shilo'), 'lightroom')

LrDialogs.message(
	'Shilo',
	'Connexion active.\n\nDossier d\'échange : ' .. dir .. '\n\nDans Shilo, sélectionne une photo dans Lightroom Classic puis demande une retouche : Shilo lit la photo sélectionnée et applique les réglages ou le preset.',
	'info'
)

/**
 * What turns the clipper into Quiet's: webpack passes the shared files through
 * these on their way to the build (`--env BRAND=quiet`). The interface itself
 * is in popup.html and style.scss beside this file.
 */
const NAME = 'Quiet Web Clipper';
/** Its own, apart from the package's: Quiet bundles this build (`VERSION` in its src/clippings/extension.rs). */
const VERSION = '1.0.4';
const HOME = 'https://github.com/guivarelaxp/quiet-md';

const PT = {
	addToObsidian: 'Salvar no Quiet',
	commandOpenClipper: 'Abrir o Quiet Web Clipper',
	extensionDescription: 'Salve páginas da web nos Clippings do Quiet.',
	templateGroupLocation: 'Nota',
	quietBridge: 'Conexão com o Quiet',
	quietBridgeDescription: 'No Quiet, abra Settings › Clippings e clique no seu navegador: a porta e a chave se preenchem sozinhas. Só digite aqui para usar outra cópia do app.',
	quietBridgePort: 'Porta',
	quietBridgePortDescription: 'A mesma que aparece em Settings › Clippings.',
	quietBridgeKey: 'Chave',
	quietBridgeKeyDescription: 'Fica guardada só neste navegador.',
	quietBridgeStatus: 'Estado',
	quietBridgeTest: 'Testar conexão',
	quietBridgeTesting: 'Testando…',
	quietBridgeConnected: 'Conectado ao Quiet.',
	quietBridgeMissing: 'Falta a chave. No Quiet, abra Settings › Clippings e clique no seu navegador.',
	quietBridgeRefused: 'A chave não confere. No Quiet, abra Settings › Clippings e clique no seu navegador de novo.',
	quietBridgeProtocol: 'As versões do Quiet e da extensão não combinam. Atualize os dois.',
	quietBridgeUnavailable: 'O Quiet não respondeu nesta porta. Abra o app e confira Settings › Clippings.',
};
const EN = {
	addToObsidian: 'Save to Quiet',
	commandOpenClipper: 'Open Quiet Web Clipper',
	extensionDescription: 'Save web pages to Clippings in Quiet.',
	templateGroupLocation: 'Note',
	quietBridge: 'Connection to Quiet',
	quietBridgeDescription: 'In Quiet, open Settings › Clippings and click your browser: the port and the key fill themselves in. Type them here only to use another copy of the app.',
	quietBridgePort: 'Port',
	quietBridgePortDescription: 'The one shown in Settings › Clippings.',
	quietBridgeKey: 'Key',
	quietBridgeKeyDescription: 'Kept in this browser only.',
	quietBridgeStatus: 'Status',
	quietBridgeTest: 'Test connection',
	quietBridgeTesting: 'Testing…',
	quietBridgeConnected: 'Connected to Quiet.',
	quietBridgeMissing: 'The key is missing. In Quiet, open Settings › Clippings and click your browser.',
	quietBridgeRefused: 'The key does not match. In Quiet, open Settings › Clippings and click your browser again.',
	quietBridgeProtocol: 'This version of Quiet and of the extension do not work together. Update both.',
	quietBridgeUnavailable: 'Quiet did not answer on this port. Open the app and check Settings › Clippings.',
};
/** Translated in the shared locales already; only the app's name changes. */
const KEPT = new Set(['addToObsidian', 'commandOpenClipper']);

function rename(text) {
	return text
		.replace(/(?:Corebrain|Obsidian) Web Clipper|Obsidian Clipper/g, NAME)
		.replace(/Obsidian|Corebrain/g, 'Quiet');
}

function messages(source, locale) {
	const all = JSON.parse(source);
	for (const entry of Object.values(all)) entry.message = rename(entry.message);
	const portuguese = locale === 'pt' || locale === 'pt_BR';
	for (const [key, message] of Object.entries(portuguese ? PT : EN)) {
		if (KEPT.has(key) && all[key] && !portuguese && locale !== 'en') continue;
		all[key] = { message };
	}
	return JSON.stringify(all);
}

function manifest(source) {
	const all = JSON.parse(source);
	Object.assign(all, { name: NAME, version: VERSION, homepage_url: HOME, description: EN.extensionDescription });
	const gecko = all.browser_specific_settings?.gecko;
	if (gecko) gecko.id = 'quiet-web-clipper@guivarelaxp.github.io';
	return JSON.stringify(all, null, '\t');
}

const LOGO = /<svg[^>]*class="logo"[\s\S]*?<\/svg>/g;
const BRIDGE = /<div class="setting-group" id="corebrain-bridge-settings">[\s\S]*?(?=<div class="setting-group" id="hotkeys-subsection">)/;
const bridge = `<div class="setting-group" id="corebrain-bridge-settings">
	<div class="setting-item setting-item-heading"><h3 data-i18n="quietBridge"></h3></div>
	<div class="setting-items">
		<div class="setting-item-description" data-i18n="quietBridgeDescription"></div>
		<div class="setting-item mod-horizontal">
			<div class="setting-item-info"><label data-i18n="quietBridgeStatus"></label><div id="corebrain-bridge-status" class="setting-item-description" role="status"></div></div>
			<div class="setting-item-control"><button type="button" id="corebrain-bridge-test" data-i18n="quietBridgeTest"></button></div>
		</div>
		<div class="setting-item mod-horizontal">
			<div class="setting-item-info"><label for="corebrain-bridge-port" data-i18n="quietBridgePort"></label><div class="setting-item-description" data-i18n="quietBridgePortDescription"></div></div>
			<div class="setting-item-control"><input id="corebrain-bridge-port" type="number" min="1" max="65535" inputmode="numeric" /></div>
		</div>
		<div class="setting-item mod-horizontal">
			<div class="setting-item-info"><label for="corebrain-bridge-token" data-i18n="quietBridgeKey"></label><div class="setting-item-description" data-i18n="quietBridgeKeyDescription"></div></div>
			<div class="setting-item-control"><input id="corebrain-bridge-token" type="password" autocomplete="off" spellcheck="false" /></div>
		</div>
	</div>
</div>
`;

function page(source, name) {
	let html = source
		.replace(LOGO, '<img class="logo" src="icons/icon128.png" alt="">')
		.replace(/<title>[^<]*(Corebrain|Obsidian)[^<]*<\/title>/, `<title>${name === 'reader.html' ? 'Quiet Reader' : NAME}</title>`)
		.replace('<span>Corebrain Web Clipper</span>', `<span>${NAME}</span>`);
	if (name === 'settings.html') {
		if (!BRIDGE.test(html)) throw new Error('settings.html: the connection group moved; see src/brands/quiet/brand.js');
		html = html.replace(BRIDGE, () => bridge);
	}
	return html;
}

module.exports = { NAME, VERSION, messages, manifest, page };

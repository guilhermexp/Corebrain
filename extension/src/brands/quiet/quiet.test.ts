// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

const conferirPonte = vi.hoisted(() => vi.fn());
vi.mock('../../utils/bridge-requests', () => ({ conferirPonte }));

import { conferirConexao, iniciais, initQuietPopup, mostrarPagina } from './popup';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const brand = require('./brand.js');

const ler = (arquivo: string) => readFileSync(resolve(arquivo), 'utf8');
const montar = (arquivo: string) => {
	const doc = new DOMParser().parseFromString(ler(`src/brands/quiet/${arquivo}`), 'text/html');
	document.body.className = doc.body.className;
	document.body.innerHTML = doc.body.innerHTML;
};
const texto = (id: string) => document.getElementById(id)?.textContent;

describe.each(['popup.html', 'side-panel.html'])('%s do Quiet', (arquivo) => {
	beforeEach(() => montar(arquivo));

	it('tem tudo o que a captura procura, uma vez so', () => {
		const ids = Array.from(document.querySelectorAll('[id]'), (e) => e.id);
		expect(new Set(ids).size).toBe(ids.length);
		for (const id of ['popup-header', 'template-select', 'note-name-field', 'note-content-field', 'path-name-field', 'vault-select', 'vault-container',
			'clip-btn', 'more-btn', 'more-dropdown', 'highlighter-mode', 'reader-mode', 'embedded-mode', 'show-variables', 'open-settings', 'interpreter',
			'prompt-context', 'model-select', 'interpret-btn', 'interpreter-error', 'aviso-duplicata', 'q-conexao', 'q-aviso', 'q-imagem', 'q-site']) {
			expect(ids, id).toContain(id);
		}
		for (const seletor of ['.clipper', '.metadata-properties', '.metadata-properties-header', '.error-message', '.secondary-actions', '.aviso-duplicata-texto']) {
			expect(document.querySelector(seletor), seletor).not.toBeNull();
		}
		expect((document.getElementById('clip-btn') as HTMLButtonElement).disabled).toBe(true);
	});

	it('nao fala de Corebrain nem de Obsidian', () => {
		expect(ler(`src/brands/quiet/${arquivo}`)).not.toMatch(/corebrain|obsidian/i);
	});
});

describe('conexao com o app', () => {
	beforeEach(() => { vi.useFakeTimers(); montar('popup.html'); conferirPonte.mockReset(); });
	afterEach(() => { window.dispatchEvent(new Event('pagehide')); vi.useRealTimers(); });

	it('diz o que falta e muda sozinha quando o app conecta', async () => {
		conferirPonte.mockResolvedValueOnce('missing-token').mockResolvedValue('conectado');
		initQuietPopup();
		await vi.advanceTimersByTimeAsync(0);
		expect(texto('q-conexao')).toBe('Desconectado');
		expect(document.getElementById('q-aviso')?.hidden).toBe(false);
		expect(texto('q-aviso-texto')).toContain('Settings › Clippings');
		await vi.advanceTimersByTimeAsync(2_000);
		expect(texto('q-conexao')).toBe('Conectado');
		expect(document.getElementById('q-aviso')?.hidden).toBe(true);
		await vi.advanceTimersByTimeAsync(10_000);
		expect(conferirPonte).toHaveBeenCalledTimes(2);
	});

	it.each(['authentication', 'unverified', 'protocol', 'unavailable'])('explica %s', async (estado) => {
		conferirPonte.mockResolvedValue(estado);
		await conferirConexao();
		expect(texto('q-aviso-titulo')).toBeTruthy();
		expect(texto('q-aviso-texto')).toBeTruthy();
	});
});

describe('anel de foco do botao que ja abre em foco', () => {
	it('so aparece com Tab, e some ao clicar', () => {
		montar('popup.html');
		conferirPonte.mockResolvedValue('conectado');
		initQuietPopup();
		const marcado = () => document.body.classList.contains('q-teclado');
		const tecla = (key: string) => document.dispatchEvent(new KeyboardEvent('keydown', { key }));
		tecla('Meta'); tecla('a');
		expect(marcado()).toBe(false);
		tecla('Tab');
		expect(marcado()).toBe(true);
		document.getElementById('clip-btn')?.dispatchEvent(new Event('pointerdown', { bubbles: true }));
		expect(marcado()).toBe(false);
		window.dispatchEvent(new Event('pagehide'));
	});
});

describe('a pagina como cartao', () => {
	beforeEach(() => montar('popup.html'));
	const imagem = () => document.getElementById('q-imagem') as HTMLImageElement;

	it('usa as iniciais do titulo, como o app', () => {
		expect(iniciais('  "éter" azul')).toBe('ÉT');
		expect(iniciais('剪藏页面')).toBe('剪藏');
		expect(iniciais('…')).toBe('');
	});

	it('mostra o site e a capa, relativa ou nao, e recusa outros esquemas', () => {
		mostrarPagina('https://www.example.com/a/b', '/capa.png');
		expect(texto('q-site')).toBe('example.com');
		expect(imagem().src).toBe('https://www.example.com/capa.png');
		mostrarPagina('https://example.com/', 'javascript:alert(1)');
		expect(imagem().hasAttribute('src')).toBe(false);
		mostrarPagina('https://example.com/', undefined);
		expect(imagem().hidden).toBe(true);
	});
});

describe('troca de marca no empacotamento', () => {
	it('nenhum idioma fica com o nome antigo', () => {
		for (const idioma of readdirSync(resolve('src/_locales'))) {
			const mensagens = JSON.parse(brand.messages(ler(`src/_locales/${idioma}/messages.json`), idioma)) as Record<string, { message: string }>;
			for (const [chave, { message }] of Object.entries(mensagens)) {
				// Enderecos e a pasta .obsidian sao nomes de verdade.
				expect(message.replace(/https?:\S+|\.obsidian/g, ''), `${idioma} ${chave}`).not.toMatch(/Corebrain|Obsidian/);
			}
			expect(mensagens.quietBridgeConnected.message).toContain('Quiet');
		}
	});

	it('o manifesto tem nome, versao e identidade proprios', () => {
		for (const navegador of ['chrome', 'firefox']) {
			const manifesto = JSON.parse(brand.manifest(ler(`src/manifest.${navegador}.json`)));
			expect(manifesto).toMatchObject({ name: 'Quiet Web Clipper', version: brand.VERSION });
			expect(JSON.stringify([manifesto.name, manifesto.description, manifesto.homepage_url])).not.toMatch(/corebrain|obsidian/i);
			expect(JSON.stringify(manifesto.web_accessible_resources)).not.toContain('pairing');
		}
		expect(JSON.parse(brand.manifest(ler('src/manifest.firefox.json'))).browser_specific_settings.gecko.id).toMatch(/^quiet-/);
	});

	it('as paginas comuns recebem o icone e a conexao do Quiet', () => {
		const config = brand.page(ler('src/settings.html'), 'settings.html');
		expect(config).toContain('data-i18n="quietBridge"');
		for (const id of ['corebrain-bridge-port', 'corebrain-bridge-token', 'corebrain-bridge-test', 'corebrain-bridge-status']) {
			expect(config.split(`id="${id}"`)).toHaveLength(2);
		}
		for (const nome of ['settings.html', 'highlights.html', 'reader.html']) {
			expect(brand.page(ler(`src/${nome}`), nome)).not.toMatch(/<svg[^>]*class="logo"|<title>[^<]*(Corebrain|Obsidian)/);
		}
	});
});

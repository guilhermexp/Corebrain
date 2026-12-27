import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createHmac } from 'node:crypto';
import browser from './browser-polyfill';
import { atenderPedidoDaPonte, consultarGaleria, gravarClip } from './bridge-requests';

const POPUP = { url: 'chrome-extension://mock-id/popup.html?context=iframe' };

let protocolo = 2;
let status = 200;
let pedidos: Array<{ rota: string; corpo?: string; signal?: AbortSignal | null }> = [];

beforeEach(() => {
	protocolo = 2;
	status = 200;
	pedidos = [];
	vi.spyOn(browser.storage.local, 'get').mockResolvedValue({ corebrain_bridge_token: 'test-token' });
	vi.stubGlobal('fetch', async (input: string, init: RequestInit = {}) => {
		const url = new URL(input);
		if (url.pathname === '/prova') {
			const prova = createHmac('sha256', 'test-token').update(`corebrain-ponte-prova:v1:${url.searchParams.get('nonce')}`).digest('hex');
			return Response.json({ plugin: 'clippings-gallery', protocol: protocolo, prova });
		}
		pedidos.push({ rota: url.pathname, corpo: init.body as string | undefined, signal: init.signal });
		return Response.json(url.pathname === '/tem' ? { existe: true, caminho: 'a' } : { ok: true, caminho: 'a', duplicata: false }, { status });
	});
	// As duas pontas de verdade: o que o popup manda chega ao segundo plano como copia.
	vi.spyOn(browser.runtime, 'sendMessage').mockImplementation(async (message: unknown) => structuredClone(await atenderPedidoDaPonte(structuredClone(message), POPUP)));
});
afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

describe('pedidos do popup a ponte', () => {
	test('consulta e grava pelo segundo plano, com limite de tempo', async () => {
		expect(await consultarGaleria('https://a.dev')).toEqual({ existe: true, caminho: 'a' });
		expect(await gravarClip('texto', 'Nota', 'Clippings')).toEqual({ caminho: 'a', duplicata: false });
		expect(pedidos.map((p) => p.rota)).toEqual(['/tem', '/clip']);
		expect(JSON.parse(pedidos[1].corpo ?? '')).toEqual({ conteudo: 'texto', nome: 'Nota', pasta: 'Clippings' });
		expect(pedidos.every((p) => p.signal instanceof AbortSignal)).toBe(true);
	});

	test.each([
		['protocolo', () => { protocolo = 1; }],
		['pareamento', () => { status = 401; }],
		['recusado', () => { status = 500; }],
		['recusado', () => { status = 409; }],
		['sem-confirmacao', () => { vi.stubGlobal('fetch', async () => { throw new TypeError('Failed to fetch'); }); }],
	])('diz ao popup que a falha foi de %s', async (motivo, preparar) => {
		preparar();
		await expect(gravarClip('texto', 'Nota', '')).rejects.toMatchObject({ name: 'PonteFalhou', motivo });
	});

	test('segundo plano sem resposta nao vira sucesso', async () => {
		vi.spyOn(browser.runtime, 'sendMessage').mockResolvedValue(undefined);
		await expect(gravarClip('texto', 'Nota', '')).rejects.toMatchObject({ motivo: 'sem-confirmacao' });
	});

	test('so atende paginas da extensao, e so os seus pedidos', () => {
		const pedido = { action: 'bridge-clip', conteudo: 'x', nome: 'x', pasta: '' };
		for (const sender of [{ url: 'https://evil.example/' }, { url: 'chrome-extension://outra/popup.html' }, {}]) {
			expect(atenderPedidoDaPonte(pedido, sender)).toBeUndefined();
		}
		expect(atenderPedidoDaPonte({ action: 'getTabInfo' }, POPUP)).toBeUndefined();
		expect(atenderPedidoDaPonte(null, POPUP)).toBeUndefined();
		expect(pedidos).toEqual([]);
	});
});

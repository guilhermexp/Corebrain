import { describe, test, expect, beforeEach, vi } from 'vitest';
import { createHmac } from 'node:crypto';
import browser from './browser-polyfill';
import { buscarBookmarks, bookmarkParaNota, pluginDisponivel, enviarPelaPonte, clipPelaPonte, jaNaGaleria, podeAvancarMarcador, DEFAULT_X_BOOKMARK_FOLDER, estaLogadoNoX } from './x-bookmarks';

/**
 * O que importa aqui e a parada incremental e a paginacao: sao um loop com
 * varias saidas, e falham em silencio (sync que rebaixa tudo toda vez, ou que
 * para cedo e perde bookmark). O parse tambem entra, porque o JSON do X e cheio
 * de campo opcional aninhado.
 */

function tweet(id: string, autor = 'alguem', texto = 'oi') {
	return {
		entryId: `tweet-${id}`,
		content: {
			itemContent: {
				tweet_results: {
					result: {
						legacy: {
							id_str: id,
							full_text: texto,
							created_at: 'Sun Aug 02 16:10:04 +0000 2026',
							entities: { urls: [{ expanded_url: 'https://exemplo.com' }] },
							extended_entities: { media: [{ media_url_https: 'https://img/1.jpg' }] },
						},
						core: { user_results: { result: { core: { screen_name: autor, name: 'Nome ' + autor } } } },
					},
				},
			},
		},
	};
}

const cursor = (v: string) => ({ entryId: `cursor-bottom-${v}`, content: { value: v } });

function pagina(entries: unknown[]) {
	return { data: { bookmark_timeline_v2: { timeline: { instructions: [{ entries }] } } } };
}

function mockFetch(paginas: unknown[]) {
	let i = 0;
	return vi.fn(async () => ({
		ok: true,
		status: 200,
		json: async () => paginas[Math.min(i++, paginas.length - 1)],
	})) as unknown as typeof fetch;
}

function stubBridgeFetch(handler: (url: string, init: RequestInit) => unknown) {
	vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
		if (url.includes('/prova?')) {
			const stored = await browser.storage.local.get('corebrain_bridge_token');
			const nonce = new URL(url).searchParams.get('nonce');
			const prova = createHmac('sha256', String(stored.corebrain_bridge_token)).update(`corebrain-ponte-prova:v1:${nonce}`).digest('hex');
			return { ok: true, status: 200, json: async () => ({ plugin: 'clippings-gallery', protocol: 2, prova }) };
		}
		return handler(url, init);
	});
}

beforeEach(() => {
	vi.restoreAllMocks();
	vi.spyOn(browser.storage.local, 'get').mockResolvedValue({ corebrain_bridge_token: 'valid' });
	(globalThis as any).chrome = {
		cookies: { get: async ({ name }: { name: string }) => ({ value: name === 'ct0' ? 'csrf' : 'tok' }) },
		storage: { local: { get: async () => ({}), set: async () => undefined } },
	};
});

test('cookie API failure returns an actionable login status error', async () => {
	vi.stubGlobal('chrome', { cookies: { get: vi.fn().mockRejectedValue(new Error('cookies indisponíveis')) } });
	await expect(estaLogadoNoX()).resolves.toEqual({ logado: false, error: 'cookies indisponíveis' });
});

describe('buscarBookmarks', () => {
	test('pagina ate o fim quando nao ha marcador', async () => {
		globalThis.fetch = mockFetch([
			pagina([tweet('1'), tweet('2'), cursor('c1')]),
			pagina([tweet('3'), cursor('c2')]),
			pagina([]),
		]);
		const r = await buscarBookmarks();
		expect(r.novos.map((b) => b.id)).toEqual(['1', '2', '3']);
		expect(r.alcancouFim).toBe(true);
	});

	test('para no ultimo id conhecido e nao repete o que ja foi salvo', async () => {
		globalThis.fetch = mockFetch([pagina([tweet('9'), tweet('8'), tweet('7'), cursor('c1')])]);
		const r = await buscarBookmarks('8');
		expect(r.novos.map((b) => b.id)).toEqual(['9']); // '8' e o que ja tinhamos; '7' e mais antigo
		expect(r.paginas).toBe(1); // nao pode continuar paginando depois de achar
		expect(r.alcancouFim).toBe(true);
	});

	test('nao entra em loop quando o cursor se repete', async () => {
		globalThis.fetch = mockFetch([pagina([tweet('1'), cursor('mesmo')])]);
		const r = await buscarBookmarks();
		expect(r.paginas).toBe(2); // segunda chamada devolve o mesmo cursor e ele para
		expect(r.alcancouFim).toBe(true);
	});

	test('marks a max-page truncation as incomplete so its cursor is not skipped', async () => {
		globalThis.fetch = mockFetch([pagina([tweet('1'), cursor('next')])]);
		const r = await buscarBookmarks(undefined, undefined, 1);
		expect(r.alcancouFim).toBe(false);
		expect(podeAvancarMarcador(r.novos.length, 1, 0, 0, r.alcancouFim)).toBe(false);
	});

	test('extrai autor, midia e links do JSON aninhado do X', async () => {
		globalThis.fetch = mockFetch([pagina([tweet('42', 'yetone', 'terminal em 2026')]), pagina([])]);
		const [b] = (await buscarBookmarks()).novos;
		expect(b).toMatchObject({
			id: '42',
			autor: 'yetone',
			nomeAutor: 'Nome yetone',
			texto: 'terminal em 2026',
			url: 'https://x.com/yetone/status/42',
			midia: ['https://img/1.jpg'],
			links: ['https://exemplo.com'],
		});
	});

	test('avisa de forma acionavel quando o X rotaciona o queryId', async () => {
		globalThis.fetch = vi.fn(async () => ({
			ok: false,
			status: 404,
			text: async () => 'Operation not found',
		})) as unknown as typeof fetch;
		await expect(buscarBookmarks()).rejects.toThrow(/x\.com\/i\/bookmarks/);
	});

	test('sem sessao, falha explicando o motivo', async () => {
		(globalThis as any).chrome.cookies.get = async () => null;
		await expect(buscarBookmarks()).rejects.toThrow(/sessao do X/i);
	});
});

describe('bookmarkParaNota', () => {
	const base = {
		id: '42', autor: 'yetone', nomeAutor: 'Yetone',
		texto: 'terminal em 2026 https://t.co/abc', url: 'https://x.com/yetone/status/42',
		criadoEm: 'Sun Aug 02 16:10:04 +0000 2026',
		midia: ['https://img/1.jpg'], links: ['https://exemplo.com'],
	};

	test('gera frontmatter que a galeria consegue ler', () => {
		const { conteudo } = bookmarkParaNota(base);
		expect(conteudo).toMatch(/^---\n/);
		expect(conteudo).toContain('source: "https://x.com/yetone/status/42"');
		expect(conteudo).toContain('image: "https://img/1.jpg"'); // e o que vira capa
		expect(conteudo).toContain('created: 2026-08-02');
		expect(conteudo).toContain('- "x-bookmark"');
	});

	test('author sai como texto puro, sem wikilink', () => {
		// [[Fulano]] cria uma nota fantasma por autor: no vault viraram 1163 nos
		// no grafo que nao existem como nota nenhuma.
		const { conteudo } = bookmarkParaNota(base);
		expect(conteudo).toContain('author:\n  - "Yetone"');
		expect(conteudo).not.toContain('[[');
	});

	test('aspas no nome do autor nao quebram o YAML', () => {
		// era o unico campo interpolado cru, sem passar pelo y()
		const { conteudo } = bookmarkParaNota({ ...base, nomeAutor: 'O "Cara" \\ da Silva' });
		const linha = conteudo.split('\n').find((l) => l.startsWith('  - '))!;
		expect(() => JSON.parse(linha.slice('  - '.length))).not.toThrow();
		expect(JSON.parse(linha.slice('  - '.length))).toBe('O "Cara" \\ da Silva');
	});

	test('o texto sai com > e &, nao com os codigos que o X manda', () => {
		const { conteudo } = bookmarkParaNota({ ...base, texto: 'scores 0 to 8 &gt; breaks down R&amp;D, literal &amp;gt;' });
		expect(conteudo).toContain('scores 0 to 8 > breaks down R&D, literal &gt;');
	});

	test('tira o encurtador t.co do texto', () => {
		expect(bookmarkParaNota(base).conteudo).not.toContain('t.co/abc');
	});

	test('nome do arquivo nao leva caractere proibido', () => {
		const { nome } = bookmarkParaNota({ ...base, texto: 'a/b:c*d?e"f<g>h|i' });
		expect(nome).not.toMatch(/[\\/:*?"<>|]/);
	});

	test('aspas no texto nao quebram o YAML', () => {
		const { conteudo } = bookmarkParaNota({ ...base, texto: 'ele disse "oi" e saiu' });
		const linha = conteudo.split('\n').find((l) => l.startsWith('description:'))!;
		expect(() => JSON.parse(linha.slice('description: '.length))).not.toThrow();
	});

	test('sem midia, nao emite image vazio', () => {
		expect(bookmarkParaNota({ ...base, midia: [] }).conteudo).not.toContain('image:');
	});
});

describe('ponte com o plugin do Obsidian', () => {
	const bm = {
		id: '1', autor: 'a', nomeAutor: 'A', texto: 'oi', url: 'https://x.com/a/status/1',
		criadoEm: 'Sun Aug 02 16:10:04 +0000 2026', midia: [], links: [],
	};

	test('detecta o plugin pelo /ping', async () => {
		stubBridgeFetch(vi.fn(async () => ({ ok: true, json: async () => ({ protocol: 2, plugin: 'clippings-gallery' }) })));
		expect(await pluginDisponivel()).toBe(true);
	});

	test('sync rejects incompatible bridge protocol instead of falling back', async () => {
		stubBridgeFetch(vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ protocol: 1, plugin: 'clippings-gallery' }) })));
		await expect(pluginDisponivel()).rejects.toThrow(/protocol/i);
	});

	test('plugin fora do ar nao explode, so devolve false', async () => {
		globalThis.fetch = vi.fn(async () => { throw new Error('ECONNREFUSED'); }) as unknown as typeof fetch;
		expect(await pluginDisponivel()).toBe(false);
	});

	test('manda TUDO num POST so — e o que evita roubos de foco repetidos', async () => {
		const chamadas: any[] = [];
		stubBridgeFetch(vi.fn(async (url: string, opts: RequestInit) => {
			chamadas.push({ url, body: JSON.parse(String(opts.body)) });
			return { ok: true, json: async () => ({ criados: 3, pulados: 0, erros: 0 }) };
		}));

		const r = await enviarPelaPonte([bm, { ...bm, id: '2' }, { ...bm, id: '3' }], 'X Bookmarks');
		expect(chamadas).toHaveLength(1); // UMA requisicao, nao uma por nota
		expect(chamadas[0].body.bookmarks).toHaveLength(3);
		expect(chamadas[0].body.pasta).toBe('X Bookmarks');
		expect(r.criados).toBe(3);
	});

	test('erro do plugin vira excecao, pra cair no fallback', async () => {
		stubBridgeFetch(vi.fn(async () => ({ ok: false, status: 500 })));
		await expect(enviarPelaPonte([bm], 'p')).rejects.toThrow(/500/);
	});

	test('nenhum bookmark leva meio emoji nem nome maior do que a ponte aceita', async () => {
		const textos = ['a'.repeat(59) + '😀 fim', 'b'.repeat(79) + '😀 fim', 'c'.repeat(299) + '😀 fim', '漢'.repeat(200), 'solto \ud83d aqui'];
		for (const texto of textos) {
			const nota = bookmarkParaNota({ ...bm, autor: 'conta_com_nome15', texto });
			expect(JSON.stringify(nota)).not.toMatch(/\\u+d[89a-f]/i);
			expect(new TextEncoder().encode(nota.nome).length).toBeLessThanOrEqual(180);
		}
	});

	test('um item que o app recusa nao leva o lote junto, e os outros guardam a posicao', async () => {
		const gravados: Array<[string, number]> = [];
		stubBridgeFetch(vi.fn(async (_url: string, opts: RequestInit) => {
			const { posicao, bookmarks } = JSON.parse(String(opts.body));
			if (bookmarks.some((b: any) => b.source.endsWith('/37'))) return { ok: false, status: 400 };
			bookmarks.forEach((b: any, i: number) => gravados.push([b.source.split('/').pop(), posicao + i]));
			return { ok: true, status: 200, json: async () => ({ criados: bookmarks.length, pulados: 0, erros: 0 }) };
		}));
		const cem = Array.from({ length: 100 }, (_, i) => ({ ...bm, id: String(i), url: `https://x.com/a/status/${i}` }));
		expect(await enviarPelaPonte(cem, 'p', 500)).toEqual({ criados: 99, pulados: 0, erros: 1 });
		expect(gravados.every(([id, posicao]) => posicao === 500 + Number(id))).toBe(true);
	});

	test('espera e tenta de novo quando o app nao responde na hora', async () => {
		const espera = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((f: () => void) => { queueMicrotask(f); return 0; }) as any);
		try {
			let vezes = 0;
			stubBridgeFetch(vi.fn(async () => {
				if (++vezes === 1) throw new TypeError('Failed to fetch');
				if (vezes === 2) return { ok: false, status: 503 };
				return { ok: true, status: 200, json: async () => ({ criados: 1, pulados: 0, erros: 0 }) };
			}));
			expect(await enviarPelaPonte([bm], 'p')).toEqual({ criados: 1, pulados: 0, erros: 0 });
			expect(vezes).toBe(3);
		} finally { espera.mockRestore(); }
	});
});
	test('unpaired clipping refuses to send the page without a token', async () => {
		vi.spyOn(browser.storage.local, 'get').mockResolvedValue({});
		const fetcher = vi.fn();
		vi.stubGlobal('fetch', fetcher);
		await expect(jaNaGaleria('https://example.com')).resolves.toBeNull();
		await expect(clipPelaPonte('private body', 'note', 'Clippings')).rejects.toThrow(/token/i);
		// only the app's pairing file was looked for, never the bridge
		expect(fetcher.mock.calls.every(([url]) => String(url).endsWith('/pairing.json'))).toBe(true);
	});


	test('does not fall back to a URI when the bridge identity is unverified', async () => {
		vi.spyOn(browser.storage.local, 'get').mockResolvedValue({ corebrain_bridge_token: 'paired-token' });
		const fetcher = vi.fn(async () => ({
			ok: true, status: 200, json: async () => ({ plugin: 'clippings-gallery', protocol: 2, prova: 'invalid' }),
		}));
		vi.stubGlobal('fetch', fetcher);
		await expect(clipPelaPonte('private body', 'note', 'Clippings')).rejects.toMatchObject({ name: 'BridgeUnverifiedError' });
		expect(fetcher).toHaveBeenCalledTimes(1);
	});

describe('authenticated Corebrain bridge', () => {
	test.each([
		{ ok: true, caminho: '', duplicata: false },
		{ ok: true, caminho: '   ', duplicata: false },
		{ ok: true, caminho: 'Clippings/test.md' },
		{ ok: true, caminho: 'Clippings/test.md', duplicata: 'false' },
		{ ok: 'true', caminho: 'Clippings/test.md', duplicata: false },
	])('rejects malformed clip acknowledgement %#', async (ack) => {
		stubBridgeFetch(vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ack }));
		await expect(clipPelaPonte('body', 'note', 'Clippings')).rejects.toThrow();
	});

	test('uses Clippings as the fresh-install X bookmark folder', () => {
		expect(DEFAULT_X_BOOKMARK_FOLDER).toBe('Clippings');
	});

	test('does not advance the cursor when any fetched bookmark failed', () => {
		expect(podeAvancarMarcador(3, 2, 0, 1, true)).toBe(false);
		expect(podeAvancarMarcador(3, 2, 1, 0, true)).toBe(true);
		expect(podeAvancarMarcador(3, 3, 0, 0, false)).toBe(false);
		expect(podeAvancarMarcador(0, 0, 0, 0, true)).toBe(false);
	});

	test('uses configured port and bearer token for bridge requests', async () => {
		const get = vi.spyOn(browser.storage.local, 'get').mockResolvedValue({
			corebrain_bridge_port: 27126,
			corebrain_bridge_token: 'secret-token',
		} as any);
		const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ existe: false }) });
		stubBridgeFetch(fetcher);
		await jaNaGaleria('https://a.dev');
		const sentHeaders = fetcher.mock.calls[0][1].headers as Headers;
		expect(sentHeaders.get('Authorization')).toBe('Bearer secret-token');
		expect(fetcher.mock.calls[0][0]).toBe('http://127.0.0.1:27126/tem?url=https%3A%2F%2Fa.dev');
		expect(get).toHaveBeenCalled();
	});

	test('does not fall back to obsidian URI when bridge authentication fails', async () => {
		vi.spyOn(browser.storage.local, 'get').mockResolvedValue({
			corebrain_bridge_port: 27125,
			corebrain_bridge_token: 'wrong',
		} as any);
		stubBridgeFetch(vi.fn().mockResolvedValue({ ok: false, status: 401, text: async () => '' }));
		await expect(clipPelaPonte('body', 'note', 'Clippings')).rejects.toThrow(/authentication/i);
	});

	test('does not fall back to obsidian URI when bridge rejects the payload', async () => {
		vi.spyOn(browser.storage.local, 'get').mockResolvedValue({
			corebrain_bridge_port: 27125,
			corebrain_bridge_token: 'valid',
		} as any);
		stubBridgeFetch(vi.fn().mockResolvedValue({ ok: false, status: 413, text: async () => '' }));
		await expect(clipPelaPonte('body', 'note', 'Clippings')).rejects.toThrow(/413/);
	});

	test('normalizes bridge filenames without changing the note content', async () => {
		vi.spyOn(browser.storage.local, 'get').mockResolvedValue({
			corebrain_bridge_port: 27125,
			corebrain_bridge_token: 'valid',
		} as any);
		const conteudo = '---\ntitle: "A / title"\n---\n\nThe note body stays byte-for-byte intact.';
		const nome = ' . GitHub: Corebrain bridge rejects long clipping titles / preserve note content while creating safe Obsidian filenames [regression]  . GitHub: Corebrain bridge rejects long clipping titles / preserve note content while creating safe Obsidian filenames [regression]  . GitHub: Corebrain bridg^';
		expect(nome.length).toBe(293);
		const fetcher = vi.fn().mockResolvedValue({
			ok: true,
			status: 200,
			json: async () => ({ ok: true, caminho: 'Clippings/note.md', duplicata: false }),
		});
		stubBridgeFetch(fetcher);

		await clipPelaPonte(conteudo, nome, 'Clippings');

		const payload = JSON.parse(fetcher.mock.calls[0][1].body as string);
		expect(payload.conteudo).toBe(conteudo);
		expect(payload.nome).not.toBe(nome);
		expect(payload.nome).toMatch(/^[^.].{0,179}$/);
		expect(payload.nome).not.toMatch(/[\\/:*?"<>|#\[\]\^\0\r\n]/);
	});

	test('keeps unicode filenames within the bridge UTF-16 and UTF-8 limits', async () => {
		vi.spyOn(browser.storage.local, 'get').mockResolvedValue({
			corebrain_bridge_port: 27125,
			corebrain_bridge_token: 'valid',
		} as any);
		const nome = '😀'.repeat(120) + ' — GitHub title';
		const fetcher = vi.fn().mockResolvedValue({
			ok: true,
			status: 200,
			json: async () => ({ ok: true, caminho: 'Clippings/note.md', duplicata: false }),
		});
		stubBridgeFetch(fetcher);

		await clipPelaPonte('unchanged content', nome, 'Clippings');

		const payload = JSON.parse(fetcher.mock.calls[0][1].body as string);
		const encoded = new TextEncoder().encode(payload.nome);
		expect(payload.nome.length).toBeLessThanOrEqual(180);
		expect(encoded.length).toBeLessThanOrEqual(180);
		expect(payload.nome).not.toMatch(/[\\/:*?"<>|#\[\]\^\0\r\n]/);
		expect([...payload.nome].every((char) => {
			const codePoint = char.codePointAt(0)!;
			return codePoint < 0xd800 || codePoint > 0xdfff;
		})).toBe(true);
	});

	test('does not leave a surrogate for the plugin 120-unit filename slice', async () => {
		vi.spyOn(browser.storage.local, 'get').mockResolvedValue({
			corebrain_bridge_port: 27125,
			corebrain_bridge_token: 'valid',
		} as any);
		const fetcher = vi.fn().mockResolvedValue({
			ok: true,
			status: 200,
			json: async () => ({ ok: true, caminho: 'Clippings/note.md', duplicata: false }),
		});
		stubBridgeFetch(fetcher);

		await clipPelaPonte('unchanged content', 'a'.repeat(119) + '😀', 'Clippings');

		const payload = JSON.parse(fetcher.mock.calls[0][1].body as string);
		expect(payload.nome).toBe('a'.repeat(119));
		expect(payload.nome.slice(0, 120)).toBe(payload.nome);
	});

	test.each([
		['. .hidden', 'hidden'],
		['^', 'Untitled'],
		['\ud800.hidden', 'hidden'],
		['a'.repeat(293), 'a'.repeat(120)],
	])('normalizes edge-case title %s', async (name, expected) => {
		const fetcher = vi.fn().mockResolvedValue({
			ok: true, status: 200,
			json: async () => ({ ok: true, caminho: 'Clippings/note.md', duplicata: false }),
		});
		stubBridgeFetch(fetcher);
		await clipPelaPonte('body', name, 'Clippings');
		expect(JSON.parse(fetcher.mock.calls[0][1].body as string).nome).toBe(expected);
	});

	test('uses a deterministic fallback when filename normalization is empty', async () => {
		vi.spyOn(browser.storage.local, 'get').mockResolvedValue({
			corebrain_bridge_port: 27125,
			corebrain_bridge_token: 'valid',
		} as any);
		const fetcher = vi.fn().mockResolvedValue({
			ok: true,
			status: 200,
			json: async () => ({ ok: true, caminho: 'Clippings/Untitled.md', duplicata: false }),
		});
		stubBridgeFetch(fetcher);

		await clipPelaPonte('unchanged content', '///:*?"<>|#[]', 'Clippings');

		const payload = JSON.parse(fetcher.mock.calls[0][1].body as string);
		expect(payload.nome).toBe('Untitled');
	});
});

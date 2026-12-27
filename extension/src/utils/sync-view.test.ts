// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { novoAndamento, pintarAndamento, resumirAndamento } from './sync-view';

const id = (nome: string) => document.getElementById(nome)!;
const visivel = (nome: string) => !id(nome).classList.contains('is-hidden');

describe('andamento de uma importacao no painel do Quiet', () => {
	beforeEach(() => {
		document.body.innerHTML = new DOMParser().parseFromString(readFileSync('src/brands/quiet/popup.html', 'utf8'), 'text/html').body.innerHTML;
	});

	it.each(['x-sync', 'instagram-sync'] as const)('%s: procura sem total, salva com barra e termina sem ela', (pre) => {
		pintarAndamento(pre, 'X', novoAndamento('buscando', { encontrados: 199 }));
		expect(id(`${pre}-contagem`).textContent).toBe('199 encontrados');
		expect(id(`${pre}-progresso`).classList.contains('indeterminado')).toBe(true);
		expect(visivel(`${pre}-cancelar`)).toBe(true);

		pintarAndamento(pre, 'X', novoAndamento('salvando', { feitos: 300, total: 1200 }));
		expect(id(`${pre}-contagem`).textContent).toBe('300 de 1.200');
		expect(id(`${pre}-progresso`).style.width).toBe('25%');
		expect(id(`${pre}-progresso`).parentElement!.getAttribute('aria-valuenow')).toBe('25');

		pintarAndamento(pre, 'X', novoAndamento('pronto', { salvos: 1, pulados: 3 }));
		expect(id(`${pre}-texto`).textContent).toBe('1 novo · 3 já estavam aqui');
		expect(id(`${pre}-progresso`).parentElement!.hidden).toBe(true);
		expect(visivel(`${pre}-cancelar`)).toBe(false);
		expect(visivel(`${pre}-repetir`)).toBe(false);
	});

	it('diz onde parou, por que, e oferece tentar de novo', () => {
		pintarAndamento('x-sync', 'X', novoAndamento('erro', { feitos: 100, total: 480, erro: 'O Quiet parou de responder.' }));
		expect(id('x-sync-texto').textContent).toBe('Parou em 100 de 480');
		expect(id('x-sync-detalhe').textContent).toBe('O Quiet parou de responder.');
		expect(visivel('x-sync-repetir')).toBe(true);
		expect(id('x-sync').classList.contains('esta-sincronizando')).toBe(false);
	});

	it('conta o que nao entrou', () => {
		expect(resumirAndamento('X', novoAndamento('parcial', { salvos: 397, erros: 3 })).texto).toBe('397 novos · 3 não entraram');
		expect(resumirAndamento('X', novoAndamento('pronto')).texto).toBe('Tudo em dia');
	});
});

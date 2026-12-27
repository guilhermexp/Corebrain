import browser from 'webextension-polyfill';
import { isQuiet } from './brand';
import { emAndamento, novoAndamento, pintarAndamento, PRAZO_DO_RESULTADO_MS, type Andamento } from './sync-view';

/**
 * Botao + barra de progresso do sync de bookmarks no popup.
 *
 * O trabalho pesado roda no service worker de proposito: o popup fecha assim que
 * perde o foco, e mataria a paginacao no meio. Aqui so mostramos o andamento e,
 * se o popup for reaberto, voltamos a acompanhar o que ja estava rodando.
 */

function el<T extends HTMLElement>(id: string): T | null {
	return document.getElementById(id) as T | null;
}

/** O andamento numa linha so, como o painel do Corebrain mostra. */
export function frase(a: Andamento): string {
	if (a.cancelando && emAndamento(a)) return 'Cancelando…';
	const contagem = [
		a.salvos > 0 ? `${a.salvos} salvos` : '',
		a.pulados > 0 ? `${a.pulados} já existiam` : '',
	].filter(Boolean).join(' · ');
	switch (a.fase) {
		case 'conferindo': return 'Verificando sessão do X…';
		case 'buscando': return a.encontrados ? `Buscando no X… ${a.encontrados} bookmarks` : 'Buscando no X…';
		case 'salvando': return `Gravando ${a.feitos} de ${a.total}…`;
		case 'cancelado': return 'Cancelado.';
		case 'erro': return a.erro || 'Falhou ao sincronizar.';
		case 'parcial': {
			const motivo = a.erros > 0 ? `Sincronização com falhas — ${a.erros} erros` : 'Sincronização parcial';
			return `${motivo}${contagem ? ` · ${contagem}` : ''}`;
		}
		case 'pronto':
			if (a.salvos > 0) return `${a.salvos} bookmarks salvos${a.pulados ? ` · ${a.pulados} já existiam` : ''}`;
			return a.pulados > 0 ? `Tudo em dia — ${a.pulados} já existiam.` : 'Tudo em dia — nenhum bookmark novo.';
	}
}

let sumir: ReturnType<typeof setTimeout> | undefined;

function mostrar(a: Andamento): void {
	clearTimeout(sumir);
	// No Quiet o resultado fica a vista: some so ao fechar o painel ou importar de novo.
	if (isQuiet) return pintarAndamento('x-sync', 'X', a);
	const caixa = el('x-sync-status');
	const txt = el('x-sync-texto');
	const barra = el('x-sync-progresso');
	if (!caixa || !txt || !barra) return;
	const rodando = emAndamento(a);
	const falhou = a.fase === 'erro' || a.fase === 'parcial';
	caixa.classList.remove('is-hidden');
	caixa.classList.toggle('tem-erro', falhou);
	txt.textContent = frase(a);
	const pct = a.fase === 'pronto' ? 100 : a.fase === 'salvando' && a.total ? (a.feitos / a.total) * 100 : rodando ? undefined : 0;
	// sem pct conhecido, a barra fica indeterminada (a fase de busca nao sabe o total)
	barra.classList.toggle('indeterminado', pct === undefined);
	barra.style.width = pct === undefined ? '100%' : `${Math.min(100, Math.round(pct))}%`;
	el('x-sync')?.classList.toggle('esta-sincronizando', rodando);
	if (!rodando) sumir = setTimeout(() => caixa.classList.add('is-hidden'), falhou ? 8000 : 4000);
}

/** O que o service worker respondeu no fim, para quem nao recebeu a ultima mensagem. */
function doResultado(r: any): Andamento {
	const contagens = { salvos: Number(r?.salvos) || 0, pulados: Number(r?.pulados) || 0, erros: Number(r?.erros) || 0 };
	if (r?.cancelado) return novoAndamento('cancelado', contagens);
	return novoAndamento(contagens.erros > 0 || r?.incompleto ? 'parcial' : 'pronto', contagens);
}

export function initXSync(): void {
	const botao = el<HTMLAnchorElement>('x-sync');
	if (!botao) return;
	let atual: Andamento | undefined;
	const receber = (a: Andamento) => { atual = a; mostrar(a); };

	browser.runtime.onMessage.addListener((message: unknown): undefined => {
		const msg = message as { action?: string; andamento?: Andamento };
		if (msg?.action === 'x-bookmarks-andamento' && msg.andamento) receber(msg.andamento);
		return undefined;
	});

	// Reaberto no meio de um sync, ou logo depois de um que acabou com o painel fechado.
	void Promise.resolve(browser.runtime.sendMessage({ action: 'x-bookmarks-andamento-atual' })).then((r) => {
		const a = (r as { andamento?: Andamento } | undefined)?.andamento;
		if (a && !atual && (emAndamento(a) || Date.now() - a.em < PRAZO_DO_RESULTADO_MS)) receber(a);
	}).catch(() => {});

	el('x-sync-cancelar')?.addEventListener('click', (e) => {
		e.preventDefault();
		if (atual) receber({ ...atual, cancelando: true });
		void browser.runtime.sendMessage({ action: 'x-bookmarks-cancelar' });
	});
	el('x-sync-repetir')?.addEventListener('click', () => botao.click());

	botao.addEventListener('click', async (e) => {
		e.preventDefault();
		if (emAndamento(atual)) return;
		receber(novoAndamento('conferindo'));
		try {
			const st = await browser.runtime.sendMessage({ action: 'x-bookmarks-status' }) as { logado?: boolean; error?: string } | undefined;
			if (!st?.logado) return receber(novoAndamento('erro', { erro: st?.error || 'Faça login em x.com para sincronizar.' }));
			receber(novoAndamento('buscando'));
			const r: any = await browser.runtime.sendMessage({ action: 'x-bookmarks-sync-e-salvar' });
			// A mensagem do fim costuma chegar antes e sabe mais (onde parou): nao a troca.
			if (atual && !emAndamento(atual)) return;
			receber(r?.success ? doResultado(r) : { ...(atual ?? novoAndamento('erro')), fase: 'erro', erro: r?.error || 'Falhou ao sincronizar.', cancelando: false, em: Date.now() });
		} catch (err) {
			receber(novoAndamento('erro', { erro: (err as Error).message || 'Erro inesperado.' }));
		}
	});
}

/**
 * O andamento de uma importacao (X ou Instagram) como o painel do Quiet mostra:
 * uma frase, a contagem ao lado, a barra e uma linha de detalhe.
 */
export type FaseDaImportacao = 'conferindo' | 'buscando' | 'salvando' | 'pronto' | 'parcial' | 'cancelado' | 'erro';

export interface Andamento {
	fase: FaseDaImportacao;
	encontrados: number;
	feitos: number;
	total: number;
	salvos: number;
	pulados: number;
	erros: number;
	/** O motivo, em `erro` e as vezes em `parcial`. */
	erro?: string;
	cancelando?: boolean;
	/** Quando foi escrito (ms). */
	em: number;
}

/** Um resultado mais velho que isto nao aparece mais ao abrir o painel. */
export const PRAZO_DO_RESULTADO_MS = 10 * 60_000;

export function novoAndamento(fase: FaseDaImportacao, resto: Partial<Andamento> = {}): Andamento {
	return { encontrados: 0, feitos: 0, total: 0, salvos: 0, pulados: 0, erros: 0, ...resto, fase, em: Date.now() };
}

export function emAndamento(a: Andamento | undefined): boolean {
	return !!a && ['conferindo', 'buscando', 'salvando'].includes(a.fase);
}

const numero = (n: number) => n.toLocaleString('pt-BR');
const contar = (n: number, um: string, varios: string) => `${numero(n)} ${n === 1 ? um : varios}`;
const juntar = (...partes: Array<string | false | undefined>) => partes.filter(Boolean).join(' · ');

export function resumirAndamento(rede: string, a: Andamento): { texto: string; contagem: string; detalhe: string } {
	const continua = 'Pode fechar, a importação continua.';
	const novos = a.salvos > 0 && contar(a.salvos, 'novo', 'novos');
	const antigos = a.pulados > 0 && contar(a.pulados, 'já estava aqui', 'já estavam aqui');
	if (a.cancelando && emAndamento(a)) return { texto: 'Cancelando…', contagem: '', detalhe: '' };
	switch (a.fase) {
		case 'conferindo':
			return { texto: `Conferindo sua conta no ${rede}…`, contagem: '', detalhe: '' };
		case 'buscando':
			return { texto: `Procurando no ${rede}`, contagem: a.encontrados ? contar(a.encontrados, 'encontrado', 'encontrados') : '', detalhe: continua };
		case 'salvando':
			return { texto: 'Salvando no Quiet', contagem: `${numero(a.feitos)} de ${numero(a.total)}`, detalhe: continua };
		case 'pronto':
			return novos
				? { texto: juntar(novos, antigos), contagem: '', detalhe: '' }
				: { texto: 'Tudo em dia', contagem: '', detalhe: antigos ? `${antigos}.` : 'Nada novo para trazer.' };
		case 'parcial':
			return {
				texto: juntar(novos, antigos, a.erros > 0 && contar(a.erros, 'não entrou', 'não entraram')) || 'A importação parou antes do fim',
				contagem: '',
				detalhe: a.erro || 'Tente de novo para trazer o que falta.',
			};
		case 'cancelado':
			return { texto: juntar('Cancelado', novos), contagem: '', detalhe: '' };
		case 'erro':
			return {
				texto: a.total > 0 ? `Parou em ${numero(a.feitos)} de ${numero(a.total)}` : 'Não deu para importar',
				contagem: '',
				detalhe: a.erro || 'Erro inesperado.',
			};
	}
}

/** Escreve so o que mudou: o leitor de tela repetiria um texto reescrito igual. */
function escrever(id: string, texto: string): void {
	const alvo = document.getElementById(id);
	if (alvo && alvo.textContent !== texto) alvo.textContent = texto;
}

export function pintarAndamento(prefixo: 'x-sync' | 'instagram-sync', rede: string, a: Andamento): void {
	const caixa = document.getElementById(`${prefixo}-status`);
	const barra = document.getElementById(`${prefixo}-progresso`);
	if (!caixa || !barra) return;
	const rodando = emAndamento(a);
	const { texto, contagem, detalhe } = resumirAndamento(rede, a);
	caixa.classList.remove('is-hidden');
	caixa.dataset.fase = a.fase;
	escrever(`${prefixo}-texto`, texto);
	escrever(`${prefixo}-contagem`, contagem);
	escrever(`${prefixo}-detalhe`, detalhe);

	const pct = a.fase === 'salvando' && a.total > 0 ? Math.min(100, Math.round((a.feitos / a.total) * 100)) : undefined;
	barra.classList.toggle('indeterminado', rodando && pct === undefined);
	barra.style.width = `${pct ?? 0}%`;
	const trilho = barra.parentElement!;
	trilho.hidden = !rodando;
	if (pct === undefined) trilho.removeAttribute('aria-valuenow'); else trilho.setAttribute('aria-valuenow', String(pct));

	document.getElementById(`${prefixo}-cancelar`)?.classList.toggle('is-hidden', !rodando || a.fase === 'conferindo' || !!a.cancelando);
	document.getElementById(`${prefixo}-repetir`)?.classList.toggle('is-hidden', a.fase !== 'erro' && a.fase !== 'parcial');
	const botao = document.getElementById(prefixo);
	botao?.classList.toggle('esta-sincronizando', rodando);
	botao?.setAttribute('aria-disabled', String(rodando));
}

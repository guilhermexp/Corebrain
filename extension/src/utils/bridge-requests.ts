import browser from './browser-polyfill';
import { BridgeProtocolError, BridgeUnverifiedError, testBridgeConnection, type BridgeConnectionResult } from './bridge-settings';
import { BridgeAuthenticationError, BridgeRequestError, clipPelaPonte, jaNaGaleria, type Duplicata } from './x-bookmarks';

/**
 * O popup vive num iframe dentro da pagina que o usuario esta lendo, e o Firefox
 * barra dali qualquer acesso a 127.0.0.1. Quem fala com a ponte e sempre o
 * segundo plano; o popup so pede e recebe o resultado.
 */
type Pedido =
	| { action: 'bridge-status' }
	| { action: 'bridge-has'; url: string }
	| { action: 'bridge-clip'; conteudo: string; nome: string; pasta: string };

export type EstadoDaPonte = 'conectado' | Extract<BridgeConnectionResult, { ok: false }>['error'];
/** `recusado`: o app respondeu que nao da; a mensagem diz por que. */
export type MotivoDaFalha = 'protocolo' | 'pareamento' | 'recusado' | 'sem-confirmacao';
type Resposta<T> = { ok: true; valor: T } | { ok: false; motivo: MotivoDaFalha; mensagem: string };

const TEMPO_LIMITE_MS = 20_000;

export class PonteFalhou extends Error {
	constructor(readonly motivo: MotivoDaFalha, mensagem: string) {
		super(mensagem);
		this.name = 'PonteFalhou';
	}
}

async function responder<T>(operacao: (signal: AbortSignal) => Promise<T>): Promise<Resposta<T>> {
	try {
		return { ok: true, valor: await operacao(AbortSignal.timeout(TEMPO_LIMITE_MS)) };
	} catch (error) {
		const motivo = error instanceof BridgeProtocolError
			? 'protocolo'
			: error instanceof BridgeAuthenticationError || error instanceof BridgeUnverifiedError
				? 'pareamento'
				: error instanceof BridgeRequestError
					? 'recusado'
					: 'sem-confirmacao';
		return { ok: false, motivo, mensagem: error instanceof Error ? error.message : String(error) };
	}
}

/**
 * Atende os pedidos acima no segundo plano. Devolve undefined para outras
 * mensagens e para quem nao e pagina da extensao: um content script roda junto
 * de um site e nao pode gravar com o token do usuario.
 */
export function atenderPedidoDaPonte(
	request: unknown,
	sender: { url?: string },
): Promise<Resposta<unknown>> | undefined {
	if (typeof request !== 'object' || request === null) return undefined;
	if (!sender.url?.startsWith(browser.runtime.getURL(''))) return undefined;
	const pedido = request as Pedido;
	switch (pedido.action) {
		case 'bridge-status':
			return responder(async () => {
				const r = await testBridgeConnection();
				return r.ok ? 'conectado' : r.error;
			});
		case 'bridge-has':
			return responder((signal) => jaNaGaleria(pedido.url, signal));
		case 'bridge-clip':
			return responder((signal) => clipPelaPonte(pedido.conteudo, pedido.nome, pedido.pasta, signal));
		default:
			return undefined;
	}
}

async function pedir<T>(pedido: Pedido): Promise<T> {
	const resposta = await browser.runtime.sendMessage(pedido) as Resposta<T> | undefined;
	if (!resposta) throw new PonteFalhou('sem-confirmacao', 'O segundo plano da extensão não respondeu.');
	if (!resposta.ok) throw new PonteFalhou(resposta.motivo, resposta.mensagem);
	return resposta.valor;
}

/** Se o aplicativo responde e a chave confere; nunca falha. */
export async function conferirPonte(): Promise<EstadoDaPonte> {
	return pedir<EstadoDaPonte>({ action: 'bridge-status' }).catch(() => 'unavailable' as const);
}

export function consultarGaleria(url: string): Promise<Duplicata | null> {
	return pedir({ action: 'bridge-has', url });
}

export function gravarClip(conteudo: string, nome: string, pasta: string): Promise<{ caminho: string; duplicata: boolean }> {
	return pedir({ action: 'bridge-clip', conteudo, nome, pasta });
}

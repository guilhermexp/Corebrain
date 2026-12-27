import { conferirPonte, type EstadoDaPonte } from '../../utils/bridge-requests';

/**
 * O que so o painel do Quiet tem: a pagina como cartao dos Clippings e o estado
 * da conexao com o app.
 */

/** Com o painel aberto e sem conexao, pergunta de novo: quem acabou de ligar no Quiet nao precisa recarregar nada. */
const INTERVALO_MS = 2_000;

const PASSO = 'No Quiet, abra Settings › Clippings e clique no seu navegador.';
const AVISOS: Record<Exclude<EstadoDaPonte, 'conectado'>, { titulo: string; texto: string }> = {
	'missing-token': { titulo: 'Falta conectar ao Quiet', texto: PASSO },
	authentication: { titulo: 'A chave do Quiet mudou', texto: PASSO },
	unverified: { titulo: 'A chave do Quiet não confere', texto: PASSO },
	protocol: { titulo: 'Versões diferentes', texto: 'Atualize o Quiet e a extensão para continuar.' },
	unavailable: { titulo: 'O Quiet não respondeu', texto: 'Abra o app. Se ele já estiver aberto, confira se a conexão está ligada em Settings › Clippings.' },
};

const el = <T extends HTMLElement>(id: string): T | null => document.getElementById(id) as T | null;

let espera: number | undefined;
let conferindo = false;

function mostrarEstado(estado: EstadoDaPonte): void {
	const rotulo = el('q-conexao');
	if (rotulo) {
		rotulo.dataset.estado = estado === 'conectado' ? 'conectado' : 'desconectado';
		rotulo.textContent = estado === 'conectado' ? 'Conectado' : 'Desconectado';
	}
	const aviso = el('q-aviso');
	if (!aviso) return;
	if (estado === 'conectado') {
		// So o erro que a falta de conexao causou: outros continuam a vista.
		if (!aviso.hidden) el('popup-error')?.style.setProperty('display', 'none');
		aviso.hidden = true;
		return;
	}
	const { titulo, texto } = AVISOS[estado];
	// Reescrever o mesmo texto faria o leitor de tela repetir o aviso a cada conferencia.
	const [t, x] = [el('q-aviso-titulo'), el('q-aviso-texto')];
	if (t && t.textContent !== titulo) t.textContent = titulo;
	if (x && x.textContent !== texto) x.textContent = texto;
	aviso.hidden = false;
}

export async function conferirConexao(): Promise<void> {
	if (conferindo) return;
	conferindo = true;
	window.clearTimeout(espera);
	try {
		const estado = await conferirPonte();
		mostrarEstado(estado);
		if (estado !== 'conectado') espera = window.setTimeout(() => { void conferirConexao(); }, INTERVALO_MS);
	} finally {
		conferindo = false;
	}
}

export function initQuietPopup(): void {
	el('q-aviso-tentar')?.addEventListener('click', () => { void conferirConexao(); });
	// Sao links com href="#": sem isto o painel rolaria para o topo.
	for (const id of ['highlighter-mode', 'reader-mode', 'embedded-mode', 'show-variables', 'refresh-pane']) {
		el(id)?.addEventListener('click', (event) => event.preventDefault());
	}
	const imagem = el<HTMLImageElement>('q-imagem');
	imagem?.addEventListener('load', () => { imagem.hidden = false; });
	imagem?.addEventListener('error', () => { imagem.hidden = true; });
	el('note-name-field')?.addEventListener('input', mostrarIniciais);
	// O botao ja abre em foco: o anel so aparece para quem anda pelo painel com Tab.
	document.addEventListener('keydown', (e) => { if (e.key === 'Tab') document.body.classList.add('q-teclado'); }, { capture: true });
	document.addEventListener('pointerdown', () => document.body.classList.remove('q-teclado'), { capture: true });
	window.addEventListener('pagehide', () => window.clearTimeout(espera), { once: true });
	void conferirConexao();
}

/** As iniciais que o Quiet desenha quando a pagina nao tem capa. */
export function iniciais(titulo: string): string {
	return Array.from(titulo).filter((c) => /[\p{L}\p{N}]/u.test(c)).slice(0, 2).join('').toUpperCase();
}

function mostrarIniciais(): void {
	const alvo = el('q-iniciais');
	if (alvo) alvo.textContent = iniciais(el<HTMLTextAreaElement>('note-name-field')?.value ?? '');
}

export function mostrarPagina(url: string, capa: string | undefined): void {
	el('q-cartao')?.classList.remove('is-vazio');
	const site = el('q-site');
	if (site) {
		try { site.textContent = new URL(url).hostname.replace(/^www\./, ''); } catch { site.textContent = ''; }
	}
	mostrarIniciais();
	const imagem = el<HTMLImageElement>('q-imagem');
	if (!imagem) return;
	let endereco = '';
	try {
		const absoluto = capa ? new URL(capa, url) : null;
		if (absoluto && /^https?:$/.test(absoluto.protocol)) endereco = absoluto.href;
	} catch { /* sem capa */ }
	if (!endereco) {
		imagem.hidden = true;
		imagem.removeAttribute('src');
	} else if (imagem.src !== endereco) {
		imagem.hidden = true;
		imagem.src = endereco;
	}
}

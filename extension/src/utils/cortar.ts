/**
 * Texto que vai pela ponte nao pode levar meio emoji: `slice` conta unidades
 * UTF-16 e corta um par ao meio, o app recusa o JSON e perde-se o lote inteiro.
 */
export function semMeioCaractere(texto: string): string {
	return texto.replace(/\p{Cs}/gu, '');
}

/** Ate `limite` unidades, sem deixar meio caractere no fim. */
export function cortar(texto: string, limite: number): string {
	return semMeioCaractere(texto.slice(0, limite));
}

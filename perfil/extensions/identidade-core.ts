// Identidade do Estúdio no terminal: logo, cabeçalho de abertura e indicador de trabalho.
// Funções puras; a pintura (cores) vem de identidade.ts. Referência: docs/IDENTIDADE.md no repositório.

/** Paleta do ícone (src-tauri/icons/source.svg), a mesma do app (Catppuccin Mocha). */
export const PALETA = { malva: "#cba6f7", azul: "#89b4fa" } as const;

export interface Pintura {
	/** O `>` do logo. */
	malva(t: string): string;
	/** O cursor do logo. */
	azul(t: string): string;
	/** O `_` do logo e o nome. */
	texto(t: string): string;
	negrito(t: string): string;
	suave(t: string): string;
	fraco(t: string): string;
	/** Largura visível, sem os códigos de cor. */
	largura(t: string): number;
	/** Quebra um texto colorido em linhas de até `max` colunas. */
	quebrar(t: string, max: number): string[];
}

/** O ícone `>_▌` em meio-blocos: 10 colunas por 3 linhas (6 "pixels" quase quadrados de altura). */
export function logo(p: Pintura): string[] {
	return [
		p.malva("█▄") + "      " + p.azul("██"),
		" " + p.malva("██") + "     " + p.azul("██"),
		p.malva("█▀") + "  " + p.texto("▄▄▄") + " " + p.azul("██"),
	];
}
export const LARGURA_LOGO = 10;
const RECUO = LARGURA_LOGO + 2;

export interface Atalho {
	tecla: string;
	acao: string;
}

export interface Cabecalho {
	versaoPi: string;
	/** Atalhos curtos da linha de abertura. */
	curtos: Atalho[];
	/** Todos os atalhos, mostrados com a tecla de expandir. */
	todos: Atalho[];
	/** Tecla que expande esta ajuda (ctrl+o por padrão). */
	teclaMais: string;
}

export const LEMA = "Do pedido ao teste, conversando em português.";
export const BOAS_VINDAS = "Diga o que quer criar ou mudar. Para saber como o Estúdio funciona, é só perguntar.";

const atalho = (p: Pintura, a: Atalho) => `${p.texto(a.tecla)} ${p.suave(a.acao)}`;

/** Linhas do cabeçalho para a largura dada. Abaixo de 20 colunas, só o nome e a ajuda quebrada. */
export function cabecalho(p: Pintura, c: Cabecalho, largura: number, expandido: boolean): string[] {
	const sep = p.fraco(" · ");
	const nome = p.negrito(p.texto("Estúdio")) + "  " + p.fraco(`motor Pi ${c.versaoPi}`);
	const curtos = c.curtos.map((a) => atalho(p, a)).join(sep);
	const direita = [nome, p.suave(LEMA), curtos];
	const linhas: string[] = [];

	if (largura < RECUO + 20) {
		for (const t of direita) linhas.push(...p.quebrar(t, Math.max(1, largura)));
	} else {
		const marca = logo(p);
		const cabe = (t: string) => p.largura(t) <= largura - RECUO;
		const sobra: string[] = [];
		for (let i = 0; i < marca.length; i++) {
			const t = direita[i];
			if (cabe(t)) linhas.push(`${marca[i]}  ${t}`);
			else {
				linhas.push(marca[i]);
				sobra.push(t);
			}
		}
		for (const t of sobra) linhas.push(...p.quebrar(t, largura));
	}

	linhas.push("");
	if (expandido) {
		linhas.push(...grade(p, c.todos, largura), "");
		linhas.push(...p.quebrar(p.fraco(BOAS_VINDAS), largura));
	} else for (const t of [BOAS_VINDAS, `${c.teclaMais} mostra todos os atalhos.`]) linhas.push(...p.quebrar(p.fraco(t), largura));
	return linhas;
}

/** Atalhos em até duas colunas, conforme a largura. */
function grade(p: Pintura, todos: Atalho[], largura: number): string[] {
	const itens = todos.map((a) => atalho(p, a));
	const col = Math.max(...itens.map((t) => p.largura(t))) + 4;
	if (largura < col * 2) return itens.flatMap((t) => p.quebrar(t, largura));
	const metade = Math.ceil(itens.length / 2);
	const linhas: string[] = [];
	for (let i = 0; i < metade; i++) {
		const esq = itens[i];
		const dir = itens[i + metade];
		linhas.push(dir ? esq + " ".repeat(col - p.largura(esq)) + dir : esq);
	}
	return linhas;
}

/** Quadros do indicador de trabalho: o `>_▌` sendo digitado, sempre com 3 colunas. */
export function quadrosTrabalho(p: Pintura): string[] {
	return [p.malva(">") + "  ", p.malva(">") + p.texto("_") + " ", p.malva(">") + p.texto("_") + p.azul("▌"), p.malva(">") + p.texto("_") + " "];
}

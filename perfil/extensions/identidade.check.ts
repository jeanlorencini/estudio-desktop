// Rode na raiz do clone: node perfil/extensions/identidade.check.ts
import assert from "node:assert/strict";
import { type Cabecalho, cabecalho, LARGURA_LOGO, logo, type Pintura, quadrosTrabalho } from "./identidade-core.ts";

// Pintura sem cor: dá para medir e ler o resultado.
const quebrar = (t: string, max: number) => {
	const linhas: string[] = [];
	let atual = "";
	for (const palavra of t.split(" ")) {
		const prox = atual ? `${atual} ${palavra}` : palavra;
		if (prox.length > max && atual) {
			linhas.push(atual);
			atual = palavra;
		} else atual = prox;
	}
	// Como o wrapTextWithAnsi do Pi, parte palavras maiores que a linha.
	return [...linhas, atual].flatMap((l) => l.match(new RegExp(`.{1,${max}}`, "gu")) ?? [""]);
};
const id = (t: string) => t;
const p: Pintura = { malva: id, azul: id, texto: id, negrito: id, suave: id, fraco: id, largura: (t) => [...t].length, quebrar };

const dados: Cabecalho = {
	versaoPi: "1.8.0",
	curtos: [
		{ tecla: "escape", acao: "interrompe" },
		{ tecla: "ctrl+c/ctrl+d", acao: "limpa/sai" },
		{ tecla: "/", acao: "comandos" },
		{ tecla: "!", acao: "terminal" },
	],
	todos: Array.from({ length: 18 }, (_, i) => ({ tecla: `tecla${i}`, acao: `ação número ${i}` })),
	teclaMais: "ctrl+o",
};

// O logo tem a largura anunciada em todas as linhas.
for (const linha of logo(p)) assert.equal([...linha].length, LARGURA_LOGO);

// Os quadros do indicador têm a mesma largura, para a mensagem não pular.
assert.deepEqual(new Set(quadrosTrabalho(p).map((q) => [...q].length)), new Set([3]));

for (const largura of [12, 30, 60, 80, 100, 160]) {
	for (const expandido of [false, true]) {
		const linhas = cabecalho(p, dados, largura, expandido);
		const texto = linhas.join(" ").replace(/\s+/g, " ");
		for (const l of linhas) assert.ok([...l].length <= largura, `${largura}: "${l}" passa da largura`);
		assert.match(texto, /Estúdio/);
		assert.match(texto, /motor Pi 1\.8\.0/);
		assert.match(texto, /escape interrompe/);
		if (expandido) for (let i = 0; i < 18; i++) assert.match(texto, new RegExp(`tecla${i} ação número ${i}\\b`));
		else assert.match(texto, /ctrl\+o mostra todos os atalhos/);
	}
}

// Com largura sobrando, nome, lema e atalhos ficam ao lado do logo, e a ajuda cabe em duas colunas.
const largo = cabecalho(p, dados, 160, true);
assert.ok(largo[0].startsWith("█▄") && largo[0].includes("Estúdio"));
assert.ok(largo[2].includes("escape interrompe"));
assert.equal(largo.length, 3 + 1 + 9 + 1 + 1);

// Estreito: o logo fica, e os atalhos descem para baixo dele.
const estreito = cabecalho(p, dados, 40, false);
assert.ok(estreito[2].startsWith("█▀") && !estreito[2].includes("escape"));
assert.ok(estreito.slice(3).some((l) => l.includes("escape interrompe")));

// Muito estreito: sem logo.
assert.ok(!cabecalho(p, dados, 25, false).join("").includes("█"));

console.log(cabecalho(p, dados, 100, false).join("\n"));
console.log("identidade: ok");

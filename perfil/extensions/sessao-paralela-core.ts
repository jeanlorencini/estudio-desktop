// Outra sessão do mesmo projeto em andamento: o pi guarda as conversas de uma pasta de projeto em
// agent/sessions/<pasta>/<carimbo>_<id>.jsonl e escreve no arquivo a cada mensagem e ferramenta.
// Um arquivo vizinho escrito há pouco é outra sessão trabalhando nos mesmos arquivos.
import { readdirSync, statSync } from "node:fs";
import { basename, join } from "node:path";

/** Janela em que uma escrita no arquivo conta como sessão ativa. */
export const ACTIVE_MS = 10 * 60_000;
/** Uma sessão aberta há mais tempo que isso (retomada de outro dia) mostra a última escrita, não o início. */
const START_LIMIT_MS = 12 * 60 * 60_000;

export type Session = { name: string; since: number };

/** Início da sessão pelo carimbo UTC do nome (`2026-12-11T14-20-00-000Z_<id>.jsonl`); senão, a última escrita. */
export function sessionStart(name: string, mtimeMs: number, now: number): number {
	const m = /^(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)-(\d{3})Z_/.exec(name);
	const start = m ? Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z`) : NaN;
	return Number.isFinite(start) && now - start <= START_LIMIT_MS ? start : mtimeMs;
}

/** As outras sessões da pasta com escrita nos últimos 10 minutos. */
export function activeOthers(dir: string, ownFile: string | undefined, now: number): Session[] {
	let names: string[];
	try {
		names = readdirSync(dir);
	} catch {
		return [];
	}
	const own = ownFile ? basename(ownFile) : undefined;
	const found: Session[] = [];
	for (const name of names) {
		if (!name.endsWith(".jsonl") || name === own) continue;
		try {
			const { mtimeMs } = statSync(join(dir, name));
			if (now - mtimeMs <= ACTIVE_MS) found.push({ name, since: sessionStart(name, mtimeMs, now) });
		} catch {
			// Removida entre a listagem e o stat.
		}
	}
	return found.sort((a, b) => a.since - b.since);
}

const hhmm = (ms: number) => {
	const d = new Date(ms);
	return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

/** A linha para o modelo quando aparece uma sessão ativa ainda não avisada; marca as avisadas. */
export function parallelNotice(active: Session[], notified: Set<string>): string | null {
	const fresh = active.filter((s) => !notified.has(s.name));
	if (fresh.length === 0) return null;
	for (const s of fresh) notified.add(s.name);
	return `Outra sessão está ativa neste projeto desde ${hhmm(fresh[0].since)}. Antes de sobrescrever um arquivo, confira se ele mudou desde que você o leu.`;
}

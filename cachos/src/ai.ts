// IA de los bots. Nada de este archivo usa el DOM ni el estado global.

import { ownCount, totalDice, MAX_DICE, minQty } from "./rules.js";
import type { GameState } from "./types.js";
import { rand } from "./utils.js";

// Forma que debe tener la configuración de cada dificultad
interface DifficultyConfig {
	noise: number; // ruido aleatorio en sus estimaciones
	bluff: number; // probabilidad de blufear
	dudoAt: number; // duda si la apuesta tiene menos probabilidad que esto
	calzoAt: number; // calza si la probabilidad de exacto supera esto
	target: [number, number]; // rango de probabilidad buscado al abrir
	readBids: boolean; // si supone que quien apuesta tiene esa pinta
}

// Tipo de acción que puede tomar un bot
export type BotAction = { type: "bid"; q: number; f: number } | { type: "dudo" } | { type: "calzo" };

// Parámetros de la IA por dificultad.
// `satisfies` comprueba que cada entrada cumpla DifficultyConfig,
// pero conserva las claves exactas ("easy" | "normal" | "hard").
export const DIFFICULTY = {
	easy: { noise: 0.2, bluff: 0.25, dudoAt: 0.42, calzoAt: 0.3, target: [0.4, 0.75], readBids: false },
	normal: { noise: 0.08, bluff: 0.15, dudoAt: 0.33, calzoAt: 0.38, target: [0.5, 0.7], readBids: false },
	hard: { noise: 0.03, bluff: 0.1, dudoAt: 0.3, calzoAt: 0.4, target: [0.55, 0.7], readBids: true },
} satisfies Record<string, DifficultyConfig>;

// "easy" | "normal" | "hard", sacado automáticamente de DIFFICULTY
export type Difficulty = keyof typeof DIFFICULTY;

// Comprueba si un texto cualquiera es una dificultad válida
export function isDifficulty(s: string): s is Difficulty {
	return Object.hasOwn(DIFFICULTY, s);
}

/* ---------------- Probabilidades ---------------- */

// Combinaciones: de cuántas formas se eligen k elementos entre n
function choose(n: number, k: number) {
	let r = 1;
	for (let j = 1; j <= k; j++) r = (r * (n - k + j)) / j;
	return r;
}

// Probabilidad de que, entre n dados, exactamente k cumplan algo que tiene probabilidad p
const binomEQ = (n: number, k: number, p: number) => (k < 0 || k > n ? 0 : choose(n, k) * p ** k * (1 - p) ** (n - k));

// Probabilidad de que, entre n dados, al menos k cumplan algo que tiene probabilidad p
function binomGE(n: number, k: number, p: number) {
	if (k <= 0) return 1;
	let s = 0;
	for (let j = k; j <= n; j++) s += binomEQ(n, j, p);
	return s;
}

/* ---------------- Razonamiento del bot ---------------- */
// Igual que en rules.ts: reciben la partida (g) como parámetro.

// En difícil, la IA supone que quien apostó a una pinta probablemente tiene algunos dados de ella.
// Devuelve cuántos dados "extra" asume (0 en fácil y normal, hasta 1.5 en difícil).
function bidHint(g: GameState, i: number, f: number) {
	if (!DIFFICULTY[g.diff].readBids) return 0;
	const others = new Set(g.history.filter((b) => b.by !== i && b.f === f).map((b) => b.by));
	return Math.min(1.5, others.size * 0.5);
}

// Probabilidad de que en TODA la mesa haya al menos q dados de la pinta f, según lo que ve el jugador i
export function probAtLeast(g: GameState, i: number, q: number, f: number) {
	const unknown = totalDice(g) - g.players[i].count;
	const need = Math.ceil(q - ownCount(g, i, f) - bidHint(g, i, f));
	return binomGE(unknown, need, f === 1 ? 1 / 6 : 1 / 3);
}

// Probabilidad de que la mesa tenga exactamente q dados de la pinta f segun lo que ve el jugador i
export function probExact(g: GameState, i: number, q: number, f: number) {
	const unknown = totalDice(g) - g.players[i].count;
	return binomEQ(unknown, q - ownCount(g, i, f), f === 1 ? 1 / 6 : 1 / 3);
}

// Decide qué acción tomaría un bot en la situación actual de la partida.
export function botDecide(g: GameState, i: number): BotAction {
	const cfg = DIFFICULTY[g.diff];
	const me = g.players[i];
	const total = totalDice(g);
	const bid = g.bid;
	const jitter = () => rand(-cfg.noise, cfg.noise); // ruido aleatorio

	if (!bid) {
		// Apertura: la pinta que más tengo, con la cantidad más alta que sigue siendo probable
		const target = rand(...cfg.target);
		let best: { q: number; f: number; s: number } = { q: 1, f: 2, s: -Infinity };
		for (let f = 2; f <= 6; f++) {
			let q = 1;
			while (q < total && probAtLeast(g, i, q + 1, f) >= target) q++;
			const s = q + ownCount(g, i, f) * 0.3 + Math.random() * 0.5;
			if (s > best.s) best = { q, f, s };
		}
		if (Math.random() < cfg.bluff) {
			best.f = 2 + Math.floor(Math.random() * 5);
			best.q = Math.max(1, best.q - 1);
		}
		return { type: "bid", q: best.q, f: best.f };
	}

	const pTrue = probAtLeast(g, i, bid.q, bid.f) + jitter();
	if (pTrue < cfg.dudoAt) return { type: "dudo" };
	if (me.count < MAX_DICE && probExact(g, i, bid.q, bid.f) > cfg.calzoAt && Math.random() < 0.5) {
		return { type: "calzo" };
	}

	// Posibles subidas: la mínima de cada pinta y una más
	const cands = [];
	for (let f = 1; f <= 6; f++) {
		const m = minQty(bid, f);
		for (let q = m; q <= Math.min(total, m + 1); q++) {
			cands.push({ q, f, score: probAtLeast(g, i, q, f) + jitter() - (q - m) * 0.05 });
		}
	}
	if (!cands.length) return { type: "dudo" };
	cands.sort((a, b) => b.score - a.score);

	let pick = cands[0];
	if (Math.random() < cfg.bluff) {
		const ok = cands.filter((c) => c.score > 0.3);
		if (ok.length) pick = ok[Math.floor(Math.random() * ok.length)];
	}
	if (pick.score < 0.35 && pTrue < 0.55) return { type: "dudo" };
	return { type: "bid", q: pick.q, f: pick.f };
}

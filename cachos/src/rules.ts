// Reglas del Dudo.

import type { ActionResult, Bid, GameState, Player, RoundEnd } from "./types.js";
import type { Difficulty } from "./ai.js"; // solo el tipo: `import type` se borra al compilar, así que rules no depende de ai en ejecución

// Una apuesta sin importar quién la hizo: solo cantidad y pinta
type BidValue = Pick<Bid, "q" | "f">;

export const MAX_DICE = 5;

// Nombre de cada pinta: [singular, plural]
export const FACE_NAMES: Record<number, [string, string]> = {
	1: ["as", "ases"],
	2: ["tonto", "tontos"],
	3: ["tren", "trenes"],
	4: ["cuadra", "cuadras"],
	5: ["quina", "quinas"],
	6: ["sexto", "sextos"],
};

// Dado aleatorio 1..6
const rollDie = () => 1 + Math.floor(Math.random() * 6);

// ¿El dado d cuenta para la pinta f? Los ases son comodines (salvo cuando se apuesta a ases)
export const matches = (d: number, f: number) => d === f || (f !== 1 && d === 1);

// Nombre de la pinta en singular o plural según la cantidad
export const faceName = (f: number, q: number) => FACE_NAMES[f][q === 1 ? 0 : 1];

// Texto de una apuesta, por ejemplo "3 quinas"
export const bidText = (b: BidValue) => `${b.q} ${faceName(b.f, b.q)}`;

// Cantidad mínima válida para apostar a la pinta f, dada la apuesta anterior
export function minQty(prev: BidValue | null, f: number) {
	if (!prev) return f === 1 ? Infinity : 1; // no se abre con ases
	if (prev.f !== 1 && f !== 1) return f > prev.f ? prev.q : prev.q + 1;
	if (prev.f !== 1 && f === 1) return Math.ceil(prev.q / 2);
	if (prev.f === 1 && f === 1) return prev.q + 1;
	return prev.q * 2 + 1; // de ases a otra pinta
}

/* ---------------- Consultas sobre el estado ---------------- */
// Reciben el estado como parámetro (g) en lugar de leer una variable global.
// Así funcionan con cualquier partida: la del navegador, las de un servidor o las de un test.

// Total de dados en juego
export const totalDice = (g: GameState) => g.players.reduce((s, p) => s + p.count, 0);

// Cantidad de jugadores vivos
export const alivePlayers = (g: GameState) => g.players.filter((p) => p.count > 0);

// dados de toda la mesa que cuentan para la pinta f
const countAll = (g: GameState, f: number) => g.players.reduce((s, p) => s + p.dice.filter((d) => matches(d, f)).length, 0);

// dados del jugador i que cuentan para la pinta f
export const ownCount = (g: GameState, i: number, f: number) => g.players[i].dice.filter((d) => matches(d, f)).length;

// Devuelve el índice del siguiente jugador con dados, empezando desde i+1
function nextAlive(g: GameState, i: number) {
	const n = g.players.length;
	for (let j = 1; j < n; j++) {
		const next = (i + j) % n;
		if (g.players[next].count > 0) return next;
	}
	return i;
}

// ¿La apuesta (q, f) es válida ahora, después de la apuesta actual de la partida?
export const isValidBid = (g: GameState, q: number, f: number) => Number.isInteger(q) && q >= minQty(g.bid, f) && q <= totalDice(g);

/* ---------------- Crear una partida ---------------- */

// Quién se sienta en la mesa: nombre y si es humano. El resto de Player lo completan las reglas.
export type Seat = Pick<Player, "name" | "human">;

// Devuelve una partida nueva, sin rondas jugadas: todos con MAX_DICE dados.
// Después hay que llamar a startRound para lanzar los dados.
export function createGame(seats: Seat[], diff: Difficulty): GameState {
	return {
		players: seats.map((s) => ({ name: s.name, human: s.human, count: MAX_DICE, dice: [], last: null })),
		diff,
		round: 0,
		bid: null,
		history: [],
		current: 0,
		phase: "bidding",
		reveal: null,
		nextStarter: 0,
		winner: null,
	};
}

/* ---------------- Acciones ---------------- */
// Cambian el estado de la partida y devuelven un ActionResult.
// No muestran nada: eso lo decide quien las llama (la pantalla, o en el futuro el servidor).

// El jugador i apuesta q dados de la pinta f
export function placeBid(g: GameState, i: number, q: number, f: number): ActionResult {
	if (g.phase !== "bidding") return { ok: false, error: "wrong-phase" };
	if (i !== g.current) return { ok: false, error: "not-your-turn" };
	if (!isValidBid(g, q, f)) return { ok: false, error: "invalid-bid" };

	g.bid = { q, f, by: i };
	g.history.push({ ...g.bid });
	g.players[i].last = { type: "bid", q, f };
	g.current = nextAlive(g, i);
	return { ok: true };
}

// Empieza una ronda nueva: todos lanzan sus dados y juega primero starter (o el siguiente vivo)
export function startRound(g: GameState, starter: number) {
	g.round++;
	g.bid = null;
	g.history = [];
	g.phase = "bidding";
	g.reveal = null;
	for (const p of g.players) {
		p.dice = Array.from({ length: p.count }, rollDie).sort((a, b) => a - b);
		p.last = null;
	}
	g.current = g.players[starter].count > 0 ? starter : nextAlive(g, starter);
}

// El jugador i duda de la apuesta actual.
// Si la apuesta era cierta (había al menos esa cantidad), pierde un dado quien dudó; si no, quien apostó.
export function callDudo(g: GameState, i: number): ActionResult<{ reveal: RoundEnd }> {
	if (g.phase !== "bidding") return { ok: false, error: "wrong-phase" };
	if (i !== g.current) return { ok: false, error: "not-your-turn" };
	if (!g.bid) return { ok: false, error: "no-bid" };

	const bid = g.bid;
	const actual = countAll(g, bid.f);
	const loser = actual >= bid.q ? i : bid.by;
	g.players[i].last = { type: "dudo" };
	changeDice(g, loser, -1);

	const reveal: RoundEnd = { kind: "dudo", caller: i, bid, actual, loser, gainer: null };
	endRound(g, reveal, loser); // quien pierde un dado abre la próxima ronda
	return { ok: true, reveal };
}

// El jugador i calza: apuesta a que la cantidad es exacta.
// Si acierta, recupera un dado (máximo MAX_DICE); si falla, pierde uno.
export function callCalzo(g: GameState, i: number): ActionResult<{ reveal: RoundEnd }> {
	if (g.phase !== "bidding") return { ok: false, error: "wrong-phase" };
	if (i !== g.current) return { ok: false, error: "not-your-turn" };
	if (!g.bid) return { ok: false, error: "no-bid" };

	const bid = g.bid;
	const actual = countAll(g, bid.f);
	g.players[i].last = { type: "calzo" };

	let reveal: RoundEnd;
	if (actual === bid.q) {
		const gained = g.players[i].count < MAX_DICE;
		if (gained) changeDice(g, i, +1);
		reveal = { kind: "calzo", caller: i, bid, actual, loser: null, gainer: gained ? i : null };
	} else {
		changeDice(g, i, -1);
		reveal = { kind: "calzo", caller: i, bid, actual, loser: i, gainer: null };
	}
	endRound(g, reveal, i); // quien calzó abre la próxima ronda
	return { ok: true, reveal };
}

/* ---------------- Funciones internas (sin export: solo las usan las acciones de arriba) ---------------- */

// Suma o resta dados al jugador i, sin salir del rango 0..MAX_DICE
function changeDice(g: GameState, i: number, delta: number) {
	const p = g.players[i];
	p.count = Math.max(0, Math.min(MAX_DICE, p.count + delta));
}

// Cierra la ronda: guarda cómo terminó, quién abre la próxima y si alguien ganó la partida
function endRound(g: GameState, reveal: RoundEnd, nextStarter: number) {
	g.phase = "reveal";
	g.reveal = reveal;
	g.nextStarter = nextStarter;
	const alive = alivePlayers(g);
	g.winner = alive.length === 1 ? g.players.indexOf(alive[0]) : null;
}

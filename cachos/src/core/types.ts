// Tipos de datos para el juego

import type { Difficulty } from "./ai.js";

// Una jugada: apostar, dudar o calzar.
// La usan tanto los bots (lo que decide botDecide) como Player.last (la última jugada de cada uno).
export type Action = { type: "bid"; q: number; f: number } | { type: "dudo" } | { type: "calzo" };

export interface Player {
	name: string;
	human: boolean;
	count: number;
	dice: number[];
	last: Action | null; // última jugada en esta ronda (null si todavía no juega). La pantalla decide cómo mostrarla.
}

export interface Bid {
	q: number;
	f: number;
	by: number;
}

export interface GameState {
	players: Player[];
	diff: Difficulty;
	round: number;
	bid: Bid | null;
	history: Bid[];
	current: number;
	phase: "bidding" | "reveal";
	reveal: RoundEnd | null; // cómo terminó la ronda (solo en la fase "reveal")
	nextStarter: number; // quién abre la próxima ronda
	winner: number | null; // índice del ganador de la partida, cuando queda un solo jugador con dados
}

// Cómo terminó una ronda. Solo datos: la pantalla arma los textos ("Rosa dudó de 3 quinas...").
export interface RoundEnd {
	kind: "dudo" | "calzo";
	caller: number; // quién dudó o calzó
	bid: Bid; // la apuesta que se dudó o calzó (bid.by es quien la hizo)
	actual: number; // cuántos dados de esa pinta había realmente en la mesa
	loser: number | null; // quién perdió un dado (null si alguien calzó exacto)
	gainer: number | null; // quién recuperó un dado al calzar exacto (null si no, o si ya tenía 5)
}

/* ---------------- Resultado de una acción (decisión E) ---------------- */

// Por qué puede ser rechazada una acción. Son códigos, no frases: la pantalla decide qué texto mostrar.
export type ActionError =
	| "wrong-phase" // la ronda ya terminó
	| "not-your-turn"
	| "no-bid" // dudar o calzar cuando todavía nadie apostó
	| "invalid-bid"; // la apuesta no supera a la anterior o hay más dados de los que existen

// Lo que devuelve cada acción: o salió bien (con datos extra opcionales, T), o falló con un código.
// `ok` es el discriminante, igual que `type` en Action.
export type ActionResult<T extends object = {}> = ({ ok: true } & T) | { ok: false; error: ActionError };

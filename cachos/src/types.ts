// Tipos de datos para el juego

import type { Difficulty } from "./ai.js";

export interface Player {
	name: string;
	human: boolean;
	count: number;
	dice: number[];
	last: string;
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
	result: string | null;
	reveal: { face: number; loser: number | null; winner: number | null } | null;
	nextStarter: number;
	over: "win" | "lose" | null;
}

// Reglas del Dudo.

import type { Bid, GameState } from "./types.js";

// Una apuesta sin importar quién la hizo: solo cantidad y pinta
export type BidValue = Pick<Bid, "q" | "f">;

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
export const rollDie = () => 1 + Math.floor(Math.random() * 6);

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

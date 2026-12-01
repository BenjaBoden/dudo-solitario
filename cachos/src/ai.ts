// IA de los bots

// Forma que debe tener la configuración de cada dificultad
interface DifficultyConfig {
	noise: number; // ruido aleatorio en sus estimaciones
	bluff: number; // probabilidad de blufear
	dudoAt: number; // duda si la apuesta tiene menos probabilidad que esto
	calzoAt: number; // calza si la probabilidad de exacto supera esto
	target: [number, number]; // rango de probabilidad buscado al abrir
	readBids: boolean; // si supone que quien apuesta tiene esa pinta
}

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
export const binomEQ = (n: number, k: number, p: number) => (k < 0 || k > n ? 0 : choose(n, k) * p ** k * (1 - p) ** (n - k));

// Probabilidad de que, entre n dados, al menos k cumplan algo que tiene probabilidad p
export function binomGE(n: number, k: number, p: number) {
	if (k <= 0) return 1;
	let s = 0;
	for (let j = k; j <= n; j++) s += binomEQ(n, j, p);
	return s;
}

// Utilidades genéricas, sin relación con el juego

// Número aleatorio en [a, b)
export const rand = (a: number, b: number) => a + Math.random() * (b - a);

// Mezcla un arreglo en el lugar (Fisher-Yates) y lo devuelve
export function shuffle<T>(a: T[]): T[] {
	for (let i = a.length - 1; i > 0; i--) {
		const j = Math.floor(Math.random() * (i + 1));
		[a[i], a[j]] = [a[j], a[i]];
	}
	return a;
}

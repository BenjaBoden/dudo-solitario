// Tests de las reglas. Se corren con `npm test`.
// Como las reglas reciben el estado como parámetro, podemos armar partidas con dados FIJOS y saber el resultado exacto.

import { describe, it, expect } from "vitest";
import type { GameState } from "./types.js";
import { minQty, matches, isValidBid, createGame, startRound, placeBid, callDudo, callCalzo, MAX_DICE } from "./rules.js";

// Arma una partida con los dados que queramos. dice[i] son los dados del jugador i ([] = eliminado).
// Juega primero el jugador 0 y, si se pasa bid, esa es la apuesta actual.
function table(dice: number[][], bid: GameState["bid"] = null): GameState {
	const g = createGame(
		dice.map((_, i) => ({ name: `J${i}`, human: i === 0 })),
		"normal",
	);
	g.players.forEach((p, i) => {
		p.dice = dice[i];
		p.count = dice[i].length;
	});
	g.round = 1;
	g.bid = bid;
	return g;
}

describe("minQty", () => {
	it("al abrir: 1 de cualquier pinta, pero no se puede abrir con ases", () => {
		expect(minQty(null, 5)).toBe(1);
		expect(minQty(null, 1)).toBe(Infinity);
	});

	it("sin ases: pinta mayor con la misma cantidad, o igual/menor con una más", () => {
		const prev = { q: 3, f: 4 }; // 3 cuadras
		expect(minQty(prev, 5)).toBe(3); // 3 quinas
		expect(minQty(prev, 4)).toBe(4); // 4 cuadras
		expect(minQty(prev, 2)).toBe(4); // 4 tontos
	});

	it("pasar a ases: la mitad redondeada hacia arriba", () => {
		expect(minQty({ q: 3, f: 5 }, 1)).toBe(2); // 3 quinas → 2 ases
		expect(minQty({ q: 4, f: 5 }, 1)).toBe(2); // 4 quinas → 2 ases
		expect(minQty({ q: 5, f: 5 }, 1)).toBe(3); // 5 quinas → 3 ases
	});

	it("entre ases: uno más", () => {
		expect(minQty({ q: 2, f: 1 }, 1)).toBe(3);
	});

	it("salir de ases: el doble más uno", () => {
		expect(minQty({ q: 2, f: 1 }, 6)).toBe(5); // 2 ases → 5 sextos
		expect(minQty({ q: 3, f: 1 }, 2)).toBe(7);
	});
});

describe("matches", () => {
	it("los ases son comodines para las demás pintas", () => {
		expect(matches(1, 5)).toBe(true);
		expect(matches(5, 5)).toBe(true);
		expect(matches(4, 5)).toBe(false);
	});

	it("cuando se apuesta a ases, solo cuentan los ases", () => {
		expect(matches(1, 1)).toBe(true);
		expect(matches(5, 1)).toBe(false);
	});
});

describe("isValidBid", () => {
	it("no permite pedir más dados de los que hay en la mesa", () => {
		const g = table([[2, 3], [4, 5]]); // 4 dados en total
		expect(isValidBid(g, 4, 5)).toBe(true);
		expect(isValidBid(g, 5, 5)).toBe(false);
	});

	it("rechaza cantidades no enteras", () => {
		const g = table([[2, 3], [4, 5]]);
		expect(isValidBid(g, 1.5, 5)).toBe(false);
	});
});

describe("startRound", () => {
	it("lanza tantos dados como tiene cada jugador, ordenados", () => {
		const g = createGame([{ name: "A", human: true }, { name: "B", human: false }], "normal");
		g.players[1].count = 2;
		startRound(g, 0);
		expect(g.players[0].dice).toHaveLength(MAX_DICE);
		expect(g.players[1].dice).toHaveLength(2);
		expect(g.players[0].dice).toEqual([...g.players[0].dice].sort((a, b) => a - b));
	});

	it("si quien debía empezar está eliminado, empieza el siguiente vivo", () => {
		const g = createGame([{ name: "A", human: true }, { name: "B", human: false }, { name: "C", human: false }], "normal");
		g.players[1].count = 0;
		startRound(g, 1);
		expect(g.current).toBe(2);
	});
});

describe("placeBid", () => {
	it("rechaza jugar fuera de turno", () => {
		const g = table([[2], [3]]);
		expect(placeBid(g, 1, 1, 2)).toEqual({ ok: false, error: "not-your-turn" });
	});

	it("rechaza una apuesta que no supera a la anterior", () => {
		const g = table([[2], [3]], { q: 2, f: 5, by: 1 });
		expect(placeBid(g, 0, 2, 4)).toEqual({ ok: false, error: "invalid-bid" });
	});

	it("guarda la apuesta y pasa el turno saltando a los eliminados", () => {
		const g = table([[2], [], [3]]);
		expect(placeBid(g, 0, 1, 2).ok).toBe(true);
		expect(g.bid).toEqual({ q: 1, f: 2, by: 0 });
		expect(g.history).toHaveLength(1);
		expect(g.current).toBe(2);
	});
});

describe("callDudo", () => {
	it("no se puede dudar si nadie apostó", () => {
		const g = table([[2], [3]]);
		expect(callDudo(g, 0)).toEqual({ ok: false, error: "no-bid" });
	});

	it("si la apuesta era cierta, pierde quien dudó (y los ases cuentan como comodín)", () => {
		// 3 quinas: hay un 5, un 5 y un as → 3
		const g = table([[5, 2], [5, 1]], { q: 3, f: 5, by: 1 });
		const res = callDudo(g, 0);
		expect(res.ok && res.reveal).toMatchObject({ kind: "dudo", actual: 3, loser: 0 });
		expect(g.players[0].count).toBe(1);
		expect(g.players[1].count).toBe(2);
		expect(g.phase).toBe("reveal");
		expect(g.nextStarter).toBe(0); // quien pierde abre la próxima
	});

	it("si la apuesta era falsa, pierde quien apostó", () => {
		const g = table([[5, 2], [3, 4]], { q: 3, f: 5, by: 1 }); // solo hay 1 quina
		const res = callDudo(g, 0);
		expect(res.ok && res.reveal.loser).toBe(1);
		expect(g.players[1].count).toBe(1);
	});

	it("marca al ganador cuando queda un solo jugador con dados", () => {
		const g = table([[5, 5], [3]], { q: 2, f: 4, by: 1 }); // no hay cuadras
		callDudo(g, 0);
		expect(g.players[1].count).toBe(0);
		expect(g.winner).toBe(0);
	});

	it("después de terminar la ronda ya no se puede actuar", () => {
		const g = table([[5], [5]], { q: 1, f: 5, by: 1 });
		callDudo(g, 0);
		expect(callCalzo(g, 0)).toEqual({ ok: false, error: "wrong-phase" });
	});
});

describe("callCalzo", () => {
	it("calzo exacto: recupera un dado", () => {
		const g = table([[5, 2], [5, 1]], { q: 3, f: 5, by: 1 });
		const res = callCalzo(g, 0);
		expect(res.ok && res.reveal).toMatchObject({ kind: "calzo", loser: null, gainer: 0 });
		expect(g.players[0].count).toBe(3);
	});

	it("calzo exacto con 5 dados: no pasa de MAX_DICE y gainer queda en null", () => {
		const g = table([[5, 5, 2, 3, 4], [6]], { q: 2, f: 5, by: 1 });
		const res = callCalzo(g, 0);
		expect(res.ok && res.reveal).toMatchObject({ loser: null, gainer: null });
		expect(g.players[0].count).toBe(MAX_DICE);
	});

	it("calzo fallido: pierde un dado quien calzó", () => {
		const g = table([[5, 2], [5, 1]], { q: 2, f: 5, by: 1 }); // hay 3, no 2
		const res = callCalzo(g, 0);
		expect(res.ok && res.reveal.loser).toBe(0);
		expect(g.players[0].count).toBe(1);
		expect(g.nextStarter).toBe(0); // quien calzó abre la próxima
	});
});

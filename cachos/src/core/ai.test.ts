// Tests de la IA. Como botDecide usa azar, no podemos saber QUÉ va a jugar,
// pero sí comprobar que SIEMPRE juega algo permitido por las reglas.

import { describe, it, expect } from "vitest";
import { botDecide, probAtLeast, probExact } from "./ai.js";
import { createGame, startRound, placeBid, callDudo, callCalzo } from "./rules.js";

describe("probabilidades", () => {
	it("si ya tengo los dados que pide la apuesta, la probabilidad es 1", () => {
		const g = createGame([{ name: "A", human: true }, { name: "B", human: false }], "normal");
		startRound(g, 0);
		g.players[0].dice = [5, 5, 2, 3, 4];
		expect(probAtLeast(g, 0, 2, 5)).toBe(1);
	});

	it("la probabilidad de exacto está entre 0 y 1", () => {
		const g = createGame([{ name: "A", human: true }, { name: "B", human: false }], "normal");
		startRound(g, 0);
		const p = probExact(g, 0, 3, 4);
		expect(p).toBeGreaterThanOrEqual(0);
		expect(p).toBeLessThanOrEqual(1);
	});
});

describe("botDecide", () => {
	it("en 200 partidas completas entre bots, las reglas nunca rechazan una jugada", () => {
		for (const diff of ["easy", "normal", "hard"] as const) {
			for (let n = 0; n < 200; n++) {
				const g = createGame(
					Array.from({ length: 4 }, (_, i) => ({ name: `B${i}`, human: false })),
					diff,
				);
				startRound(g, 0);
				while (g.winner === null) {
					const i = g.current;
					const d = botDecide(g, i);
					const res = d.type === "bid" ? placeBid(g, i, d.q, d.f) : d.type === "dudo" ? callDudo(g, i) : callCalzo(g, i);
					expect(res).toMatchObject({ ok: true });
					if (g.phase === "reveal" && g.winner === null) startRound(g, g.nextStarter);
				}
			}
		}
	});
});

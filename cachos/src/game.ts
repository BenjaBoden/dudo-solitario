/* =========================================================
   Dudo Solitario — Dudo / Cacho / Liar's Dice contra bots
   Este archivo: estado de la partida, pantalla y eventos.
   ========================================================= */

import type { GameState, Player } from "./types.js";
import type { BidValue } from "./rules.js";
import { MAX_DICE, FACE_NAMES, rollDie, matches, faceName, bidText, minQty } from "./rules.js";
import { DIFFICULTY, isDifficulty, binomEQ, binomGE } from "./ai.js";
import { rand, shuffle } from "./utils.js";

const BOT_DELAY = 1100;
const BOT_NAMES = ["Pancho", "Rosa", "Toño", "Maite", "Lucho", "Carmen", "Nacho", "Vale"];
// Posiciones de los puntos en una grilla 3x3 (0..8)
const PIPS: Record<number, number[]> = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };

const $ = <T extends HTMLElement>(s: string): T => {
	const element = document.querySelector<T>(s);
	if (!element) throw new Error(`No se encontró el elemento: ${s}`);
	return element;
};

let G: GameState | null = null; // estado de la partida (null si no hay partida)
const ui = { q: 1, f: 2 }; // apuesta seleccionada por el humano
let botTimer: number | undefined = undefined;

// Devuelve la partida actual. Si no hay, es un bug: falla con un mensaje claro
function game(): GameState {
	if (!G) throw new Error("No hay ninguna partida en curso");
	return G;
}

/* ---------------- Utilidades ---------------- */

// Escapa HTML para insertar texto de forma segura (los nombres los escribe el usuario)
const esc = (s: string) => s.replace(/[&<>"']/g, (c: string) => (({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }) as Record<string, string>)[c]);

// Pendiente para el paso 2.3: estas funciones usan game(), por eso siguen aquí
const totalDice = () => game().players.reduce((s, p) => s + p.count, 0); // total de dados en juego
const alivePlayers = () => game().players.filter((p) => p.count > 0); // jugadores con dados
const countAll = (f: number) => game().players.reduce((s, p) => s + p.dice.filter((d) => matches(d, f)).length, 0); // dados de toda la mesa que cuentan para la pinta f
const ownCount = (i: number, f: number) => game().players[i].dice.filter((d) => matches(d, f)).length; // dados del jugador i que cuentan para la pinta f

// Devuelve el índice del siguiente jugador con dados, empezando desde i+1
function nextAlive(i: number) {
	const g = game();
	const n = g.players.length;
	for (let k = 1; k <= n; k++) {
		const j = (i + k) % n;
		if (g.players[j].count > 0) return j;
	}
	return i;
}

// ¿La apuesta (q, f) es válida después de la apuesta anterior prev?
// Pendiente para el paso 2.3: usa totalDice(), que depende de game()
const isValidBid = (prev: BidValue | null, q: number, f: number) => Number.isInteger(q) && q >= minQty(prev, f) && q <= totalDice();

/* ---------------- IA (pendiente para el paso 2.3: usa game()) ---------------- */

// En difícil, la IA supone que quien apostó a una pinta probablemente la tiene
function bidHint(i: number, f: number) {
	const g = game();
	if (!DIFFICULTY[g.diff].readBids) return 0;
	const others = new Set(g.history.filter((b: { by: number; f: number }) => b.by !== i && b.f === f).map((b: { by: number }) => b.by));
	return Math.min(1.5, others.size * 0.5);
}

// Probabilidad de que en TODA la mesa haya al menos q dados de la pinta f, según lo que ve el jugador i
function probAtLeast(i: number, q: number, f: number) {
	const g = game();
	const unknown = totalDice() - g.players[i].count;
	const need = Math.ceil(q - ownCount(i, f) - bidHint(i, f));
	return binomGE(unknown, need, f === 1 ? 1 / 6 : 1 / 3);
}

// Probabilidad de que el jugador i tenga exactamente q dados de la pinta f
function probExact(i: number, q: number, f: number) {
	const g = game();
	const unknown = totalDice() - g.players[i].count;
	return binomEQ(unknown, q - ownCount(i, f), f === 1 ? 1 / 6 : 1 / 3);
}

// ---------------- IA del bot ----------------

function botDecide(i: number) {
	const g = game();
	const cfg = DIFFICULTY[g.diff];
	const me = g.players[i];
	const total = totalDice();
	const bid = g.bid;
	const jitter = () => rand(-cfg.noise, cfg.noise); // ruido aleatorio

	if (!bid) {
		// Apertura: la pinta que más tengo, con la cantidad más alta que sigue siendo probable
		const target = rand(...cfg.target);
		let best: { q: number; f: number; s: number } = { q: 1, f: 2, s: -Infinity };
		for (let f = 2; f <= 6; f++) {
			let q = 1;
			while (q < total && probAtLeast(i, q + 1, f) >= target) q++;
			const s = q + ownCount(i, f) * 0.3 + Math.random() * 0.5;
			if (s > best.s) best = { q, f, s };
		}
		if (Math.random() < cfg.bluff) {
			best.f = 2 + Math.floor(Math.random() * 5);
			best.q = Math.max(1, best.q - 1);
		}
		return { type: "bid", q: best.q, f: best.f };
	}

	const pTrue = probAtLeast(i, bid.q, bid.f) + jitter();
	if (pTrue < cfg.dudoAt) return { type: "dudo" };
	if (me.count < MAX_DICE && probExact(i, bid.q, bid.f) > cfg.calzoAt && Math.random() < 0.5) {
		return { type: "calzo" };
	}

	// Posibles subidas: la mínima de cada pinta y una más
	const cands = [];
	for (let f = 1; f <= 6; f++) {
		const m = minQty(bid, f);
		for (let q = m; q <= Math.min(total, m + 1); q++) {
			cands.push({ q, f, score: probAtLeast(i, q, f) + jitter() - (q - m) * 0.05 });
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

/* ---------------- Flujo del juego ---------------- */

// Inicia una nueva partida
function newGame() {
	clearTimeout(botTimer);
	const name = $<HTMLInputElement>("#in-name").value.trim() || "Tú";
	const nBots = Number($<HTMLSelectElement>("#in-bots").value);
	const bots = shuffle(BOT_NAMES.slice()).slice(0, nBots);
	const mk = (n: string, human: boolean): Player => ({ name: n, human, count: MAX_DICE, dice: [], last: "" });
	const diffValue = $<HTMLSelectElement>("#in-diff").value;

	G = {
		players: [mk(name, true), ...bots.map((n) => mk(n, false))],
		diff: isDifficulty(diffValue) ? diffValue : "normal", // si el valor no es válido, usa "normal"
		round: 0,
		bid: null,
		history: [],
		current: 0,
		phase: "bidding",
		result: null,
		reveal: null,
		nextStarter: 0,
		over: null,
	};
	$("#log").innerHTML = "";
	$("#setup").classList.add("hidden");
	$("#game").classList.remove("hidden");
	startRound(Math.floor(Math.random() * G.players.length));
}

// Inicia una nueva ronda, con el jugador starter como primer turno
function startRound(starter: number) {
	const g = game();

	// Juego
	g.round++;
	g.bid = null;
	g.history = [];
	g.phase = "bidding";
	g.result = null;
	g.reveal = null;
	for (const p of g.players) {
		p.dice = Array.from({ length: p.count }, rollDie).sort((a, b) => a - b);
		p.last = "";
	}
	g.current = g.players[starter].count > 0 ? starter : nextAlive(starter);

	// Pantalla
	log(`Ronda ${g.round} · ${totalDice()} dados en juego · empieza ${esc(g.players[g.current].name)}`, "round");
	syncPicker();
	render(true);
	scheduleTurn();
}

// Programa el turno del jugador actual, si es un bot
function scheduleTurn() {
	const g = game();
	clearTimeout(botTimer);
	if (g.phase !== "bidding") return;
	if (!g.players[g.current].human) {
		botTimer = setTimeout(botTurn, BOT_DELAY + Math.random() * 500);
	}
}

// Turno de un bot: decide y ejecuta su acción
function botTurn() {
	if (!G || G.phase !== "bidding") return;
	const i = G.current;
	const d = botDecide(i);
	if (d.type === "bid" && d.q !== undefined && d.f !== undefined) placeBid(i, d.q, d.f);
	else if (d.type === "dudo") callDudo(i);
	else callCalzo(i);
}

// Ejecuta la apuesta del jugador i, si es válida
function placeBid(i: number, q: number, f: number) {
	const g = game();
	if (g.phase !== "bidding" || i !== g.current || !isValidBid(g.bid, q, f)) return;
	g.bid = { q, f, by: i };
	g.history.push({ ...g.bid });
	const p = g.players[i];
	p.last = bidText(g.bid);
	log(`${esc(p.name)} apuesta <b>${bidText(g.bid)}</b>`);
	g.current = nextAlive(i);
	syncPicker();
	render();
	scheduleTurn();
}

// Ejecuta la acción de dudo del jugador i, si es válida
function callDudo(i: number) {
	const g = game();
	if (g.phase !== "bidding" || i !== g.current || !g.bid) return;
	const { q, f, by } = g.bid;
	const actual = countAll(f);
	const caller = g.players[i];
	const bidder = g.players[by];
	const loser = actual >= q ? i : by;
	caller.last = "¡Dudo!";
	log(`${esc(caller.name)} duda de ${esc(bidder.name)}`);

	const msg = `${esc(caller.name)} dudó de <b>${q} ${faceName(f, q)}</b> y había <b>${actual}</b>. ` + `${esc(g.players[loser].name)} pierde un dado.`;
	changeDice(loser, -1);
	endRound(msg, loser, f, loser);
}

// Ejecuta la acción de calzo del jugador i, si es válida
function callCalzo(i: number) {
	const g = game();
	if (g.phase !== "bidding" || i !== g.current || !g.bid) return;
	const { q, f } = g.bid;
	const actual = countAll(f);
	const caller = g.players[i];
	caller.last = "¡Calzo!";
	log(`${esc(caller.name)} calza`);

	let msg = `${esc(caller.name)} calzó <b>${q} ${faceName(f, q)}</b> y había <b>${actual}</b>. `;
	if (actual === q) {
		if (caller.count < MAX_DICE) {
			changeDice(i, +1);
			msg += `¡Exacto! Recupera un dado.`;
		} else {
			msg += `¡Exacto! (Ya tenía 5 dados.)`;
		}
		endRound(msg, i, f, null, i);
	} else {
		changeDice(i, -1);
		msg += `Falló y pierde un dado.`;
		endRound(msg, i, f, i);
	}
}

// Cambia la cantidad de dados del jugador i, y registra si queda eliminado
function changeDice(i: number, delta: number) {
	const g = game();
	const p = g.players[i];
	p.count = Math.max(0, Math.min(MAX_DICE, p.count + delta));
	if (p.count === 0) log(`${esc(p.name)} queda eliminado`, "out");
}

// Termina la ronda, mostrando el resultado y preparando la siguiente
function endRound(msg: string, nextStarter: number, face: number, loser: number | null, winner: number | null = null) {
	const g = game();
	clearTimeout(botTimer);
	g.phase = "reveal";
	g.result = msg;
	g.reveal = { face, loser, winner };
	g.nextStarter = nextStarter;
	log(msg, "result");

	const human = g.players[0];
	if (human.count === 0) g.over = "lose";
	else if (alivePlayers().length === 1) g.over = "win";
	render();
}

// Inicia la siguiente ronda, o muestra el resultado final si la partida terminó
function nextRound() {
	const g = game();
	if (g.over) return showGameOver();
	startRound(g.nextStarter);
}

// Muestra el diálogo de fin de partida, con el resultado y estadísticas
function showGameOver() {
	const g = game();
	const won = g.over === "win";
	const remaining = alivePlayers().length;
	$("#over-title").textContent = won ? "🏆 ¡Ganaste!" : "💀 Te quedaste sin dados";
	$("#over-text").textContent = won ? `Venciste a todos tus rivales en ${g.round} rondas.` : `Quedaste eliminado en la ronda ${g.round}. Aún quedaban ${remaining} jugadores en pie.`;
	$<HTMLDialogElement>("#over-dialog").showModal();
}

/* ---------------- Interfaz ---------------- */

// Devuelve el HTML de un dado con la pinta v (0 = oculto), y clase opcional cls
function dieHTML(v: number, cls = "") {
	if (!v) return `<div class="die hidden-die ${cls}">?</div>`;
	let cells = "";
	for (let k = 0; k < 9; k++) cells += `<span class="${PIPS[v].includes(k) ? "pip" : ""}"></span>`;
	return `<div class="die face-${v} ${cls}">${cells}</div>`;
}

// Devuelve la clase CSS para un dado revelado, según si coincide con la pinta revelada
function revealClass(d: number) {
	const g = game();
	if (!g.reveal) return "";
	return matches(d, g.reveal.face) ? "match" : "dim";
}

// Agrega un mensaje al log, con HTML opcional y clase CSS opcional
function log(html: string, cls = "") {
	const li = document.createElement("li");
	li.innerHTML = html;
	if (cls) li.className = cls;
	const ol = $<HTMLOListElement>("#log");
	ol.appendChild(li);
	ol.scrollTop = ol.scrollHeight;
}

// Ajusta el selector del humano a una apuesta mínima válida
function syncPicker() {
	const g = game();
	const total = totalDice();
	if (minQty(g.bid, ui.f) > total) {
		ui.f = [2, 3, 4, 5, 6, 1].find((f) => minQty(g.bid, f) <= total) ?? 2;
	}
	ui.q = Math.min(total, minQty(g.bid, ui.f));
}

// Renderiza toda la interfaz según el estado actual del juego
function render(rolled = false) {
	const g = game();
	const reveal = g.phase === "reveal";
	const rollCls = rolled ? "roll" : "";

	// Rivales
	$("#opponents").innerHTML = g.players
		.map((p, i) => {
			if (p.human) return "";
			const cls = [
				g.phase === "bidding" && i === g.current ? "active" : "",
				p.count === 0 && g.reveal?.loser !== i ? "out" : "",
				g.reveal?.loser === i ? "loser" : "",
				g.reveal?.winner === i ? "winner" : "",
			].join(" ");
			let dice = "";
			if (reveal) dice = p.dice.map((d) => dieHTML(d, `sm ${revealClass(d)}`)).join("");
			else dice = p.dice.map(() => dieHTML(0, `sm ${rollCls}`)).join("");
			const countTxt = p.count === 0 ? "eliminado" : `${p.count} 🎲`;
			return `<div class="opp ${cls}">
        <div class="opp-head"><span>${esc(p.name)}</span><span class="muted">${countTxt}</span></div>
        <div class="dice-row">${dice}</div>
        <div class="bubble">${esc(p.last)}</div>
      </div>`;
		})
		.join("");

	// Apuesta actual
	const b = g.bid;
	$("#bid-display").innerHTML = b
		? `<div class="label">Apuesta actual · de ${esc(g.players[b.by].name)}</div>
       <div class="bid-big"><span>${b.q}</span><span class="muted">×</span>${dieHTML(b.f)}</div>
       <div class="label">${b.q} ${faceName(b.f, b.q)} · ${reveal ? "ronda terminada" : `${totalDice()} dados en juego`}</div>`
		: `<div class="label">Sin apuesta todavía</div>
       <div class="bid-big muted">—</div>
       <div class="label">${totalDice()} dados en juego</div>`;

	// Estado
	const cur = g.players[g.current];
	$("#status").innerHTML = reveal ? (g.result ?? "") : cur.human ? "<b>Tu turno.</b> Sube la apuesta, duda o calza." : `${esc(cur.name)} está pensando…`;

	const next = $<HTMLButtonElement>("#btn-next");
	next.classList.toggle("hidden", !reveal);
	next.textContent = g.over ? "Ver resultado" : "Siguiente ronda";

	// Jugador humano
	const me = g.players[0];
	$("#me-name").textContent = me.name;
	$("#me-count").textContent = me.count === 0 ? "eliminado" : `${me.count} dado${me.count === 1 ? "" : "s"}`;
	$("#my-dice").innerHTML = me.dice.map((d) => dieHTML(d, reveal ? revealClass(d) : rollCls)).join("");
	const myTurn = g.phase === "bidding" && g.current === 0 && me.count > 0;
	$(".me").classList.toggle("active", myTurn);

	renderControls(myTurn);
}

// Renderiza los controles del jugador humano, habilitados o deshabilitados según enabled
function renderControls(enabled: boolean) {
	const g = game();
	const total = totalDice();
	$("#controls").classList.toggle("disabled", !enabled);

	$("#face-picker").innerHTML = [1, 2, 3, 4, 5, 6]
		.map((f) => {
			const dis = minQty(g.bid, f) > total;
			return `<button data-face="${f}" class="${ui.f === f ? "selected" : ""}" ${dis ? "disabled" : ""}
        title="${FACE_NAMES[f][1]}">${dieHTML(f, "sm")}</button>`;
		})
		.join("");

	$("#q-val").textContent = String(ui.q);
	$<HTMLButtonElement>("#btn-bid").disabled = !isValidBid(g.bid, ui.q, ui.f);
	$<HTMLButtonElement>("#btn-dudo").disabled = !g.bid;
	$<HTMLButtonElement>("#btn-calzo").disabled = !g.bid;
	$<HTMLButtonElement>("#q-minus").disabled = ui.q <= 1;
	$<HTMLButtonElement>("#q-plus").disabled = ui.q >= total;

	let hint = "";
	if (enabled) {
		const m = minQty(g.bid, ui.f);
		hint = !g.bid ? "Abres la ronda. No se puede abrir con ases." : `Mínimo para ${FACE_NAMES[ui.f][1]}: ${m}`;
		if (ui.f === 1 && g.bid && g.bid.f !== 1) hint += " (la mitad, por ser ases)";
		if (ui.f !== 1 && g.bid && g.bid.f === 1) hint += " (el doble + 1, por salir de ases)";
	}
	$("#hint").textContent = hint;
}

/* ---------------- Eventos ---------------- */

function humanTurn() {
	return G !== null && G.phase === "bidding" && G.current === 0;
}

$("#btn-start").addEventListener("click", newGame);
$("#btn-next").addEventListener("click", nextRound);
$("#btn-rules").addEventListener("click", () => $<HTMLDialogElement>("#rules-dialog").showModal());
$("#btn-again").addEventListener("click", () => {
	clearTimeout(botTimer);
	G = null;
	$("#game").classList.add("hidden");
	$("#setup").classList.remove("hidden");
});

$("#face-picker").addEventListener("click", (e: Event) => {
	const btn: HTMLButtonElement | null = e.target instanceof Element ? e.target.closest<HTMLButtonElement>("button[data-face]") : null;
	if (!btn || btn.disabled || !humanTurn()) return;
	ui.f = Number(btn.dataset.face);
	ui.q = Math.min(totalDice(), Math.max(ui.q, minQty(game().bid, ui.f)));
	renderControls(true);
});

$("#q-minus").addEventListener("click", () => {
	if (!humanTurn()) return;
	ui.q = Math.max(1, ui.q - 1);
	renderControls(true);
});
$("#q-plus").addEventListener("click", () => {
	if (!humanTurn()) return;
	ui.q = Math.min(totalDice(), ui.q + 1);
	renderControls(true);
});

$("#btn-bid").addEventListener("click", () => humanTurn() && placeBid(0, ui.q, ui.f));
$("#btn-dudo").addEventListener("click", () => humanTurn() && callDudo(0));
$("#btn-calzo").addEventListener("click", () => humanTurn() && callCalzo(0));

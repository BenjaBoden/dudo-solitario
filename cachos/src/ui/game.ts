/* =========================================================
   Dudo Solitario — Dudo / Cacho / Liar's Dice contra bots
   Este archivo: estado de la partida, pantalla y eventos.
   ========================================================= */

import type { Action, ActionError, GameState, RoundEnd } from "../core/types.js";
import { FACE_NAMES, matches, faceName, bidText, minQty, totalDice, alivePlayers, isValidBid, createGame, placeBid, startRound, callDudo, callCalzo } from "../core/rules.js";
import { isDifficulty, botDecide } from "../core/ai.js";
import { shuffle } from "../core/utils.js";

// Índice del jugador que usa esta pantalla. En el modo solo siempre es 0 (newGame lo sienta primero);
// en el modo online cada navegador tendrá el suyo.
const ME = 0;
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

// Texto que ve el jugador para cada código de error de las reglas.
// Record<ActionError, string> obliga a tener un texto para CADA código: si agregas uno nuevo en types.ts, TypeScript avisa aquí.
const ERROR_TEXT: Record<ActionError, string> = {
	"wrong-phase": "La ronda ya terminó.",
	"not-your-turn": "No es tu turno.",
	"no-bid": "Todavía nadie ha apostado.",
	"invalid-bid": "Esa apuesta no es válida.",
};

// Texto de la burbuja de cada rival según su última jugada
function lastText(a: Action | null): string {
	if (!a) return "";
	if (a.type === "bid") return bidText(a);
	return a.type === "dudo" ? "¡Dudo!" : "¡Calzo!";
}

// Frase que resume cómo terminó la ronda, armada a partir de los datos de RoundEnd
function roundText(g: GameState, r: RoundEnd): string {
	const name = (i: number) => esc(g.players[i].name);
	const what = `<b>${bidText(r.bid)}</b> y había <b>${r.actual}</b>`;
	if (r.kind === "dudo") {
		return `${name(r.caller)} dudó de ${what}. ${name(r.loser ?? r.caller)} pierde un dado.`;
	}
	const start = `${name(r.caller)} calzó ${what}. `;
	if (r.loser !== null) return start + "Falló y pierde un dado.";
	return start + (r.gainer !== null ? "¡Exacto! Recupera un dado." : "¡Exacto! (Ya tenía 5 dados.)");
}

// ¿Terminó la partida para este jugador? Gana alguien, o yo (ME) me quedo sin dados.
// Esto último es una decisión de la pantalla en el modo solo: las reglas permitirían que los bots siguieran.
function isOver(g: GameState): boolean {
	return g.winner !== null || g.players[ME].count === 0;
}

// ¿Me toca jugar? (current nunca apunta a alguien sin dados, así que no hace falta revisar count)
const isMyTurn = (g: GameState) => g.phase === "bidding" && g.current === ME;

/* ---------------- Flujo del juego ---------------- */

// Inicia una nueva partida
function newGame() {
	clearTimeout(botTimer);
	const name = $<HTMLInputElement>("#in-name").value.trim() || "Tú";
	const nBots = Number($<HTMLSelectElement>("#in-bots").value);
	const bots = shuffle(BOT_NAMES.slice()).slice(0, nBots);
	const diffValue = $<HTMLSelectElement>("#in-diff").value;
	const diff = isDifficulty(diffValue) ? diffValue : "normal"; // si el valor no es válido, usa "normal"

	// Yo primero (índice ME = 0), después los bots
	G = createGame([{ name, human: true }, ...bots.map((n) => ({ name: n, human: false }))], diff);
	$("#log").innerHTML = "";
	$("#setup").classList.add("hidden");
	$("#game").classList.remove("hidden");
	beginRound(Math.floor(Math.random() * G.players.length));
}

// Inicia una nueva ronda, con el jugador starter como primer turno
function beginRound(starter: number) {
	const g = game();
	startRound(g, starter);
	log(`Ronda ${g.round} · ${totalDice(g)} dados en juego · empieza ${esc(g.players[g.current].name)}`, "round");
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
	const d = botDecide(G, i);
	if (d.type === "bid") handleBid(i, d.q, d.f);
	else if (d.type === "dudo") handleDudo(i);
	else handleCalzo(i);
}

// Una acción fue rechazada por las reglas: si fui yo, me explica por qué; si fue un bot, es un bug de la IA
function showRejected(g: GameState, i: number, error: ActionError) {
	if (i === ME) $("#hint").textContent = ERROR_TEXT[error];
	else console.warn(`El bot ${g.players[i].name} hizo una jugada rechazada: ${error}`);
}

// Ejecuta la apuesta del jugador i, si es válida
function handleBid(i: number, q: number, f: number) {
	const g = game();
	const res = placeBid(g, i, q, f); // las reglas validan y cambian el estado
	if (!res.ok) return showRejected(g, i, res.error);

	// Aceptada: la pantalla decide cómo mostrarlo
	log(`${esc(g.players[i].name)} apuesta <b>${bidText({ q, f })}</b>`);
	syncPicker();
	render();
	scheduleTurn();
}

// El jugador i duda
function handleDudo(i: number) {
	const g = game();
	const res = callDudo(g, i);
	if (!res.ok) return showRejected(g, i, res.error);
	log(`${esc(g.players[i].name)} duda de ${esc(g.players[res.reveal.bid.by].name)}`);
	showRoundEnd(g, res.reveal);
}

// El jugador i calza
function handleCalzo(i: number) {
	const g = game();
	const res = callCalzo(g, i);
	if (!res.ok) return showRejected(g, i, res.error);
	log(`${esc(g.players[i].name)} calza`);
	showRoundEnd(g, res.reveal);
}

// Muestra el final de una ronda: historial, eliminados y la mesa con los dados revelados
function showRoundEnd(g: GameState, r: RoundEnd) {
	clearTimeout(botTimer);
	log(roundText(g, r), "result");
	if (r.loser !== null && g.players[r.loser].count === 0) {
		log(`${esc(g.players[r.loser].name)} queda eliminado`, "out");
	}
	render();
}

// Inicia la siguiente ronda, o muestra el resultado final si la partida terminó
function nextRound() {
	const g = game();
	if (isOver(g)) return showGameOver();
	beginRound(g.nextStarter);
}

// Muestra el diálogo de fin de partida, con el resultado y estadísticas
function showGameOver() {
	const g = game();
	const won = g.winner === ME;
	const remaining = alivePlayers(g).length;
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
	return matches(d, g.reveal.bid.f) ? "match" : "dim";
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
	const total = totalDice(g);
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
	const r = g.reveal;
	// Quien calzó exacto se marca en verde (aunque ya tuviera 5 dados y no recuperara ninguno)
	// (en un calzo, loser es null solo si fue exacto: lo decidieron las reglas, no lo recalculamos)
	const exactCaller = r && r.kind === "calzo" && r.loser === null ? r.caller : null;

	// Rivales
	$("#opponents").innerHTML = g.players
		.map((p, i) => {
			if (i === ME) return "";
			const cls = [g.phase === "bidding" && i === g.current ? "active" : "", p.count === 0 && r?.loser !== i ? "out" : "", r?.loser === i ? "loser" : "", exactCaller === i ? "winner" : ""].join(" ");
			let dice = "";
			if (reveal) dice = p.dice.map((d) => dieHTML(d, `sm ${revealClass(d)}`)).join("");
			else dice = p.dice.map(() => dieHTML(0, `sm ${rollCls}`)).join("");
			const countTxt = p.count === 0 ? "eliminado" : `${p.count} 🎲`;
			return `<div class="opp ${cls}">
        <div class="opp-head"><span>${esc(p.name)}</span><span class="muted">${countTxt}</span></div>
        <div class="dice-row">${dice}</div>
        <div class="bubble">${lastText(p.last)}</div>
      </div>`;
		})
		.join("");

	// Apuesta actual
	const b = g.bid;
	$("#bid-display").innerHTML = b
		? `<div class="label">Apuesta actual · de ${esc(g.players[b.by].name)}</div>
       <div class="bid-big"><span>${b.q}</span><span class="muted">×</span>${dieHTML(b.f)}</div>
       <div class="label">${b.q} ${faceName(b.f, b.q)} · ${reveal ? "ronda terminada" : `${totalDice(g)} dados en juego`}</div>`
		: `<div class="label">Sin apuesta todavía</div>
       <div class="bid-big muted">—</div>
       <div class="label">${totalDice(g)} dados en juego</div>`;

	// Estado
	const cur = g.players[g.current];
	$("#status").innerHTML = r ? roundText(g, r) : g.current === ME ? "<b>Tu turno.</b> Sube la apuesta, duda o calza." : `${esc(cur.name)} está pensando…`;

	const next = $<HTMLButtonElement>("#btn-next");
	next.classList.toggle("hidden", !reveal);
	next.textContent = isOver(g) ? "Ver resultado" : "Siguiente ronda";

	// Jugador humano
	const me = g.players[ME];
	$("#me-name").textContent = me.name;
	$("#me-count").textContent = me.count === 0 ? "eliminado" : `${me.count} dado${me.count === 1 ? "" : "s"}`;
	$("#my-dice").innerHTML = me.dice.map((d) => dieHTML(d, reveal ? revealClass(d) : rollCls)).join("");
	const myTurn = isMyTurn(g);
	$(".me").classList.toggle("active", myTurn);

	renderControls(myTurn);
}

// Renderiza los controles del jugador humano, habilitados o deshabilitados según enabled
function renderControls(enabled: boolean) {
	const g = game();
	const total = totalDice(g);
	$("#controls").classList.toggle("disabled", !enabled);

	$("#face-picker").innerHTML = [1, 2, 3, 4, 5, 6]
		.map((f) => {
			const dis = minQty(g.bid, f) > total;
			return `<button data-face="${f}" class="${ui.f === f ? "selected" : ""}" ${dis ? "disabled" : ""}
        title="${FACE_NAMES[f][1]}">${dieHTML(f, "sm")}</button>`;
		})
		.join("");

	$("#q-val").textContent = String(ui.q);
	$<HTMLButtonElement>("#btn-bid").disabled = !isValidBid(g, ui.q, ui.f);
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

// Los clics solo cuentan si hay partida y es mi turno
const humanTurn = () => G !== null && isMyTurn(G);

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
	ui.q = Math.min(totalDice(game()), Math.max(ui.q, minQty(game().bid, ui.f)));
	renderControls(true);
});

$("#q-minus").addEventListener("click", () => {
	if (!humanTurn()) return;
	ui.q = Math.max(1, ui.q - 1);
	renderControls(true);
});
$("#q-plus").addEventListener("click", () => {
	if (!humanTurn()) return;
	ui.q = Math.min(totalDice(game()), ui.q + 1);
	renderControls(true);
});

$("#btn-bid").addEventListener("click", () => humanTurn() && handleBid(ME, ui.q, ui.f));
$("#btn-dudo").addEventListener("click", () => humanTurn() && handleDudo(ME));
$("#btn-calzo").addEventListener("click", () => humanTurn() && handleCalzo(ME));

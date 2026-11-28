// Ícones do Stratechna Chat em FUNDO BRANCO, 27-11-2026 — o mesmo desenho que as apps do /orbit e o Orbit Mail
// (app orbit, ferramentas/gerar-icones-apps.mjs, opção «A · Fundo branco» de 25-11): símbolo a ~75 % do quadrado,
// traço mais grosso, ardósia com o pormenor no vermelho da marca. Correr no Mac: node marca/app/gerar-icones.mjs
import fs from "fs"; import { execFileSync } from "child_process"; import path from "path";
const AQUI = path.dirname(new URL(import.meta.url).pathname);
const ARDOSIA = "#22303d", VERMELHO = "#d4151f", FUNDO = "#ffffff";
const fonte = fs.readFileSync(`${AQUI}/fonte/chat.svg`, "utf8");
const m = fonte.match(/<g[^>]*>([\s\S]*?)<\/g>\s*<\/svg>/); if (!m) throw new Error("sem desenho em chat.svg");
const c = m[1].replace(/#8a9bab/gi, ARDOSIA).replace(/#ea5c55|#f2564a/gi, VERMELHO).replace(/stroke-width="32"/g, 'stroke-width="38"');
// o desenho do Chat tem o centro em (256, 264) — o das apps do /orbit usa (264, 256)
const svg = ({ escala = 1.18, cantos = 0 } = {}) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" fill="none">`
  + `<rect width="512" height="512"${cantos ? ` rx="${cantos}"` : ""} fill="${FUNDO}"/>`
  + `<g transform="translate(256 256) scale(${escala}) translate(-256 -264)" stroke-linecap="round" stroke-linejoin="round">${c}</g></svg>`;
const png = (t, n, d) => { const tmp = `/tmp/chat-icone-${process.pid}.svg`; fs.writeFileSync(tmp, t); execFileSync("rsvg-convert", ["-w", String(n), "-h", String(n), "-o", d, tmp]); };
png(svg(), 96, `${AQUI}/icone-96.png`);
png(svg(), 192, `${AQUI}/icone-192.png`);
png(svg(), 512, `${AQUI}/icone-512.png`);
png(svg({ escala: 0.95 }), 512, `${AQUI}/icone-maskable-512.png`);
png(svg(), 180, `${AQUI}/apple-touch-icon.png`);
const sep = svg({ cantos: 96 });                                   // separador do browser
fs.writeFileSync(`${AQUI}/icone.svg`, sep);
fs.writeFileSync(`${AQUI}/../ficheiros/chat-icone.svg`, sep);
png(sep, 512, `${AQUI}/../ficheiros/chat-icone.png`);
console.log("ícones do Chat (fundo branco) gerados");

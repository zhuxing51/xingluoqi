#!/usr/bin/env node
"use strict";
/*
 * 星罗棋 · 联机房间服务器（零依赖）
 *
 *   node xingluoqi-server.js
 *   PORT=9000 node xingluoqi-server.js
 *
 * 打开 http://127.0.0.1:8787 创建房间，把链接发给朋友。
 * 房间状态全在内存里，关掉本进程即清空。
 */

const http = require("http");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const os = require("os");
const crypto = require("crypto");

const PORT = Number(process.env.PORT || 8787);
const DIR = __dirname;
const HTML_PATH = path.join(DIR, "xingluoqi.html");
const TEMPLATE = fs.readFileSync(HTML_PATH, "utf8");

/* 复用 HTML 里的规则引擎，保证客户端与服务器判定完全一致。
   页面文件改动后自动热加载，不用重启服务器。 */
let X = null;
let engineKey = "";
function loadEngine(htmlSrc) {
  const src = htmlSrc.match(/\/\*ENGINE-START\*\/([\s\S]*?)\/\*ENGINE-END\*\//)[1];
  if (src === engineKey) return X;
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);
  if (!sandbox.XLQ) throw new Error("规则引擎加载失败");
  engineKey = src;
  X = sandbox.XLQ;
  return X;
}
loadEngine(TEMPLATE);

let cache = { mtime: 0, html: TEMPLATE };
function page() {
  try {
    const m = fs.statSync(HTML_PATH).mtimeMs;
    if (m !== cache.mtime) {
      const html = fs.readFileSync(HTML_PATH, "utf8");
      cache = { mtime: m, html };
      loadEngine(html);
    }
  } catch (e) { /* 读失败就用旧缓存 */ }
  return cache.html;
}

const rooms = new Map();
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function genCode() {
  for (;;) {
    let c = "";
    for (let i = 0; i < 4; i++) c += CODE_CHARS[crypto.randomInt(CODE_CHARS.length)];
    if (!rooms.has(c)) return c;
  }
}

function newState(round) {
  return {
    board: X.initialBoard(3, 3),
    turn: 1,
    ban: {},
    score: [0, 0],
    round: round || 1,
    target: 5,
    over: false,
    result: null,
    last: null,
    ver: 1,
    players: 0,
    passes: 0
  };
}

function view(st, side) {
  return {
    board: st.board, turn: st.turn, ban: st.ban, score: st.score,
    round: st.round, target: st.target, over: st.over, result: st.result,
    last: st.last, ver: st.ver, players: st.players, side
  };
}

function lanIPs() {
  const ifs = os.networkInterfaces();
  const list = [];
  for (const name of Object.keys(ifs)) {
    for (const i of ifs[name] || []) {
      if (i.family === "IPv4" && !i.internal) list.push(i.address);
    }
  }
  return list;
}

/* 优先挑最常见的家用网段，方便手机端直接用 */
function lanIP() {
  const list = lanIPs();
  return list.find((a) => a.startsWith("192.168.")) ||
    list.find((a) => a.startsWith("10.")) ||
    list[0] || "127.0.0.1";
}

function json(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "access-control-allow-origin": "*"
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve) => {
    let buf = "";
    req.on("data", (c) => {
      buf += c;
      if (buf.length > 1e5) req.destroy();
    });
    req.on("end", () => {
      try { resolve(buf ? JSON.parse(buf) : {}); } catch { resolve({}); }
    });
    req.on("error", () => resolve({}));
  });
}

function flush(room) {
  const waiters = room.waiters.splice(0);
  for (const w of waiters) {
    clearTimeout(w.timer);
    if (!w.res.writableEnded) json(w.res, 200, { ok: true, state: view(room.state, w.side) });
  }
}

function seatOf(room, token) {
  return room && token ? room.seats[token] || 0 : 0;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  const p = url.pathname;
  const html = page();

  try {
    if (p === "/" || p === "/index.html" || p === "/xingluoqi.html") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      res.end(html);
      return;
    }
    if (p === "/favicon.ico") { res.writeHead(204); res.end(); return; }

    if (p === "/api/health") { json(res, 200, { ok: true, rooms: rooms.size }); return; }

    if (p === "/api/urls") {
      json(res, 200, { ok: true, port: PORT, urls: lanIPs().map((ip) => "http://" + ip + ":" + PORT) });
      return;
    }

    if (p === "/api/create" && req.method === "POST") {
      const code = genCode();
      const token = crypto.randomBytes(12).toString("hex");
      const st = newState(1);
      st.players = 1;
      const room = { code, seats: { [token]: 1 }, state: st, waiters: [], touched: Date.now() };
      rooms.set(code, room);
      json(res, 200, {
        ok: true, room: code, token, side: 1,
        state: view(st, 1),
        url: "http://" + lanIP() + ":" + PORT + "/?room=" + code
      });
      return;
    }

    if (p === "/api/join" && req.method === "POST") {
      const body = await readBody(req);
      const code = String(body.room || "").toUpperCase();
      const room = rooms.get(code);
      if (!room) { json(res, 404, { ok: false, error: "房间不存在" }); return; }
      const tokens = Object.keys(room.seats);
      if (tokens.length >= 2) { json(res, 409, { ok: false, error: "房间已满" }); return; }
      const token = crypto.randomBytes(12).toString("hex");
      room.seats[token] = 2;
      room.state.players = 2;
      room.state.ver++;
      room.touched = Date.now();
      flush(room);
      json(res, 200, { ok: true, room: code, token, side: 2, state: view(room.state, 2) });
      return;
    }

    if (p === "/api/sync") {
      const code = String(url.searchParams.get("room") || "").toUpperCase();
      const token = url.searchParams.get("token") || "";
      const since = Number(url.searchParams.get("since") || 0) || 0;
      const room = rooms.get(code);
      const side = seatOf(room, token);
      if (!room || !side) { json(res, 404, { ok: false, error: "房间不存在或身份失效" }); return; }

      if (room.state.ver > since) { json(res, 200, { ok: true, state: view(room.state, side) }); return; }

      const w = { res, side, timer: null };
      w.timer = setTimeout(() => {
        const i = room.waiters.indexOf(w);
        if (i >= 0) room.waiters.splice(i, 1);
        if (!res.writableEnded) json(res, 200, { ok: true, state: view(room.state, side) });
      }, 25000);
      room.waiters.push(w);
      req.on("close", () => {
        clearTimeout(w.timer);
        const i = room.waiters.indexOf(w);
        if (i >= 0) room.waiters.splice(i, 1);
      });
      return;
    }

    if (p === "/api/move" && req.method === "POST") {
      const body = await readBody(req);
      const code = String(body.room || "").toUpperCase();
      const room = rooms.get(code);
      const seat = seatOf(room, body.token);
      if (!room || !seat) { json(res, 404, { ok: false, error: "房间不存在或身份失效" }); return; }
      const st = room.state;
      if (st.players < 2) { json(res, 409, { ok: false, error: "对方还没进房间" }); return; }
      if (st.over) { json(res, 409, { ok: false, error: "本局已结束" }); return; }
      if (st.turn !== seat) { json(res, 409, { ok: false, error: "还没轮到你" }); return; }

      const ms = X.genMoves(st.board, seat, st.ban);
      const mv = ms.find((m) => m.from === body.from && m.to === body.to);
      if (!mv) { json(res, 409, { ok: false, error: "这步不合法" }); return; }

      st.board = X.applyMove(st.board, mv);
      st.ban = X.nextBan(st.ban, mv);
      st.last = mv.to;
      st.turn = seat === 1 ? 2 : 1;

      const opp = seat === 1 ? 2 : 1;
      let winner = 0, wipeout = false, late = false;
      if (X.isWin(st.board, seat)) {
        winner = seat;
        wipeout = X.piecesOf(st.board, opp).length === 0;
      } else if (X.isWin(st.board, opp)) {
        winner = opp;
        late = true;
      }
      if (winner) {
        const pts = X.roundPoints(st.board, winner, wipeout);
        st.score[0] += pts[0];
        st.score[1] += pts[1];
        st.over = true;
        st.result = { winner, wipeout, late, pts };
      } else {
        // 无棋可走自动跳过；双方都无棋则本局和棋
        st.passes = 0;
        let guard = 0;
        while (X.genMoves(st.board, st.turn, st.ban).length === 0 && guard++ < 4) {
          st.passes++;
          if (st.passes >= 2) {
            st.over = true;
            st.result = { draw: true, pts: [0, 0] };
            break;
          }
          st.turn = st.turn === 1 ? 2 : 1;
        }
      }
      st.ver++;
      room.touched = Date.now();
      flush(room);
      json(res, 200, { ok: true });
      return;
    }

    if (p === "/api/next" && req.method === "POST") {
      const body = await readBody(req);
      const code = String(body.room || "").toUpperCase();
      const room = rooms.get(code);
      const seat = seatOf(room, body.token);
      if (!room || !seat) { json(res, 404, { ok: false, error: "房间不存在或身份失效" }); return; }
      const st = room.state;
      if (!st.over) { json(res, 409, { ok: false, error: "本局还没结束" }); return; }

      const matchOver = st.score[0] >= st.target || st.score[1] >= st.target;
      if (matchOver) {
        st.score = [0, 0];
        st.round = 1;
      } else {
        st.round++;
      }
      st.board = X.initialBoard(3, 3);
      st.turn = 1;
      st.ban = {};
      st.last = null;
      st.over = false;
      st.result = null;
      st.passes = 0;
      st.ver++;
      room.touched = Date.now();
      flush(room);
      json(res, 200, { ok: true });
      return;
    }

    json(res, 404, { ok: false, error: "not found" });
  } catch (err) {
    try { json(res, 500, { ok: false, error: String(err && err.message || err) }); } catch {}
  }
});

setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    if (now - room.touched > 6 * 3600 * 1000) rooms.delete(code);
  }
}, 10 * 60 * 1000).unref();

server.on("error", (e) => {
  if (e.code === "EADDRINUSE") {
    console.log("端口 " + PORT + " 已被占用：可能已经开着一个服务器窗口了，先关掉它；");
    console.log("或者用别的端口启动： set PORT=9000 && node xingluoqi-server.js");
    process.exit(1);
  }
  throw e;
});

/* 不指定 host：Node 会同时监听 IPv4/IPv6（::），
   这样隧道工具用 localhost / ::1 / 127.0.0.1 都能连上 */
server.listen(PORT, () => {
  const ips = lanIPs();
  console.log("");
  console.log("  星罗棋 · 联机服务器已启动");
  console.log("  ─────────────────────────────");
  console.log("  本机打开：  http://127.0.0.1:" + PORT);
  if (ips.length) {
    console.log("  手机 / 同一 WiFi 用下面任一地址（在浏览器地址栏输入，不是发文件）：");
    for (const ip of ips) console.log("      http://" + ip + ":" + PORT);
  } else {
    console.log("  没找到局域网地址，手机可能连不上；请检查电脑是否连了 WiFi。");
  }
  console.log("");
  console.log("  房主点「联机 → 创建房间」，把链接发给朋友即可。");
  console.log("  按 Ctrl+C 停止。");
  console.log("");
});

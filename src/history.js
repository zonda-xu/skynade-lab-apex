"use strict";
(() => {
  const stores = ["throws", "routes"];
  const pageSize = 25;
  const directionNames = {short: "偏近", long: "偏远", left: "偏左", right: "偏右"};

  function session(scene) {
    const start = Date.now();
    const nonce = crypto.getRandomValues(new Uint32Array(2)).join("-");
    return {
      route: scene.id + ":" + scene.variant, map: scene.id, variant: scene.variant,
      poi: scene.poi, place: scene.place, round: start + "-" + nonce
    };
  }

  function entryFor(attempt, event) {
    const grenade = event.grenade;
    grenade.recordedAt ??= Date.now();
    return {
      ...attempt, shot: grenade.id, at: grenade.recordedAt,
      damage: null, ...(event.outcome || {})
    };
  }

  // A launch and its settlement share a key. Replayed events leave the totals intact.
  function updateTotals(current, previous, entry) {
    if (previous && (previous.damage !== null || entry.damage === null)) return null;
    const totals = current || {
      route: entry.route, map: entry.map, variant: entry.variant, poi: entry.poi, place: entry.place,
      total: 0, settled: 0, hits: 0, firsts: 0, firstHits: 0, lastAt: 0,
      directions: {short: 0, long: 0, left: 0, right: 0}
    };
    if (!previous) totals.total++;
    totals.lastAt = Math.max(totals.lastAt, entry.at);
    if (entry.damage !== null) {
      totals.settled++;
      if (entry.damage > 0) totals.hits++;
      if (entry.shot === 1) {
        totals.firsts++;
        if (entry.damage > 0) totals.firstHits++;
      }
      if (!entry.damage && entry.offset) {
        const {depth, side} = entry.offset;
        if (Math.abs(depth) >= 1) totals.directions[depth < 0 ? "short" : "long"]++;
        if (Math.abs(side) >= 1) totals.directions[side < 0 ? "left" : "right"]++;
      }
    }
    return totals;
  }

  function openDatabase() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open("skynade.practice", 1);
      request.onupgradeneeded = () => {
        const throws = request.result.createObjectStore("throws", {keyPath: ["route", "round", "shot"]});
        throws.createIndex("byRouteTime", ["route", "at", "round", "shot"]);
        request.result.createObjectStore("routes", {keyPath: "route"});
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result);
    });
  }

  function create(onWriteFailure) {
    // Open on first use. Transactions on the same stores are ordered by IndexedDB across tabs.
    let connection;
    const database = () => connection ||= openDatabase().catch(error => {
      connection = null;
      throw error;
    });
    let writeFailed = false;
    async function write(entry) {
      try {
        const db = await database();
        await new Promise((resolve, reject) => {
          const tx = db.transaction(stores, "readwrite");
          tx.oncomplete = resolve;
          tx.onabort = () => reject(tx.error);
          const throws = tx.objectStore("throws"), routes = tx.objectStore("routes");
          const prior = throws.get([entry.route, entry.round, entry.shot]);
          const summary = routes.get(entry.route);
          summary.onsuccess = () => {
            const totals = updateTotals(summary.result, prior.result, entry);
            if (totals) {
              throws.put(entry);
              routes.put(totals);
            }
          };
        });
      } catch {
        if (!writeFailed) onWriteFailure();
        writeFailed = true;
      }
    }
    async function routes() {
      const db = await database();
      return new Promise((resolve, reject) => {
        const query = db.transaction("routes").objectStore("routes").getAll();
        query.onsuccess = () => resolve(query.result.sort((a, b) => b.lastAt - a.lastAt));
        query.onerror = () => reject(query.error);
      });
    }
    async function recent(route, before) {
      const db = await database();
      return new Promise((resolve, reject) => {
        const store = db.transaction("throws").objectStore("throws");
        const range = IDBKeyRange.bound([route], before || [route, []], false, Boolean(before));
        const query = store.index("byRouteTime").openCursor(range, "prev"), entries = [];
        query.onerror = () => reject(query.error);
        query.onsuccess = () => {
          const cursor = query.result;
          if (!cursor || entries.length === pageSize) {
            resolve({entries, more: Boolean(cursor)});
            return;
          }
          entries.push(cursor.value);
          cursor.continue();
        };
      });
    }
    return {write, routes, recent, get writeFailed() {return writeFailed;}};
  }

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function percentage(hits, count) {
    return count ? Math.round(100 * hits / count) + "%（" + hits + "/" + count + "）" : "—（0/0）";
  }

  function frequentDirection(directions) {
    const high = Math.max(...Object.values(directions));
    if (!high) return "暂无";
    return Object.keys(directions).filter(key => directions[key] === high)
      .map(key => directionNames[key]).join("、") + "（" + high + " 次）";
  }

  const timeLabel = new Intl.DateTimeFormat("zh-CN", {
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false
  });
  function appendEntry(list, entry, rangeText) {
    const row = element("li", undefined, "throw-row");
    row.append(element("time", timeLabel.format(entry.at)), element("strong", "第 " + entry.shot + " 投"));
    let result = "未结算";
    if (entry.damage !== null) result = entry.damage ? "命中 · " + entry.damage + " 伤害" : "未命中 · 0 伤害";
    const info = element("span", result);
    if (entry.damage !== null) {
      const detail = [entry.covered ? "掩体遮挡" : "", rangeText(entry)].filter(Boolean).join(" · ");
      if (detail) info.append(element("small", detail));
    }
    row.append(info);
    list.append(row);
  }

  async function render(body, store, currentRoute, maps, rangeText) {
    const panel = element("section");
    body.append(panel);
    if (store.writeFailed) panel.append(element("p", "部分投掷未保存。请检查此网页的浏览器存储空间和权限。", "notes"));
    const content = element("div");
    panel.append(content);
    content.append(element("p", "正在读取逐投记录…", "notes"));
    try {
      const routes = await store.routes();
      content.replaceChildren();
      if (!routes.length) {
        content.append(element("p", "还没有逐投记录。开始训练并投出第一颗后，即可在这里按点位复盘。", "empty-log"));
        return;
      }
      const label = element("label", "复盘点位", "review-label"), select = element("select");
      for (const route of routes) {
        const title = [maps[route.map]?.name || route.map, route.poi, route.place || "点位 " + (route.variant + 1)].filter(Boolean).join(" · ");
        select.add(new Option(title, route.route));
      }
      select.value = routes.some(item => item.route === currentRoute) ? currentRoute : routes[0].route;
      label.append(select);
      const details = element("div");
      content.append(label, details);
      function showRoute() {
        const route = routes.find(item => item.route === select.value);
        details.replaceChildren();
        const metrics = element("dl", undefined, "review-metrics");
        for (const [name, value] of [["首投命中率", percentage(route.firstHits, route.firsts)],
          ["已结算命中率", percentage(route.hits, route.settled)], ["失手常见方向", frequentDirection(route.directions)]]) {
          const metric = element("div");
          metric.append(element("dt", name), element("dd", value));
          metrics.append(metric);
        }
        details.append(metrics, element("p", "共 " + route.total + " 投 · 已结算 " + route.settled +
          " 投 · 未结算 " + (route.total - route.settled) + " 投。命中率仅统计已结算的投掷。", "notes"));
        const list = element("ol", undefined, "throw-list"), more = element("button", "查看更多", "quiet-button");
        more.type = "button";
        more.hidden = true;
        details.append(list, more);
        let before;
        async function loadPage() {
          more.disabled = true;
          try {
            const page = await store.recent(route.route, before);
            for (const entry of page.entries) appendEntry(list, entry, rangeText);
            const last = page.entries.at(-1);
            if (last) before = [last.route, last.at, last.round, last.shot];
            more.hidden = !page.more;
          } catch {
            list.append(element("li", "无法读取逐投明细，请重新打开训练记录。", "notes"));
          }
          more.disabled = false;
        }
        more.onclick = loadPage;
        loadPage();
      }
      select.onchange = showRoute;
      showRoute();
    } catch {
      content.replaceChildren(element("p", "无法读取逐投记录。请检查浏览器是否允许此网页保存本地数据。", "notes"));
    }
  }
  globalThis.SkyHistory = {session, entryFor, create, render, updateTotals};
})();

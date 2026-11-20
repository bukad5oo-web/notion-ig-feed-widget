// Notion → Instagram 피드 미리보기 위젯
// Vercel 서버에서 실행되며, 노션 토큰은 환경 변수에만 저장되고 화면에는 노출되지 않습니다.

const NOTION_VERSION = "2022-06-28";

const env = (k, d = "") => (process.env[k] ?? d).toString().trim();

function cfg() {
  return {
    token: env("NOTION_TOKEN"),
    databaseId: extractId(env("DATABASE_ID")),
    accessKey: env("ACCESS_KEY"),
    dateProp: env("DATE_PROP", "게시일"),
    thumbProp: env("THUMB_PROP", "썸네일"),
    statusProp: env("STATUS_PROP", "상태"),
    platformProp: env("PLATFORM_PROP", "플랫폼"),
    platformValues: env("PLATFORM_VALUES") // 예: "Instagram" 또는 "IG,IG&TikTok" (비우면 전체)
      .split(",").map((s) => s.trim()).filter(Boolean),
    handle: env("IG_HANDLE", "@your.brand"),
    name: env("PROFILE_NAME", "Brand Name"),
    bio: env("PROFILE_BIO", ""),
    avatar: env("AVATAR_URL"),
    highlights: env("HIGHLIGHTS"), // 예: "Events|https://...jpg,BTS|https://...jpg"
    ratio: env("GRID_RATIO", "3/4"), // 인스타 프로필 그리드 비율 (정사각형은 1/1)
  };
}

function extractId(v) {
  const m = v.replace(/-/g, "").match(/[0-9a-f]{32}/i);
  return m ? m[0] : "";
}

async function notion(path, c, body) {
  const res = await fetch(`https://api.notion.com/v1/${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: `Bearer ${c.token}`,
      "Notion-Version": NOTION_VERSION,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.message || `Notion API ${res.status}`);
  return json;
}

async function loadPosts(c) {
  const db = await notion(`databases/${c.databaseId}`, c);
  const props = db.properties || {};
  const titleProp = Object.keys(props).find((k) => props[k].type === "title");

  const body = { page_size: 100 };
  if (props[c.dateProp]) body.sorts = [{ property: c.dateProp, direction: "descending" }];

  const pType = props[c.platformProp]?.type;
  if (c.platformValues.length && (pType === "multi_select" || pType === "select")) {
    const op = pType === "multi_select" ? "contains" : "equals";
    const ors = c.platformValues.map((v) => ({ property: c.platformProp, [pType]: { [op]: v } }));
    body.filter = ors.length === 1 ? ors[0] : { or: ors };
  }

  const pages = [];
  let cursor;
  do {
    if (cursor) body.start_cursor = cursor;
    const r = await notion(`databases/${c.databaseId}/query`, c, body);
    pages.push(...r.results);
    cursor = r.has_more ? r.next_cursor : null;
  } while (cursor && pages.length < 300);

  return pages.map((p) => {
    const pr = p.properties || {};
    const title = (pr[titleProp]?.title || []).map((t) => t.plain_text).join("") || "제목 없음";
    const file = (pr[c.thumbProp]?.files || [])[0];
    const img = file ? file.file?.url || file.external?.url || "" : coverUrl(p);
    const st = pr[c.statusProp];
    const status = st?.status?.name || st?.select?.name || "";
    const statusColor = st?.status?.color || st?.select?.color || "default";
    const date = pr[c.dateProp]?.date?.start || "";
    return { title, img, status, statusColor, date, url: p.url };
  });
}

function coverUrl(p) {
  return p.cover ? p.cover.file?.url || p.cover.external?.url || "" : "";
}

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));

const DOT = {
  default: "#9b9a97", gray: "#9b9a97", brown: "#a27763", orange: "#d9730d", yellow: "#cb912f",
  green: "#448361", blue: "#337ea9", purple: "#9065b0", pink: "#c14c8a", red: "#d44c47",
};

function fmtDate(d) {
  if (!d) return "날짜 없음";
  const [y, m, day] = d.slice(0, 10).split("-");
  return `${y}.${m}.${day}`;
}

function render(c, posts, error) {
  const hl = c.highlights
    .split(",").map((s) => s.trim()).filter(Boolean)
    .map((s) => { const [label, url] = s.split("|"); return { label: label || "", url: url || "" }; });

  const tiles = posts.map((p) => `
      <a class="tile" href="${esc(p.url)}" target="_blank" rel="noopener" title="${esc(p.title)}">
        ${p.img ? `<img src="${esc(p.img)}" alt="" loading="lazy">` : `<div class="noimg">${esc(p.title)}</div>`}
        ${p.status ? `<span class="dot" style="background:${DOT[p.statusColor] || DOT.default}"></span>` : ""}
        <div class="hover"><b>${esc(p.title)}</b><span>${fmtDate(p.date)}${p.status ? " · " + esc(p.status) : ""}</span></div>
      </a>`).join("");

  return `<!doctype html>
<html lang="ko"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>IG Feed Preview</title>
<style>
  :root{--bg:#ffffff;--fg:#191919;--muted:#787774;--line:#e9e9e7;--tile:#f1f1ef;--btn:#f1f1ef}
  @media (prefers-color-scheme:dark){:root{--bg:#191919;--fg:#e8e8e6;--muted:#9b9b98;--line:#2f2f2f;--tile:#252525;--btn:#2a2a2a}}
  *{box-sizing:border-box}
  body{margin:0;background:var(--bg);color:var(--fg);font:13px/1.4 -apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Pretendard","Noto Sans KR",sans-serif}
  .wrap{max-width:480px;margin:0 auto;padding:14px 12px 20px}
  .top{display:flex;align-items:center;justify-content:space-between;margin-bottom:12px}
  .handle{font-weight:700;font-size:14px}
  .refresh{border:0;background:var(--btn);color:var(--fg);font-family:inherit;font-size:11px;font-weight:600;line-height:1;letter-spacing:.06em;padding:7px 10px;border-radius:999px;cursor:pointer}
  .refresh:hover{filter:brightness(.95)}
  .profile{display:flex;gap:14px;align-items:center;margin-bottom:14px}
  .avatar{width:64px;height:64px;border-radius:50%;object-fit:cover;background:var(--tile);flex:none}
  .name{font-weight:700}
  .bio{color:var(--fg);white-space:pre-line;font-size:12px}
  .hls{display:flex;gap:14px;overflow-x:auto;margin-bottom:12px;padding-bottom:2px}
  .hl{text-align:center;width:56px;flex:none}
  .hl img,.hl div{width:52px;height:52px;border-radius:50%;object-fit:cover;border:2px solid var(--line);background:var(--tile);display:block;margin:0 auto 4px}
  .hl span{font-size:10px;color:var(--muted);display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .tab{border-top:1px solid var(--line);display:flex;justify-content:center;padding:8px 0 6px}
  .tab svg{width:16px;height:16px;fill:var(--fg)}
  .grid{display:grid;grid-template-columns:repeat(3,1fr);gap:2px}
  .tile{position:relative;aspect-ratio:${esc(c.ratio)};background:var(--tile);overflow:hidden;display:block;color:inherit;text-decoration:none}
  .tile img{width:100%;height:100%;object-fit:cover;display:block}
  .noimg{display:flex;align-items:center;justify-content:center;height:100%;padding:8px;text-align:center;font-size:11px;color:var(--muted)}
  .dot{position:absolute;top:6px;right:6px;width:8px;height:8px;border-radius:50%;box-shadow:0 0 0 2px rgba(255,255,255,.85)}
  .hover{position:absolute;inset:0;background:rgba(0,0,0,.55);color:#fff;opacity:0;transition:opacity .15s;display:flex;flex-direction:column;justify-content:flex-end;padding:8px;font-size:11px}
  .hover b{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;margin-bottom:2px}
  .tile:hover .hover{opacity:1}
  .msg{padding:24px 8px;text-align:center;color:var(--muted)}
  .err{color:#d44c47}
</style></head>
<body><div class="wrap">
  <div class="top"><span class="handle">${esc(c.handle)}</span>
    <button class="refresh" onclick="this.textContent='LOADING…';location.reload()">↻ REFRESH</button></div>
  <div class="profile">
    ${c.avatar ? `<img class="avatar" src="${esc(c.avatar)}" alt="">` : `<div class="avatar"></div>`}
    <div><div class="name">${esc(c.name)}</div><div class="bio">${esc(c.bio.replace(/\\n/g, "\n"))}</div></div>
  </div>
  ${hl.length ? `<div class="hls">${hl.map((h) => `<div class="hl">${h.url ? `<img src="${esc(h.url)}" alt="">` : `<div></div>`}<span>${esc(h.label)}</span></div>`).join("")}</div>` : ""}
  <div class="tab"><svg viewBox="0 0 24 24"><path d="M3 3h5v5H3zm6.5 0h5v5h-5zM16 3h5v5h-5zM3 9.5h5v5H3zm6.5 0h5v5h-5zm6.5 0h5v5h-5zM3 16h5v5H3zm6.5 0h5v5h-5zM16 16h5v5h-5z"/></svg></div>
  ${error ? `<div class="msg err">${esc(error)}</div>` : posts.length ? `<div class="grid">${tiles}</div>` : `<div class="msg">아직 게시물이 없어요.</div>`}
</div></body></html>`;
}

function hint(msg) {
  const m = String(msg);
  if (/token is invalid|unauthorized/i.test(m))
    return " → NOTION_TOKEN 값을 다시 확인하고, 토큰을 재생성했다면 새 값을 넣은 뒤 Redeploy 해주세요.";
  if (/Could not find/i.test(m))
    return " → ① DB 원본에 연결을 붙였는지 ② DB가 휴지통에 있지 않은지 ③ DATABASE_ID가 원본 DB 링크인지 확인해주세요.";
  if (/is a page, not a database|not a database/i.test(m))
    return " → DATABASE_ID에 페이지 링크가 들어갔어요. 원본 DB를 전체 페이지로 열고 링크를 복사해주세요.";
  return "";
}

module.exports = async function handler(req, res) {
  const c = cfg();
  const url = new URL(req.url, "http://localhost");

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");

  if (!c.accessKey || url.searchParams.get("key") !== c.accessKey) {
    res.statusCode = 403;
    return res.end("<!doctype html><meta charset=utf-8><p style='font-family:sans-serif;color:#888'>접근 권한이 없어요.</p>");
  }

  if (!c.token || !c.databaseId) {
    return res.end(render(c, [], "NOTION_TOKEN 또는 DATABASE_ID 환경 변수가 비어 있어요."));
  }

  try {
    const posts = await loadPosts(c);
    res.end(render(c, posts));
  } catch (e) {
    res.end(render(c, [], `노션에서 불러오지 못했어요: ${e.message}${hint(e.message)}`));
  }
};

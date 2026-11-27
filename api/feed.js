// Notion → Instagram 피드 미리보기 위젯 (검토·승인 기능 포함)
// Vercel 서버에서 실행되며, 노션 토큰은 환경 변수에만 저장되고 화면에는 노출되지 않습니다.

const NOTION_VERSION = "2022-06-28";

const env = (k, d = "") => (process.env[k] ?? d).toString().trim();

function cfg() {
  return {
    token: env("NOTION_TOKEN"),
    databaseId: extractId(env("DATABASE_ID")),
    accessKey: env("ACCESS_KEY"), // 보기 전용 링크 키
    reviewKey: env("REVIEW_KEY"), // 승인·수정 요청까지 가능한 링크 키 (비우면 검토 기능 꺼짐)
    dateProp: env("DATE_PROP", "게시일"),
    thumbProp: env("THUMB_PROP", "썸네일"),
    statusProp: env("STATUS_PROP", "상태"),
    captionProp: env("CAPTION_PROP", "캡션"),
    profileDbId: extractId(env("PROFILE_DB_ID")), // 프로필·하이라이트를 저장하는 노션 DB (선택)
    reviewProp: env("REVIEW_PROP", "피드백"), // 승인 결과를 기록할 속성 (상태 속성과 별도)
    platformProp: env("PLATFORM_PROP", "플랫폼"),
    platformValues: env("PLATFORM_VALUES") // 예: "Instagram" 또는 "IG,IG&TikTok" (비우면 전체)
      .split(",").map((s) => s.trim()).filter(Boolean),
    approvedValue: env("APPROVED_VALUE", "승인"),
    changesValue: env("CHANGES_VALUE", "수정 요청"),
    handle: env("IG_HANDLE", "@your.brand"),
    name: env("PROFILE_NAME", "Brand Name"),
    bio: env("PROFILE_BIO", ""),
    avatar: env("AVATAR_URL"),
    highlights: env("HIGHLIGHTS"), // 예: "Events|https://...jpg,BTS|https://...jpg"
    ratio: env("GRID_RATIO", "3/4"), // 인스타 프로필 그리드 비율 (정사각형은 1/1)
  };
}

function extractId(v) {
  const m = String(v || "").replace(/-/g, "").match(/[0-9a-f]{32}/i);
  return m ? m[0].toLowerCase() : "";
}

async function notion(path, c, body, method) {
  const res = await fetch(`https://api.notion.com/v1/${path}`, {
    method: method || (body ? "POST" : "GET"),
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

const isVideo = (u) => /\.(mp4|mov|m4v|webm)$/i.test(String(u).split("?")[0]);
const fileUrl = (f) => f?.file?.url || f?.external?.url || "";
const plain = (arr) => (arr || []).map((t) => t.plain_text).join("");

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
    const title = plain(pr[titleProp]?.title) || "제목 없음";
    let media = (pr[c.thumbProp]?.files || [])
      .map((f) => ({ url: fileUrl(f), video: isVideo(fileUrl(f) || f.name) }))
      .filter((m) => m.url);
    if (!media.length && p.cover) media = [{ url: fileUrl(p.cover), video: false }];
    const cap = pr[c.captionProp];
    const caption = cap?.type === "rich_text" ? plain(cap.rich_text) : cap?.type === "title" ? plain(cap.title) : "";
    const st = pr[c.statusProp];
    const fb = pr[c.reviewProp];
    const plat = pr[c.platformProp];
    const tags = plat?.multi_select ? plat.multi_select.map((o) => o.name) : plat?.select ? [plat.select.name] : [];
    return {
      id: p.id.replace(/-/g, ""),
      title,
      media,
      caption,
      status: st?.status?.name || st?.select?.name || "",
      statusColor: st?.status?.color || st?.select?.color || "default",
      feedback: fb?.status?.name || fb?.select?.name || "",
      feedbackColor: fb?.status?.color || fb?.select?.color || "default",
      date: pr[c.dateProp]?.date?.start || "",
      tags,
      url: p.url,
    };
  });
}

// ---------- 승인 / 수정 요청 ----------
async function review(c, input) {
  const pageId = extractId(input.pageId);
  const action = input.action;
  const note = String(input.note || "").trim().slice(0, 1500);
  const who = String(input.reviewer || "").trim().slice(0, 40);
  if (!pageId || !["approve", "changes"].includes(action)) throw new Error("잘못된 요청이에요.");
  if (action === "changes" && !note) throw new Error("수정할 내용을 적어주세요.");

  // 이 DB에 속한 게시물만 바꿀 수 있게 확인
  const page = await notion(`pages/${pageId}`, c);
  if (extractId(page.parent?.database_id) !== c.databaseId) throw new Error("이 캘린더의 게시물이 아니에요.");

  const db = await notion(`databases/${c.databaseId}`, c);
  const type = db.properties?.[c.reviewProp]?.type;
  if (type !== "status" && type !== "select") throw new Error(`노션에 '${c.reviewProp}' 속성(선택 또는 상태 유형)이 없어요.`);

  const value = action === "approve" ? c.approvedValue : c.changesValue;
  const updated = await notion(`pages/${pageId}`, c, { properties: { [c.reviewProp]: { [type]: { name: value } } } }, "PATCH");
  const fb = updated.properties?.[c.reviewProp];

  const label = action === "approve" ? "✅ 승인" : "✏️ 수정 요청";
  const text = `${label}${who ? ` · ${who}` : ""}${note ? `\n${note}` : ""}`;
  let commentError = "";
  try {
    await notion("comments", c, { parent: { page_id: pageId }, rich_text: [{ text: { content: text } }] });
  } catch (e) {
    commentError = e.message;
  }
  if (action === "changes" && commentError) {
    throw new Error(`${c.reviewProp}은 '${value}'로 바꿨지만 피드백 댓글을 남기지 못했어요. 노션 연결의 '댓글 삽입' 기능을 켜주세요.`);
  }
  return { ok: true, feedback: fb?.status?.name || fb?.select?.name || value, feedbackColor: fb?.status?.color || fb?.select?.color || "default" };
}

// ---------- 프로필 (노션 "위젯 프로필" DB) ----------
// 속성: 이름(제목) · 구분(선택: 프로필 / 하이라이트) · 사진(파일과 미디어) · 계정명(텍스트) · 소개(텍스트) · 순서(숫자)
const PF = { kind: "구분", photo: "사진", handle: "계정명", bio: "소개", order: "순서", profile: "프로필", highlight: "하이라이트" };

async function profileRows(c) {
  const db = await notion(`databases/${c.profileDbId}`, c);
  const props = db.properties || {};
  const titleProp = Object.keys(props).find((k) => props[k].type === "title");
  if (!props[PF.kind] || props[PF.kind].type !== "select") throw new Error(`위젯 프로필 DB에 '${PF.kind}' 속성(선택 유형)이 없어요.`);
  const body = { page_size: 50 };
  if (props[PF.order]?.type === "number") body.sorts = [{ property: PF.order, direction: "ascending" }];
  const r = await notion(`databases/${c.profileDbId}/query`, c, body);
  return { props, titleProp, rows: r.results };
}

async function loadProfile(c) {
  const { titleProp, rows } = await profileRows(c);
  const kindOf = (p) => p.properties?.[PF.kind]?.select?.name || "";
  const out = { highlights: [] };
  for (const p of rows) {
    const pr = p.properties || {};
    const photo = fileUrl((pr[PF.photo]?.files || [])[0]);
    if (kindOf(p) === PF.profile && !out.rowId) {
      out.rowId = p.id.replace(/-/g, "");
      out.name = plain(pr[titleProp]?.title);
      out.handle = plain(pr[PF.handle]?.rich_text);
      out.bio = plain(pr[PF.bio]?.rich_text);
      out.avatar = photo;
    } else if (kindOf(p) === PF.highlight && out.highlights.length < 5) {
      out.highlights.push({ id: p.id.replace(/-/g, ""), label: plain(pr[titleProp]?.title), url: photo });
    }
  }
  return out;
}

async function uploadImage(c, dataUrl, name) {
  const m = String(dataUrl).match(/^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/);
  if (!m) throw new Error("이미지 형식을 읽지 못했어요.");
  const buf = Buffer.from(m[2], "base64");
  if (buf.length > 3.5 * 1024 * 1024) throw new Error("이미지가 너무 커요. 더 작은 사진을 골라주세요.");
  const ext = m[1].split("/")[1].replace("jpeg", "jpg");
  const filename = `${name}.${ext}`;
  const fu = await notion("file_uploads", c, { mode: "single_part", filename, content_type: m[1] });
  const fd = new FormData();
  fd.append("file", new Blob([buf], { type: m[1] }), filename);
  const r = await fetch(`https://api.notion.com/v1/file_uploads/${fu.id}/send`, {
    method: "POST", headers: { Authorization: `Bearer ${c.token}`, "Notion-Version": NOTION_VERSION }, body: fd,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.message || `이미지 업로드 실패 (${r.status})`);
  return [{ type: "file_upload", file_upload: { id: fu.id }, name: filename }];
}

const rt = (v) => [{ text: { content: String(v || "").slice(0, 1900) } }];

async function saveProfile(c, input) {
  if (!c.profileDbId) throw new Error("PROFILE_DB_ID 환경 변수가 비어 있어요.");
  const { props, titleProp, rows } = await profileRows(c);
  const kindOf = (p) => p.properties?.[PF.kind]?.select?.name || "";
  const profileRow = rows.find((p) => kindOf(p) === PF.profile);
  const hlRows = new Map(rows.filter((p) => kindOf(p) === PF.highlight).map((p) => [p.id.replace(/-/g, ""), p]));
  const has = (k, t) => props[k]?.type === t;

  // 프로필
  const P = {
    [titleProp]: { title: rt(String(input.name || "").slice(0, 60)) },
    [PF.kind]: { select: { name: PF.profile } },
  };
  if (has(PF.handle, "rich_text")) P[PF.handle] = { rich_text: rt(String(input.handle || "").slice(0, 40)) };
  if (has(PF.bio, "rich_text")) P[PF.bio] = { rich_text: rt(String(input.bio || "").slice(0, 300)) };
  if (has(PF.photo, "files")) {
    if (input.avatar) P[PF.photo] = { files: await uploadImage(c, input.avatar, "profile") };
    else if (input.removeAvatar) P[PF.photo] = { files: [] };
  }
  if (profileRow) await notion(`pages/${profileRow.id}`, c, { properties: P }, "PATCH");
  else await notion("pages", c, { parent: { database_id: c.profileDbId }, properties: P });

  // 하이라이트 (최대 5개)
  const list = Array.isArray(input.highlights) ? input.highlights.slice(0, 5) : [];
  const keep = new Set();
  for (let i = 0; i < list.length; i++) {
    const h = list[i];
    const id = extractId(h.id);
    if (id && !hlRows.has(id)) throw new Error("이 프로필 DB의 하이라이트가 아니에요.");
    const H = {
      [titleProp]: { title: rt(String(h.label || "").slice(0, 30)) },
      [PF.kind]: { select: { name: PF.highlight } },
    };
    if (has(PF.order, "number")) H[PF.order] = { number: i + 1 };
    if (has(PF.photo, "files") && h.image) H[PF.photo] = { files: await uploadImage(c, h.image, `highlight-${i + 1}`) };
    if (id) { keep.add(id); await notion(`pages/${id}`, c, { properties: H }, "PATCH"); }
    else await notion("pages", c, { parent: { database_id: c.profileDbId }, properties: H });
  }
  for (const [id] of hlRows) if (!keep.has(id)) await notion(`pages/${id}`, c, { archived: true }, "PATCH");
  return { ok: true };
}

// ---------- 화면 ----------
const esc = (s) =>
  String(s).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));

const DOT = {
  default: "#9b9a97", gray: "#9b9a97", brown: "#a27763", orange: "#d9730d", yellow: "#cb912f",
  green: "#448361", blue: "#337ea9", purple: "#9065b0", pink: "#c14c8a", red: "#d44c47",
};

function markHtml(c, p) {
  if (p.feedback === c.approvedValue) return `<span class="mark ok" title="${esc(p.feedback)}">✓</span>`;
  if (p.feedback === c.changesValue) return `<span class="mark ch" title="${esc(p.feedback)}">✎</span>`;
  return "";
}

function render(c, posts, error, mode, key) {
  const hl = c.hlList || c.highlights
    .split(",").map((s) => s.trim()).filter(Boolean)
    .map((s) => { const [label, url] = s.split("|"); return { label: label || "", url: url || "" }; });

  const ICON_CAROUSEL = `<svg viewBox="0 0 24 24"><path d="M7 3h11a3 3 0 0 1 3 3v11h-2V6a1 1 0 0 0-1-1H7z"/><rect x="3" y="7" width="14" height="14" rx="2"/></svg>`;
  const ICON_REEL = `<svg viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5z"/></svg>`;

  const tiles = posts.map((p, i) => {
    const m = p.media[0];
    const thumb = !m ? `<div class="noimg">${esc(p.title)}</div>`
      : m.video ? `<video src="${esc(m.url)}#t=0.1" muted playsinline preload="metadata"></video>`
      : `<img src="${esc(m.url)}" alt="" loading="lazy">`;
    const icon = p.media.length > 1 ? ICON_CAROUSEL : m?.video ? ICON_REEL : "";
    return `
      <button class="tile" data-i="${i}" title="${esc(p.title)}">
        ${thumb}
        ${icon ? `<span class="kind">${icon}</span>` : ""}
        ${p.status ? `<span class="dot" style="background:${DOT[p.statusColor] || DOT.default}"></span>` : ""}
        ${markHtml(c, p)}
        <div class="hover"><b>${esc(p.title)}</b><span>${fmtDate(p.date)}${p.status ? " · " + esc(p.status) : ""}${p.feedback ? " · " + esc(p.feedback) : ""}</span></div>
      </button>`;
  }).join("");

  const data = JSON.stringify(posts).replace(/</g, "\\u003c");
  const conf = JSON.stringify({ mode, key, handle: c.handle, avatar: c.avatar, approved: c.approvedValue, changes: c.changesValue, statusLabel: c.statusProp, reviewLabel: c.reviewProp, dot: DOT,
    canEdit: mode === "review" && !!c.profileDbId, profileError: c.profileError || "",
    profile: { handle: c.handle, name: c.name, bio: c.bio.replace(/\\n/g, "\n"), avatar: c.avatar, highlights: c.hlList || [] } }).replace(/</g, "\\u003c");

  return `<!doctype html>
<html lang="ko"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>IG Feed Preview</title>
<style>
  :root{--bg:#ffffff;--fg:#191919;--muted:#787774;--line:#e9e9e7;--tile:#f1f1ef;--btn:#f1f1ef;--card:#ffffff;--accent:#2383e2;--ok:#448361}
  @media (prefers-color-scheme:dark){:root{--bg:#191919;--fg:#e8e8e6;--muted:#9b9b98;--line:#2f2f2f;--tile:#252525;--btn:#2a2a2a;--card:#202020;--accent:#529cca;--ok:#4dab9a}}
  *{box-sizing:border-box}
  body{margin:0;background:var(--bg);color:var(--fg);font:13px/1.45 -apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Pretendard","Noto Sans KR",sans-serif}
  button{font-family:inherit}
  .wrap{max-width:480px;margin:0 auto;padding:14px 12px 20px}
  .top{display:flex;align-items:center;justify-content:space-between;margin-bottom:12px}
  .handle{font-weight:700;font-size:14px}
  .pill{border:0;background:var(--btn);color:var(--fg);font-size:11px;font-weight:600;line-height:1;letter-spacing:.06em;padding:7px 10px;border-radius:999px;cursor:pointer}
  .pill:hover{filter:brightness(.95)}
  .mode{font-size:10px;font-weight:600;color:var(--accent);margin-right:6px;letter-spacing:.04em}
  .profile{display:flex;gap:14px;align-items:center;margin-bottom:14px}
  .avatar{width:64px;height:64px;border-radius:50%;object-fit:cover;background:var(--tile);flex:none}
  .name{font-weight:700}
  .bio{white-space:pre-line;font-size:12px}
  .hls{display:flex;gap:14px;overflow-x:auto;margin-bottom:12px;padding-bottom:2px}
  .hl{text-align:center;width:56px;flex:none}
  .hl img,.hl div{width:52px;height:52px;border-radius:50%;object-fit:cover;border:2px solid var(--line);background:var(--tile);display:block;margin:0 auto 4px}
  .hl span{font-size:10px;color:var(--muted);display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .tab{border-top:1px solid var(--line);display:flex;justify-content:center;padding:8px 0 6px}
  .tab svg{width:16px;height:16px;fill:var(--fg)}
  .grid{display:grid;grid-template-columns:repeat(3,1fr);gap:2px}
  .tile{position:relative;aspect-ratio:${esc(c.ratio)};background:var(--tile);overflow:hidden;display:block;border:0;padding:0;cursor:pointer;color:inherit}
  .tile img,.tile video{width:100%;height:100%;object-fit:cover;display:block}
  .noimg{display:flex;align-items:center;justify-content:center;height:100%;padding:8px;text-align:center;font-size:11px;color:var(--muted)}
  .dot{position:absolute;top:6px;left:6px;width:8px;height:8px;border-radius:50%;box-shadow:0 0 0 2px rgba(255,255,255,.85)}
  .mark{position:absolute;left:5px;bottom:5px;width:18px;height:18px;border-radius:50%;color:#fff;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;box-shadow:0 0 0 2px rgba(255,255,255,.9)}
  .mark.ok{background:#448361}.mark.ch{background:#d44c47}
  .kind{position:absolute;top:5px;right:5px;width:16px;height:16px}
  .kind svg{width:16px;height:16px;fill:#fff;filter:drop-shadow(0 0 2px rgba(0,0,0,.5))}
  .hover{position:absolute;inset:0;background:rgba(0,0,0,.55);color:#fff;opacity:0;transition:opacity .15s;display:flex;flex-direction:column;justify-content:flex-end;padding:8px;font-size:11px;text-align:left}
  .hover b{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;margin-bottom:2px}
  .tile:hover .hover{opacity:1}
  .msg{padding:24px 8px;text-align:center;color:var(--muted)}
  .err{color:#d44c47}

  /* 게시물 상세 */
  .ov{position:fixed;inset:0;background:rgba(0,0,0,.6);display:none;align-items:center;justify-content:center;padding:16px;z-index:10}
  .ov.on{display:flex}
  .post{background:var(--card);color:var(--fg);width:100%;max-width:min(400px,calc((100vh - 300px) * 0.8));min-width:min(300px,100%);max-height:calc(100vh - 32px);border-radius:12px;overflow:hidden;display:flex;flex-direction:column;box-shadow:0 10px 40px rgba(0,0,0,.35)}
  .ph{display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid var(--line);flex:none}
  .ph .av{width:28px;height:28px;border-radius:50%;background:var(--tile);object-fit:cover}
  .ph b{flex:1;font-size:13px}
  .x{border:0;background:none;color:var(--fg);font-size:20px;line-height:1;cursor:pointer;padding:2px 6px}
  .scroll{overflow-y:auto}
  .media{position:relative;aspect-ratio:${esc(c.ratio)};background:#000;overflow:hidden}
  .track{display:flex;height:100%;transition:transform .25s ease}
  .slide{flex:0 0 100%;height:100%}
  .slide img,.slide video{width:100%;height:100%;object-fit:cover;display:block}
  .slide .noimg{background:var(--tile)}
  .nav{position:absolute;top:50%;transform:translateY(-50%);width:28px;height:28px;border-radius:50%;border:0;background:rgba(255,255,255,.85);color:#111;font-size:16px;cursor:pointer;display:none}
  .nav.prev{left:8px}.nav.next{right:8px}
  .count{position:absolute;top:8px;right:8px;background:rgba(0,0,0,.6);color:#fff;font-size:11px;padding:3px 8px;border-radius:999px;display:none}
  .dots{display:flex;justify-content:center;gap:4px;padding:8px 0 0}
  .dots i{width:6px;height:6px;border-radius:50%;background:var(--line)}
  .dots i.on{background:var(--accent)}
  .acts{display:flex;gap:14px;padding:8px 12px 4px}
  .acts svg{width:22px;height:22px;fill:none;stroke:var(--fg);stroke-width:1.8;stroke-linejoin:round}
  .acts .sp{flex:1}
  .cap{padding:4px 12px 0;white-space:pre-wrap;word-break:break-word}
  .cap b{margin-right:6px}
  .cap .empty{color:var(--muted)}
  .meta{padding:8px 12px 12px;display:flex;flex-wrap:wrap;gap:6px;align-items:center;color:var(--muted);font-size:12px}
  .tag{background:var(--btn);color:var(--fg);border-radius:4px;padding:2px 7px;font-size:11px}
  .badge{display:inline-flex;align-items:center;gap:5px;border-radius:4px;padding:2px 7px;font-size:11px;background:var(--btn)}
  .badge i{width:7px;height:7px;border-radius:50%}
  .nl{margin-left:auto;color:var(--muted);font-size:11px;text-decoration:none}
  .nl:hover{color:var(--fg)}
  .rv{border-top:1px solid var(--line);padding:10px 12px 12px;flex:none;background:var(--card)}
  .who{width:100%;border:1px solid var(--line);background:var(--bg);color:var(--fg);border-radius:6px;padding:7px 9px;font:inherit;font-size:12px;margin-bottom:8px}
  .btns{display:flex;gap:8px}
  .btns button{flex:1;border-radius:8px;padding:9px 10px;font-size:13px;font-weight:600;cursor:pointer;border:1px solid var(--line);background:var(--bg);color:var(--fg)}
  .btns .ap{background:var(--accent);border-color:var(--accent);color:#fff}
  .btns .ap.done{background:var(--ok);border-color:var(--ok)}
  .btns button:disabled{opacity:.6;cursor:default}
  .fb{display:none}
  .fb.on{display:block}
  .fb p{margin:0 0 6px;font-weight:600;font-size:12px}
  .fb textarea{width:100%;min-height:72px;border:1px solid var(--line);background:var(--bg);color:var(--fg);border-radius:6px;padding:8px 9px;font:inherit;font-size:13px;resize:vertical;margin-bottom:8px}
  .toast{position:fixed;left:50%;top:20px;transform:translateX(-50%);background:#191919;color:#fff;padding:9px 14px;border-radius:8px;font-size:12px;opacity:0;transition:opacity .2s;pointer-events:none;z-index:20;max-width:90vw}
  .toast.on{opacity:1}
  /* 프로필 편집 */
  .pe{background:var(--card);color:var(--fg);width:100%;max-width:400px;max-height:calc(100vh - 32px);border-radius:12px;overflow:hidden;display:flex;flex-direction:column;box-shadow:0 10px 40px rgba(0,0,0,.35)}
  .pe .body{padding:14px 16px;overflow-y:auto}
  .pe h3{margin:0;font-size:14px;flex:1}
  .pe label{display:block;font-size:11px;font-weight:700;color:var(--muted);letter-spacing:.04em;margin:14px 0 6px}
  .pe input[type=text],.pe textarea{width:100%;border:1px solid var(--line);background:var(--bg);color:var(--fg);border-radius:6px;padding:7px 9px;font:inherit;font-size:13px}
  .pe textarea{min-height:60px;resize:vertical}
  .pe .row{display:flex;gap:10px;align-items:center}
  .pe .circ{width:48px;height:48px;border-radius:50%;background:var(--tile);border:2px solid var(--line);object-fit:cover;flex:none;display:block}
  .pe .sm{border:1px solid var(--line);background:var(--bg);color:var(--fg);border-radius:6px;padding:6px 9px;font-size:11px;font-weight:600;cursor:pointer;flex:none}
  .pe .hlrow{margin-bottom:8px}
  .pe .hlrow input{flex:1;min-width:0}
  .pe .note{font-size:11px;color:var(--muted);margin-top:4px}
  .pe .foot{border-top:1px solid var(--line);padding:10px 16px 12px;flex:none}
  .pe .perr{color:#d44c47;font-size:12px;margin-top:8px}
</style></head>
<body><div class="wrap">
  <div class="top"><span class="handle">${esc(c.handle)}</span>
    <span>${mode === "review" ? `<span class="mode">검토 모드</span>` : ""}${mode === "review" && c.profileDbId ? `<button class="pill" id="editBtn">✏️ 프로필</button> ` : ""}<button class="pill" onclick="this.textContent='LOADING…';location.reload()">↻ REFRESH</button></span></div>
  <div class="profile">
    ${c.avatar ? `<img class="avatar" src="${esc(c.avatar)}" alt="">` : `<div class="avatar"></div>`}
    <div><div class="name">${esc(c.name)}</div><div class="bio">${esc(c.bio.replace(/\\n/g, "\n"))}</div></div>
  </div>
  ${hl.length ? `<div class="hls">${hl.map((h) => `<div class="hl">${h.url ? `<img src="${esc(h.url)}" alt="">` : `<div></div>`}<span>${esc(h.label)}</span></div>`).join("")}</div>` : ""}
  <div class="tab"><svg viewBox="0 0 24 24"><path d="M3 3h5v5H3zm6.5 0h5v5h-5zM16 3h5v5h-5zM3 9.5h5v5H3zm6.5 0h5v5h-5zm6.5 0h5v5h-5zM3 16h5v5H3zm6.5 0h5v5h-5zM16 16h5v5h-5z"/></svg></div>
  ${error ? `<div class="msg err">${esc(error)}</div>` : posts.length ? `<div class="grid">${tiles}</div>` : `<div class="msg">아직 게시물이 없어요.</div>`}
</div>

<div class="ov" id="ov">
  <div class="post" role="dialog" aria-modal="true">
    <div class="ph">${c.avatar ? `<img class="av" src="${esc(c.avatar)}" alt="">` : `<span class="av"></span>`}<b>${esc(c.handle)}</b><button class="x" id="x" aria-label="닫기">×</button></div>
    <div class="scroll">
      <div class="media"><div class="track" id="track"></div>
        <button class="nav prev" id="prev" aria-label="이전">‹</button><button class="nav next" id="next" aria-label="다음">›</button>
        <span class="count" id="count"></span></div>
      <div class="dots" id="dots"></div>
      <div class="acts">
        <svg viewBox="0 0 24 24"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/></svg>
        <svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-3.2-6.4A8 8 0 0 1 20 12zm0 0l1 7-5.5-2.5"/></svg>
        <svg viewBox="0 0 24 24"><path d="M21 4L3 11l7 2 2 7z"/></svg>
        <span class="sp"></span>
        <svg viewBox="0 0 24 24"><path d="M6 3h12v18l-6-4-6 4z"/></svg>
      </div>
      <div class="cap" id="cap"></div>
      <div class="meta" id="meta"></div>
    </div>
    <div class="rv" id="rv" hidden>
      <input class="who" id="who" placeholder="검토자 이름 (선택)" maxlength="40">
      <div class="fb" id="fb"><p>무엇을 바꿀까요?</p><textarea id="note" placeholder="예: 두 번째 사진을 다른 컷으로 바꾸고, 캡션을 더 짧게 해주세요"></textarea>
        <div class="btns"><button id="cancel">취소</button><button class="ap" id="send">보내기</button></div></div>
      <div class="btns" id="main"><button id="req">✎ 수정 요청</button><button class="ap" id="ok">✓ 승인</button></div>
    </div>
  </div>
</div>
<div class="ov" id="peov">
  <div class="pe" role="dialog" aria-modal="true">
    <div class="ph"><h3>프로필 편집</h3><button class="x" id="pex" aria-label="닫기">×</button></div>
    <div class="body">
      <p class="note" style="margin:0">저장하면 노션 '위젯 프로필' DB에 기록되고, 이 위젯을 보는 모든 사람에게 같은 프로필이 보여요.</p>
      <label>프로필 사진</label>
      <div class="row"><img class="circ" id="peAv" alt=""><button class="sm" id="peAvPick">사진 선택</button><button class="sm" id="peAvDel">삭제</button></div>
      <label>계정명</label><input type="text" id="peHandle" maxlength="40" placeholder="@my.brand">
      <label>이름</label><input type="text" id="peName" maxlength="60" placeholder="My Brand">
      <label>소개글</label><textarea id="peBio" maxlength="300" placeholder="줄바꿈도 그대로 보여요"></textarea>
      <label>하이라이트 (최대 5개)</label>
      <div id="peHls"></div>
      <button class="sm" id="peAdd">+ 하이라이트 추가</button>
      <p class="note">보여주기용이라 눌러도 열리지 않아요. 정사각형 사진이 잘 어울려요.</p>
      <div class="perr" id="peErr"></div>
    </div>
    <div class="foot"><div class="btns"><button id="peCancel">취소</button><button class="ap" id="peSave">저장</button></div></div>
  </div>
</div>
<input type="file" id="peFile" accept="image/*" hidden>
<div class="toast" id="toast"></div>

<script>
const POSTS = ${data};
const C = ${conf};
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
const fmt = (d) => d ? d.slice(0,10).replace(/-/g,".") : "날짜 없음";
let cur = -1, slide = 0;

function toast(t){ const el=$("toast"); el.textContent=t; el.classList.add("on"); clearTimeout(el._t); el._t=setTimeout(()=>el.classList.remove("on"),2600); }

function open(i){
  cur=i; slide=0; const p=POSTS[i];
  $("track").innerHTML = (p.media.length ? p.media : [null]).map(m => '<div class="slide">' + (!m ? '<div class="noimg">'+esc(p.title)+'</div>'
    : m.video ? '<video src="'+esc(m.url)+'" controls playsinline></video>' : '<img src="'+esc(m.url)+'" alt="">') + '</div>').join("");
  const n = Math.max(p.media.length,1);
  $("dots").innerHTML = n>1 ? Array.from({length:n},(_,k)=>'<i'+(k===0?' class="on"':'')+'></i>').join("") : "";
  ["prev","next","count"].forEach(id => $(id).style.display = n>1 ? "block" : "none");
  $("cap").innerHTML = '<b>'+esc(C.handle)+'</b>' + (p.caption ? esc(p.caption) : '<span class="empty">'+esc(p.title)+' · 캡션이 아직 없어요</span>');
  renderMeta();
  if (C.mode === "review") {
    $("rv").hidden = false; $("fb").classList.remove("on"); $("main").style.display="flex"; $("note").value="";
    try { $("who").value = localStorage.getItem("reviewer") || ""; } catch(e) {}
    setApproved(p.feedback === C.approved);
  }
  go(0); $("ov").classList.add("on");
}
function renderMeta(){
  const p=POSTS[cur];
  $("meta").innerHTML = '<span>'+fmt(p.date)+'</span>'
    + (p.status ? '<span class="badge" title="'+esc(C.statusLabel)+'"><i style="background:'+(C.dot[p.statusColor]||C.dot.default)+'"></i>'+esc(p.status)+'</span>' : '')
    + (p.feedback ? '<span class="badge" title="'+esc(C.reviewLabel)+'"><i style="background:'+(C.dot[p.feedbackColor]||C.dot.default)+'"></i>'+esc(C.reviewLabel)+': '+esc(p.feedback)+'</span>' : '')
    + p.tags.map(t => '<span class="tag">'+esc(t)+'</span>').join("")
    + '<a class="nl" href="'+esc(p.url)+'" target="_blank" rel="noopener">노션에서 열기 ↗</a>';
}
function setApproved(done){ const b=$("ok"); b.classList.toggle("done",done); b.textContent = done ? "✓ 승인됨" : "✓ 승인"; b.disabled = done; }
function go(k){
  const n = Math.max(POSTS[cur].media.length,1); slide = Math.max(0, Math.min(n-1, k));
  $("track").style.transform = "translateX(" + (-100*slide) + "%)";
  $("count").textContent = (slide+1) + "/" + n;
  [...$("dots").children].forEach((d,j)=>d.classList.toggle("on", j===slide));
  document.querySelectorAll("#track video").forEach(v=>v.pause());
}
function close(){ $("ov").classList.remove("on"); document.querySelectorAll("#track video").forEach(v=>v.pause()); cur=-1; }

async function send(action){
  const p = POSTS[cur], note = $("note").value.trim(), reviewer = $("who").value.trim();
  if (action === "changes" && !note) { $("note").focus(); return toast("수정할 내용을 적어주세요"); }
  try { localStorage.setItem("reviewer", reviewer); } catch(e) {}
  const btns = document.querySelectorAll(".rv button"); btns.forEach(b=>b.disabled=true);
  try {
    const r = await fetch(location.pathname + "?key=" + encodeURIComponent(C.key), {
      method:"POST", headers:{"Content-Type":"application/json"},
      body: JSON.stringify({ pageId:p.id, action, note, reviewer }) });
    const j = await r.json().catch(()=>({}));
    if (!r.ok || !j.ok) throw new Error(j.error || "저장하지 못했어요");
    p.feedback = j.feedback; p.feedbackColor = j.feedbackColor;
    const tile = document.querySelector('.tile[data-i="'+cur+'"]');
    let mk = tile.querySelector(".mark");
    if (!mk) { mk = document.createElement("span"); tile.appendChild(mk); }
    const ok = p.feedback === C.approved;
    mk.className = "mark " + (ok ? "ok" : "ch"); mk.textContent = ok ? "✓" : "✎"; mk.title = p.feedback;
    renderMeta(); $("fb").classList.remove("on"); $("main").style.display="flex"; $("note").value="";
    toast(action === "approve" ? "승인했어요. 노션에 반영됐어요" : "수정 요청을 노션에 남겼어요");
  } catch(e) { toast(e.message); }
  btns.forEach(b=>b.disabled=false); setApproved(p.feedback === C.approved);
}

document.querySelectorAll(".tile").forEach(t => t.addEventListener("click", () => open(+t.dataset.i)));
$("x").onclick = close;
$("ov").addEventListener("click", e => { if (e.target.id === "ov") close(); });
$("prev").onclick = () => go(slide-1); $("next").onclick = () => go(slide+1);
document.addEventListener("keydown", e => {
  if (cur < 0) return;
  if (e.key === "Escape") close();
  if (e.target.tagName === "TEXTAREA" || e.target.tagName === "INPUT") return;
  if (e.key === "ArrowLeft") go(slide-1); if (e.key === "ArrowRight") go(slide+1);
});
let sx = null;
$("track").addEventListener("touchstart", e => sx = e.touches[0].clientX, {passive:true});
$("track").addEventListener("touchend", e => { if (sx===null) return; const dx = e.changedTouches[0].clientX - sx; if (Math.abs(dx) > 40) go(slide + (dx<0?1:-1)); sx = null; });
// ---------- 프로필 편집 ----------
if (C.canEdit) {
  const E = { avatar: null, removeAvatar: false, hls: [] };
  const blank = "data:image/gif;base64,R0lGODlhAQABAAAAACw=";
  let pickFor = null;
  const resize = (file, max) => new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => { const s = Math.min(1, max / Math.max(img.width, img.height)); const cv = document.createElement("canvas");
      cv.width = Math.round(img.width * s); cv.height = Math.round(img.height * s); cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
      res(cv.toDataURL("image/jpeg", 0.85)); URL.revokeObjectURL(img.src); };
    img.onerror = () => rej(new Error("사진을 읽지 못했어요")); img.src = URL.createObjectURL(file); });
  function drawHls(){
    $("peHls").innerHTML = E.hls.map((h, i) => '<div class="row hlrow"><img class="circ" src="'+esc(h.data || h.url || blank)+'" alt="">'
      + '<input type="text" maxlength="30" data-i="'+i+'" value="'+esc(h.label)+'" placeholder="이름">'
      + '<button class="sm" data-pick="'+i+'">사진</button><button class="sm" data-del="'+i+'">삭제</button></div>').join("");
    $("peAdd").style.display = E.hls.length >= 5 ? "none" : "inline-block";
    $("peHls").querySelectorAll("input").forEach(el => el.oninput = () => E.hls[+el.dataset.i].label = el.value);
    $("peHls").querySelectorAll("[data-pick]").forEach(b => b.onclick = () => { pickFor = +b.dataset.pick; $("peFile").click(); });
    $("peHls").querySelectorAll("[data-del]").forEach(b => b.onclick = () => { E.hls.splice(+b.dataset.del, 1); drawHls(); });
  }
  function openEdit(){
    const p = C.profile; E.avatar = null; E.removeAvatar = false;
    E.hls = (p.highlights || []).map(h => ({ id: h.id || "", label: h.label || "", url: h.url || "", data: null }));
    $("peAv").src = p.avatar || blank; $("peHandle").value = p.handle || ""; $("peName").value = p.name || ""; $("peBio").value = p.bio || "";
    $("peErr").textContent = C.profileError ? "프로필 DB를 읽지 못했어요: " + C.profileError : "";
    drawHls(); $("peov").classList.add("on");
  }
  $("editBtn").onclick = openEdit;
  $("pex").onclick = $("peCancel").onclick = () => $("peov").classList.remove("on");
  $("peAvPick").onclick = () => { pickFor = "avatar"; $("peFile").click(); };
  $("peAvDel").onclick = () => { E.avatar = null; E.removeAvatar = true; $("peAv").src = blank; };
  $("peAdd").onclick = () => { if (E.hls.length < 5) { E.hls.push({ id: "", label: "", url: "", data: null }); drawHls(); } };
  $("peFile").onchange = async (ev) => {
    const f = ev.target.files[0]; ev.target.value = ""; if (!f) return;
    try { const d = await resize(f, pickFor === "avatar" ? 400 : 320);
      if (pickFor === "avatar") { E.avatar = d; E.removeAvatar = false; $("peAv").src = d; } else if (E.hls[pickFor]) { E.hls[pickFor].data = d; drawHls(); }
    } catch (e) { toast(e.message); }
  };
  $("peSave").onclick = async () => {
    const btn = $("peSave"); btn.disabled = true; btn.textContent = "저장 중…"; $("peErr").textContent = "";
    let h = $("peHandle").value.trim(); if (h && !h.startsWith("@")) h = "@" + h;
    const payload = { action: "profile", handle: h, name: $("peName").value.trim(), bio: $("peBio").value,
      avatar: E.avatar, removeAvatar: E.removeAvatar,
      highlights: E.hls.filter(x => x.label.trim() || x.data || x.url).map(x => ({ id: x.id, label: x.label.trim(), image: x.data })) };
    try {
      const r = await fetch(location.pathname + "?key=" + encodeURIComponent(C.key), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) throw new Error(j.error || "저장하지 못했어요");
      toast("저장했어요. 새로고침할게요"); setTimeout(() => location.reload(), 700);
    } catch (e) { $("peErr").textContent = e.message; btn.disabled = false; btn.textContent = "저장"; }
  };
}

if (C.mode === "review") {
  $("ok").onclick = () => send("approve");
  $("req").onclick = () => { $("main").style.display="none"; $("fb").classList.add("on"); $("note").focus(); };
  $("cancel").onclick = () => { $("fb").classList.remove("on"); $("main").style.display="flex"; };
  $("send").onclick = () => send("changes");
}
</script>
</body></html>`;
}

function fmtDate(d) {
  if (!d) return "날짜 없음";
  const [y, m, day] = d.slice(0, 10).split("-");
  return `${y}.${m}.${day}`;
}

function hint(msg) {
  const m = String(msg);
  if (/token is invalid|unauthorized/i.test(m))
    return " → NOTION_TOKEN 값을 다시 확인하고, 토큰을 재생성했다면 새 값을 넣은 뒤 Redeploy 해주세요.";
  if (/Could not find/i.test(m))
    return " → ① DB 원본에 연결을 붙였는지 ② DB가 휴지통에 있지 않은지 ③ DATABASE_ID가 원본 DB 링크인지 확인해주세요.";
  if (/is a page, not a database|not a database/i.test(m))
    return " → DATABASE_ID에 페이지 링크가 들어갔어요. 원본 DB를 전체 페이지로 열고 링크를 복사해주세요.";
  if (/insufficient permissions|not have access|restricted/i.test(m))
    return " → 노션 연결의 '콘텐츠 업데이트', '콘텐츠 삽입', '댓글 삽입' 기능을 켜주세요.";
  if (/위젯 프로필 DB/.test(m))
    return " → 위젯 프로필 DB에 '구분'(선택: 프로필 / 하이라이트), '사진'(파일과 미디어), '계정명'·'소개'(텍스트), '순서'(숫자) 속성을 만들어주세요.";
  if (/is not a valid|option/i.test(m))
    return " → 노션 '피드백' 속성에 '승인'과 '수정 요청' 옵션을 미리 만들어주세요. (선택 유형을 쓰면 자동으로 만들어져요)";
  return "";
}

async function readJson(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") return JSON.parse(req.body || "{}");
  const chunks = [];
  for await (const ch of req) chunks.push(ch);
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : {};
}

module.exports = async function handler(req, res) {
  const c = cfg();
  const url = new URL(req.url, "http://localhost");
  const key = url.searchParams.get("key") || "";
  const isReview = !!c.reviewKey && key === c.reviewKey;
  const isView = !!c.accessKey && key === c.accessKey;

  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");

  if (req.method === "POST") {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    if (!isReview) { res.statusCode = 403; return res.end(JSON.stringify({ ok: false, error: "승인 권한이 없는 링크예요." })); }
    try {
      const body = await readJson(req);
      const out = body.action === "profile" ? await saveProfile(c, body) : await review(c, body);
      return res.end(JSON.stringify(out));
    } catch (e) {
      res.statusCode = 400;
      return res.end(JSON.stringify({ ok: false, error: `${e.message}${hint(e.message)}` }));
    }
  }

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  if (!isReview && !isView) {
    res.statusCode = 403;
    return res.end("<!doctype html><meta charset=utf-8><p style='font-family:sans-serif;color:#888'>접근 권한이 없어요.</p>");
  }
  const mode = isReview ? "review" : "view";

  if (!c.token || !c.databaseId) {
    return res.end(render(c, [], "NOTION_TOKEN 또는 DATABASE_ID 환경 변수가 비어 있어요.", mode, key));
  }
  if (c.profileDbId) {
    try {
      const p = await loadProfile(c);
      if (p.name) c.name = p.name;
      if (p.handle) c.handle = p.handle.startsWith("@") ? p.handle : "@" + p.handle;
      if (p.bio !== undefined && p.rowId) c.bio = p.bio;
      if (p.avatar) c.avatar = p.avatar;
      if (p.rowId || p.highlights.length) c.hlList = p.highlights;
    } catch (e) { c.profileError = e.message; }
  }
  try {
    const posts = await loadPosts(c);
    res.end(render(c, posts, "", mode, key));
  } catch (e) {
    res.end(render(c, [], `노션에서 불러오지 못했어요: ${e.message}${hint(e.message)}`, mode, key));
  }
};

// 노션 OAuth로 토큰을 한 번 받아오는 설정용 페이지
// 1) /api/oauth?setup=SETUP_KEY  → 노션 로그인·DB 선택 화면으로 이동
// 2) 노션이 /api/oauth?code=...&state=... 로 돌려보내면 토큰을 받아 화면에 한 번 보여줌
// 받은 토큰을 Vercel의 NOTION_TOKEN에 넣고 Redeploy 하면 끝이에요.

const crypto = require("crypto");
const env = (k, d = "") => (process.env[k] ?? d).toString().trim();

function cfg(req) {
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  const proto = req.headers["x-forwarded-proto"] || "https";
  return {
    clientId: env("OAUTH_CLIENT_ID"),
    clientSecret: env("OAUTH_CLIENT_SECRET"),
    setupKey: env("SETUP_KEY"),
    redirectUri: env("OAUTH_REDIRECT_URI") || `${proto}://${host}/api/oauth`,
  };
}

const sign = (secret, v) => crypto.createHmac("sha256", secret).update(v).digest("hex").slice(0, 32);
const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));

function page(title, inner) {
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(title)}</title>
<style>
body{margin:0;background:#f7f6f3;color:#191919;font:15px/1.6 -apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Noto Sans KR",sans-serif}
.box{max-width:560px;margin:48px auto;background:#fff;border:1px solid #e9e9e7;border-radius:12px;padding:28px}
h1{font-size:20px;margin:0 0 12px}
code,textarea{font-family:ui-monospace,Menlo,monospace}
textarea{width:100%;box-sizing:border-box;height:84px;border:1px solid #e9e9e7;border-radius:8px;padding:10px;font-size:13px;resize:none}
button{margin-top:10px;border:0;background:#2383e2;color:#fff;border-radius:8px;padding:9px 14px;font-weight:600;cursor:pointer}
ol{padding-left:20px}.warn{color:#d44c47}.muted{color:#787774;font-size:13px}
</style></head><body><div class="box">${inner}</div></body></html>`;
}

module.exports = async function handler(req, res) {
  const c = cfg(req);
  const url = new URL(req.url, "http://localhost");
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  res.setHeader("Referrer-Policy", "no-referrer");

  if (!c.clientId || !c.clientSecret || !c.setupKey) {
    res.statusCode = 500;
    return res.end(page("설정 필요", `<h1>환경 변수가 비어 있어요</h1><p>Vercel에 <code>OAUTH_CLIENT_ID</code>, <code>OAUTH_CLIENT_SECRET</code>, <code>SETUP_KEY</code>를 넣고 Redeploy 해주세요.</p>`));
  }

  // 1단계: 노션 로그인 화면으로 보내기
  const setup = url.searchParams.get("setup");
  if (setup !== null) {
    if (setup !== c.setupKey) { res.statusCode = 403; return res.end(page("접근 불가", "<h1>접근 권한이 없어요</h1>")); }
    const nonce = crypto.randomBytes(12).toString("hex");
    const state = `${nonce}.${sign(c.clientSecret, nonce)}`;
    const auth = new URL("https://api.notion.com/v1/oauth/authorize");
    auth.searchParams.set("client_id", c.clientId);
    auth.searchParams.set("response_type", "code");
    auth.searchParams.set("owner", "user");
    auth.searchParams.set("redirect_uri", c.redirectUri);
    auth.searchParams.set("state", state);
    res.statusCode = 302;
    res.setHeader("Location", auth.toString());
    return res.end();
  }

  // 2단계: 노션에서 돌아왔을 때
  const err = url.searchParams.get("error");
  if (err) return res.end(page("취소됨", `<h1>연결이 완료되지 않았어요</h1><p>${esc(err)}</p><p class="muted">워크스페이스 설정으로 외부 연결 설치가 막혀 있을 수 있어요. 노션 관리자에게 확인해주세요.</p>`));

  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state") || "";
  const [nonce, mac] = state.split(".");
  if (!code || !nonce || mac !== sign(c.clientSecret, nonce)) {
    res.statusCode = 400;
    return res.end(page("잘못된 요청", "<h1>잘못된 요청이에요</h1><p>처음부터 다시 시작해주세요.</p>"));
  }

  try {
    const r = await fetch("https://api.notion.com/v1/oauth/token", {
      method: "POST",
      headers: {
        Authorization: "Basic " + Buffer.from(`${c.clientId}:${c.clientSecret}`).toString("base64"),
        "Content-Type": "application/json",
        "Notion-Version": "2022-06-28",
      },
      body: JSON.stringify({ grant_type: "authorization_code", code, redirect_uri: c.redirectUri }),
    });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error_description || j.message || j.error || `HTTP ${r.status}`);
    const refresh = j.refresh_token
      ? `<p class="muted">refresh_token도 함께 발급됐어요. 토큰이 만료되면 이 페이지로 다시 연결하면 돼요.</p>` : "";
    return res.end(page("연결 완료", `
      <h1>연결 완료 · ${esc(j.workspace_name || "")}</h1>
      <p>아래 토큰을 복사해서 Vercel의 <code>NOTION_TOKEN</code>에 넣고 Redeploy 해주세요.</p>
      <textarea id="t" readonly>${esc(j.access_token)}</textarea>
      <button onclick="navigator.clipboard.writeText(document.getElementById('t').value);this.textContent='복사됨'">토큰 복사</button>
      ${refresh}
      <ol>
        <li>Vercel → Settings → Environment Variables → <code>NOTION_TOKEN</code> Edit → 붙여넣기 (Type: Secret)</li>
        <li>Deployments → 맨 위 ··· → Redeploy</li>
        <li>이 창은 닫고, 토큰은 다른 곳에 저장하지 마세요</li>
      </ol>
      <p class="warn">이 토큰은 비밀번호예요. 캡처하거나 다른 사람에게 보내지 마세요.</p>`));
  } catch (e) {
    res.statusCode = 400;
    return res.end(page("오류", `<h1>토큰을 받지 못했어요</h1><p>${esc(e.message)}</p><p class="muted">리디렉션 URI가 노션 연결 설정과 정확히 같은지, OAuth 클라이언트 시크릿이 맞는지 확인해주세요.</p>`));
  }
};

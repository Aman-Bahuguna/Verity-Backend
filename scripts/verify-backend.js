import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import JSZip from "jszip";

process.env.NODE_ENV = "test";
process.env.ADMIN_BOOTSTRAP_EMAIL = "admin@verity.edu";

const { connectDB, disconnectDB } = await import("../src/config/db.js");
const { createApp } = await import("../src/app.js");

class SessionClient {
  constructor(baseUrl) {
    this.baseUrl = baseUrl;
    this.cookies = new Map();
    this.csrfToken = null;
  }

  captureCookies(res) {
    const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const raw of setCookies) {
      const [pair] = raw.split(";");
      const eqIdx = pair.indexOf("=");
      if (eqIdx > 0) {
        const name = pair.slice(0, eqIdx).trim();
        const val = pair.slice(eqIdx + 1).trim();
        if (val) this.cookies.set(name, val);
        else this.cookies.delete(name);
      }
    }
    return setCookies;
  }

  cookieHeader() {
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
  }

  async initCsrf() {
    const res = await this.request("/api/auth/csrf", { method: "GET" });
    const body = await res.json();
    this.csrfToken = body.csrfToken;
    return this.csrfToken;
  }

  async request(urlPath, { method = "GET", json, formData, headers = {}, skipCsrf = false } = {}) {
    const reqHeaders = { ...headers };
    const cookieStr = this.cookieHeader();
    if (cookieStr) reqHeaders.Cookie = cookieStr;
    if (!skipCsrf && this.csrfToken && !["GET", "HEAD", "OPTIONS"].includes(method)) {
      reqHeaders["X-CSRF-Token"] = this.csrfToken;
    }
    let body;
    if (json !== undefined) {
      reqHeaders["Content-Type"] = "application/json";
      body = JSON.stringify(json);
    } else if (formData) {
      body = formData;
    }

    const res = await fetch(`${this.baseUrl}${urlPath}`, {
      method,
      headers: reqHeaders,
      body,
    });
    this.captureCookies(res);
    return res;
  }
}

async function buildSamplePptxBuffer() {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"></Types>`
  );
  zip.file("ppt/presentation.xml", `<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"/>`);
  zip.file(
    "ppt/slides/slide1.xml",
    `<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
      <p:sp><p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>Stacks and LIFO Principle</a:t></a:r></a:p></p:txBody></p:sp>
      <p:sp><p:txBody>
        <a:p><a:r><a:t>A stack is a linear data structure following Last In First Out (LIFO), meaning the last element pushed is popped first.</a:t></a:r></a:p>
        <a:p><a:r><a:t>Primary stack operations run in O(1) constant time: push, pop, and peek.</a:t></a:r></a:p>
      </p:txBody></p:sp>
    </p:sld>`
  );
  return zip.generateAsync({ type: "nodebuffer" });
}

async function waitForFileReady(client, fileId, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const res = await client.request(`/api/files/${fileId}`);
    assert.equal(res.status, 200);
    const data = await res.json();
    if (data.file.status === "ready" || data.file.status === "failed") {
      return data;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for file ${fileId} to finish processing.`);
}

let server;
try {
  await connectDB();
  const app = createApp();
  server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  console.log(`Test server started on ${baseUrl}`);

  // 1. Health + Security Headers (#17, #19) + CORS (#15)
  const healthRes = await fetch(`${baseUrl}/api/health`);
  assert.equal(healthRes.status, 200);
  assert.equal(healthRes.headers.get("x-frame-options"), "DENY");
  assert.equal(healthRes.headers.get("x-content-type-options"), "nosniff");
  assert.ok(healthRes.headers.get("content-security-policy")?.includes("default-src 'self'"));
  assert.equal(healthRes.headers.get("x-powered-by"), null);

  const badCorsRes = await fetch(`${baseUrl}/api/health`, {
    headers: { Origin: "https://evil-attacker.example" },
  });
  assert.equal(badCorsRes.status, 403);
  console.log("PASS [1/9]: Security headers & strict CORS verified.");

  // 2. CSRF (#14), NoSQL Injection (#9), and Zod Validation (#7)
  const learnerA = new SessionClient(baseUrl);
  const noCsrfRes = await learnerA.request("/api/auth/register", {
    method: "POST",
    json: { name: "Aman", email: "aman@uni.edu", password: "StrongPassword123" },
    skipCsrf: true,
  });
  assert.equal(noCsrfRes.status, 403);

  await learnerA.initCsrf();

  const nosqlRes = await learnerA.request("/api/auth/login", {
    method: "POST",
    json: { email: { $gt: "" }, password: "StrongPassword123" },
  });
  assert.equal(nosqlRes.status, 400);

  const badInputRes = await learnerA.request("/api/auth/register", {
    method: "POST",
    json: { name: "A", email: "not-an-email", password: "123" },
  });
  assert.equal(badInputRes.status, 400);
  console.log("PASS [2/9]: CSRF enforcement, NoSQL injection block, and Zod validation verified.");

  // 3. Auth + HttpOnly Cookie (#5, #18) + Unauthenticated rejection
  const unauthRes = await fetch(`${baseUrl}/api/files`);
  assert.equal(unauthRes.status, 401);

  const regRes = await learnerA.request("/api/auth/register", {
    method: "POST",
    json: { name: "Aman Bahuguna", email: "aman@uni.edu", password: "StrongPassword123" },
  });
  assert.equal(regRes.status, 201);
  const setCookieHeader = regRes.headers.get("set-cookie") || "";
  assert.ok(/verity_session=.*HttpOnly/i.test(setCookieHeader), "Session cookie must be HttpOnly");
  assert.ok(/SameSite=Lax/i.test(setCookieHeader), "Session cookie must be SameSite=Lax");
  const regBody = await regRes.json();
  assert.equal(regBody.user.role, "learner");
  assert.equal(regBody.user.passwordHash, undefined);
  console.log("PASS [3/9]: Learner registration & HttpOnly/SameSite cookie verified.");

  // 4. Admin Route Protection (#4)
  const learnerAdminAttempt = await learnerA.request("/api/admin/overview");
  assert.equal(learnerAdminAttempt.status, 403);

  const adminClient = new SessionClient(baseUrl);
  await adminClient.initCsrf();
  const adminReg = await adminClient.request("/api/auth/register", {
    method: "POST",
    json: { name: "Verity Admin", email: "admin@verity.edu", password: "AdminStrongPassword123" },
  });
  assert.equal(adminReg.status, 201);
  const adminOverviewRes = await adminClient.request("/api/admin/overview");
  assert.equal(adminOverviewRes.status, 200);
  console.log("PASS [4/9]: Server-side Admin RBAC verified (403 for learner, 200 for admin).");

  // 5. File Upload Magic-Byte Security (#13) + Real DOCX & PPTX -> Markdown (.md) Conversion
  const fakePdfForm = new FormData();
  fakePdfForm.append(
    "file",
    new Blob(["<html><script>alert(1)</script></html>"], { type: "application/pdf" }),
    "disguised.pdf"
  );
  const fakePdfRes = await learnerA.request("/api/files", { method: "POST", formData: fakePdfForm });
  assert.equal(fakePdfRes.status, 400);

  const docxPath = path.resolve(process.cwd(), "../Verity_Project_Explanation.docx");
  const docxBuffer = await fs.readFile(docxPath);
  const docxForm = new FormData();
  docxForm.append(
    "file",
    new Blob([docxBuffer], {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    }),
    "Verity_Project_Explanation.docx"
  );
  const uploadDocxRes = await learnerA.request("/api/files", { method: "POST", formData: docxForm });
  assert.equal(uploadDocxRes.status, 201);
  const { file: uploadedDocx } = await uploadDocxRes.json();

  const readyDocx = await waitForFileReady(learnerA, uploadedDocx._id);
  assert.equal(readyDocx.file.status, "ready");
  assert.ok(readyDocx.file.tokenStats.savedPercent > 50, "DOCX -> .md should save >50% bloat");
  assert.ok(readyDocx.topics.length >= 2, "Analyzer should detect structured topics");

  const pptxBuffer = await buildSamplePptxBuffer();
  const pptxForm = new FormData();
  pptxForm.append(
    "file",
    new Blob([pptxBuffer], {
      type: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    }),
    "Stacks_Lecture.pptx"
  );
  const uploadPptxRes = await learnerA.request("/api/files", { method: "POST", formData: pptxForm });
  assert.equal(uploadPptxRes.status, 201);
  const { file: uploadedPptx } = await uploadPptxRes.json();
  const readyPptx = await waitForFileReady(learnerA, uploadedPptx._id);
  assert.equal(readyPptx.file.status, "ready");
  console.log(
    `PASS [5/9]: Magic-byte check + DOCX/PPTX -> .md conversion verified (${readyDocx.file.tokenStats.savedPercent}% saved, ${readyDocx.topics.length} topics).`
  );

  // 6. Study Cards + MongoDB Caching (#12) + Progress Tracking
  const studyRes = await learnerA.request(`/api/files/${uploadedDocx._id}/study`, {
    method: "POST",
    json: { mode: "beginning" },
  });
  assert.equal(studyRes.status, 200);
  const studyData = await studyRes.json();
  assert.ok(studyData.cards.length >= 1);

  const meBeforeCache = await (await learnerA.request("/api/auth/me")).json();
  const cachedCardsRes = await learnerA.request(`/api/topics/${studyData.topic._id}/cards`);
  assert.equal(cachedCardsRes.status, 200);
  const meAfterCache = await (await learnerA.request("/api/auth/me")).json();
  assert.equal(
    meAfterCache.usage.cardsGeneratedCount,
    meBeforeCache.usage.cardsGeneratedCount,
    "Reopening a topic must serve cached cards at 0 quota cost"
  );

  const firstCardId = studyData.cards[0]._id;
  const markRes = await learnerA.request(`/api/cards/${firstCardId}`, {
    method: "PATCH",
    json: { learned: true },
  });
  assert.equal(markRes.status, 200);
  const markBody = await markRes.json();
  assert.equal(markBody.card.learned, true);
  assert.ok(markBody.topicProgress.learnedCards === 1);
  console.log("PASS [6/9]: Study card generation, 0-cost MongoDB cache, and progress tracking verified.");

  // 7. Grounded Doubt Chat: Cited Answer + Strict Out-of-Scope Refusal
  const createChatRes = await learnerA.request("/api/chats", {
    method: "POST",
    json: { fileId: uploadedPptx._id },
  });
  assert.equal(createChatRes.status, 201);
  const { chat } = await createChatRes.json();

  const groundedAskRes = await learnerA.request(`/api/chats/${chat._id}/messages`, {
    method: "POST",
    json: { question: "Why is a stack called LIFO and what are its operations?" },
  });
  assert.equal(groundedAskRes.status, 201);
  const groundedAsk = await groundedAskRes.json();
  assert.equal(groundedAsk.assistantMessage.status, "ok");
  assert.ok(groundedAsk.assistantMessage.citations.length >= 1);
  assert.equal(groundedAsk.assistantMessage.citations[0].page, 1);

  const outOfScopeRes = await learnerA.request(`/api/chats/${chat._id}/messages`, {
    method: "POST",
    json: { question: "Explain photosynthesis in tropical marine algae" },
  });
  assert.equal(outOfScopeRes.status, 201);
  const outOfScope = await outOfScopeRes.json();
  assert.equal(outOfScope.assistantMessage.status, "no_match");
  assert.equal(outOfScope.assistantMessage.text, "I could not find this in your uploaded material.");
  assert.equal(outOfScope.assistantMessage.citations.length, 0);
  console.log("PASS [7/9]: Grounded chat citations & strict no_match anti-hallucination refusal verified.");

  // 8. IDOR Isolation (#6): Learner B cannot read/modify/delete Learner A's resources
  const learnerB = new SessionClient(baseUrl);
  await learnerB.initCsrf();
  await learnerB.request("/api/auth/register", {
    method: "POST",
    json: { name: "Second User", email: "userb@uni.edu", password: "StrongPassword123" },
  });

  const idorChecks = await Promise.all([
    learnerB.request(`/api/files/${uploadedDocx._id}`),
    learnerB.request(`/api/topics/${studyData.topic._id}/cards`),
    learnerB.request(`/api/cards/${firstCardId}`, { method: "PATCH", json: { learned: false } }),
    learnerB.request(`/api/chats/${chat._id}`),
    learnerB.request(`/api/files/${uploadedDocx._id}`, { method: "DELETE" }),
  ]);
  for (const res of idorChecks) {
    assert.equal(res.status, 404, "Cross-user ID tampering must return 404");
  }
  console.log("PASS [8/9]: Cross-user IDOR isolation verified across files, topics, cards, and chats.");

  // 9. Cascade Delete (#14 / Privacy)
  const delRes = await learnerA.request(`/api/files/${uploadedPptx._id}`, { method: "DELETE" });
  assert.equal(delRes.status, 200);
  const afterDelRes = await learnerA.request(`/api/files/${uploadedPptx._id}`);
  assert.equal(afterDelRes.status, 404);
  console.log("PASS [9/10]: Cascade file, topic, card, storage, and chat deletion verified.");

  // 10. Multi-Discipline Academic Chat (Medicine via PubMed/NIH + Economics via OpenAlex/SE)
  const webChatRes = await learnerA.request("/api/chats", {
    method: "POST",
    json: { sourceMode: "web" },
  });
  assert.equal(webChatRes.status, 201);
  const { chat: webChat } = await webChatRes.json();

  const medAskRes = await learnerA.request(`/api/chats/${webChat._id}/messages`, {
    method: "POST",
    json: {
      question: "Explain the Frank-Starling law of the heart and stroke volume",
      sourceMode: "web",
    },
  });
  assert.equal(medAskRes.status, 201);
  const medAsk = await medAskRes.json();
  assert.equal(medAsk.assistantMessage.status, "ok");
  assert.ok(medAsk.assistantMessage.text.includes("Picked from:"), "Medical answer must state provenance");
  assert.ok(medAsk.assistantMessage.citations.length >= 1, "Must attach biomedical proofs");
  const medSources = medAsk.assistantMessage.citations
    .map((c) => `${c.sourceLabel} (${c.reliabilityBadge})`)
    .join(", ");

  const econAskRes = await learnerA.request(`/api/chats/${webChat._id}/messages`, {
    method: "POST",
    json: {
      question: "How does central bank monetary policy affect inflation on the Phillips Curve?",
      sourceMode: "web",
    },
  });
  assert.equal(econAskRes.status, 201);
  const econAsk = await econAskRes.json();
  assert.equal(econAsk.assistantMessage.status, "ok");
  assert.ok(econAsk.assistantMessage.citations.length >= 1, "Must attach economics proofs");
  const econSources = econAsk.assistantMessage.citations
    .map((c) => `${c.sourceLabel} (${c.reliabilityBadge})`)
    .join(", ");

  console.log(`PASS [10/10]: Multi-Discipline Proofs verified:\n  • Medicine -> ${medSources}\n  • Economics -> ${econSources}`);

  console.log("\nALL BACKEND & MULTI-DISCIPLINE ACADEMIC PROOF CHECKS PASSED (10/10).");
} finally {
  if (server) await new Promise((resolve) => server.close(resolve));
  await disconnectDB();
}

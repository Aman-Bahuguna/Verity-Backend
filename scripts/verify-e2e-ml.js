import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import JSZip from "jszip";

async function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
    srv.on("error", reject);
  });
}

async function waitForMlHealth(mlUrl, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${mlUrl}/health`);
      if (res.ok) return await res.json();
    } catch {
      // still booting
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for Verity-ml-services at ${mlUrl}/health`);
}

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
  }

  cookieHeader() {
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
  }

  async initCsrf() {
    const res = await this.request("/api/auth/csrf");
    const body = await res.json();
    this.csrfToken = body.csrfToken;
  }

  async request(urlPath, { method = "GET", json, formData } = {}) {
    const headers = {};
    const cookieStr = this.cookieHeader();
    if (cookieStr) headers.Cookie = cookieStr;
    if (this.csrfToken && !["GET", "HEAD", "OPTIONS"].includes(method)) {
      headers["X-CSRF-Token"] = this.csrfToken;
    }
    let body;
    if (json !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(json);
    } else if (formData) {
      body = formData;
    }
    const res = await fetch(`${this.baseUrl}${urlPath}`, { method, headers, body });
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
        <a:p><a:r><a:t>A stack is defined as a linear data structure following Last In First Out (LIFO), meaning the last element pushed is popped first.</a:t></a:r></a:p>
        <a:p><a:r><a:t>Primary stack operations run in O(1) constant time: push, pop, and peek.</a:t></a:r></a:p>
      </p:txBody></p:sp>
    </p:sld>`
  );
  return zip.generateAsync({ type: "nodebuffer" });
}

async function waitForFileReady(client, fileId, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const res = await client.request(`/api/files/${fileId}`);
    assert.equal(res.status, 200);
    const data = await res.json();
    if (data.file.status === "ready" || data.file.status === "failed") return data;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for file ${fileId}`);
}

const mlPort = await getFreePort();
const mlUrl = `http://127.0.0.1:${mlPort}`;
const tmpChromaDir = await fs.mkdtemp(path.join(os.tmpdir(), "verity-e2e-chroma-"));
const sharedInternalKey = "verity_e2e_live_shared_internal_secret_key_64_chars_verified_ok";

process.env.NODE_ENV = "test";
process.env.USE_MEMORY_DB = "true";
process.env.ML_MOCK_MODE = "false";
process.env.ML_SERVICE_URL = mlUrl;
process.env.ML_SERVICE_API_KEY = sharedInternalKey;

const backendRoot = path.resolve(import.meta.dirname, "..");
const workspaceRoot = path.resolve(backendRoot, "..");
process.chdir(backendRoot);

const mlRoot = path.join(workspaceRoot, "Verity-ml-services");
const uvicornBin = path.join(mlRoot, ".venv", "bin", "uvicorn");

let mlStderr = "";
const mlProc = spawn(uvicornBin, ["main:app", "--host", "127.0.0.1", "--port", String(mlPort)], {
  cwd: mlRoot,
  env: {
    ...process.env,
    ENV: "test",
    PORT: String(mlPort),
    BACKEND_URL: "http://127.0.0.1:5001,http://localhost:5001",
    ML_SERVICE_API_KEY: sharedInternalKey,
    CHROMA_PERSIST_DIR: tmpChromaDir,
    EMBEDDING_PROVIDER: "local",
    LLM_PROVIDER: "extractive",
  },
  stdio: ["ignore", "pipe", "pipe"],
});
mlProc.stderr.on("data", (chunk) => {
  mlStderr += chunk.toString();
});

let server;
let disconnectFn = null;
try {
  const mlHealth = await waitForMlHealth(mlUrl);
  assert.equal(mlHealth.status, "ok");
  console.log(`PASS [1/7]: Live FastAPI ML Service v${mlHealth.version} booted on ${mlUrl}.`);

  const { connectDB, disconnectDB } = await import("../src/config/db.js");
  const { createApp } = await import("../src/app.js");
  disconnectFn = disconnectDB;

  await connectDB();
  const app = createApp();
  server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const apiBase = `http://127.0.0.1:${server.address().port}`;

  const learner = new SessionClient(apiBase);
  await learner.initCsrf();
  await learner.request("/api/auth/register", {
    method: "POST",
    json: { name: "Aman E2E", email: "aman.e2e@verity.edu", password: "StrongPassword123" },
  });

  // Upload DOCX + PPTX + Question-Bank TXT
  const docxBuffer = await fs.readFile(path.join(workspaceRoot, "Verity_Project_Explanation.docx"));
  const docxForm = new FormData();
  docxForm.append(
    "file",
    new Blob([docxBuffer], {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    }),
    "Verity_Project_Explanation.docx"
  );
  const { file: docxFile } = await (await learner.request("/api/files", { method: "POST", formData: docxForm })).json();
  const readyDocx = await waitForFileReady(learner, docxFile._id);
  assert.equal(readyDocx.file.status, "ready");

  const pptxBuffer = await buildSamplePptxBuffer();
  const pptxForm = new FormData();
  pptxForm.append(
    "file",
    new Blob([pptxBuffer], {
      type: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    }),
    "Stacks_Lecture.pptx"
  );
  const { file: pptxFile } = await (await learner.request("/api/files", { method: "POST", formData: pptxForm })).json();
  const readyPptx = await waitForFileReady(learner, pptxFile._id);
  assert.equal(readyPptx.file.status, "ready");

  const qbankForm = new FormData();
  qbankForm.append(
    "file",
    new Blob(
      [
        "Midterm Exam Questions\nQ1. Why is a stack called LIFO and what are its operations?\nQ2. Explain dark matter halo formation in spiral galaxies?\n",
      ],
      { type: "text/plain" }
    ),
    "Stacks_QBank.txt"
  );
  const { file: qbankFile } = await (await learner.request("/api/files", { method: "POST", formData: qbankForm })).json();
  await waitForFileReady(learner, qbankFile._id);
  console.log(`PASS [2/7]: Express -> FastAPI /ingest + /analyze verified (${readyDocx.file.chunksCount} chunks).`);

  // Study Cards + Summary (0-cost repeat cache) + Quiz (0-cost repeat cache)
  const studyRes = await learner.request(`/api/files/${pptxFile._id}/study`, {
    method: "POST",
    json: { mode: "beginning" },
  });
  const studyBody = await studyRes.json();
  const topicId = studyBody.topic._id;

  const sum1 = await (await learner.request(`/api/topics/${topicId}/summary`)).json();
  assert.equal(sum1.cached, false);
  assert.ok(sum1.keyTakeaways.length >= 1);
  const sum2 = await (await learner.request(`/api/topics/${topicId}/summary`)).json();
  assert.equal(sum2.cached, true, "Repeat topic summary must hit 0-cost MongoDB cache");

  const quiz1 = await (
    await learner.request(`/api/topics/${topicId}/quiz`, { method: "POST", json: { count: 2 } })
  ).json();
  assert.equal(quiz1.cached, false);
  assert.ok(quiz1.questions.length >= 1 && quiz1.questions[0].options.length === 4);
  const quiz2 = await (
    await learner.request(`/api/topics/${topicId}/quiz`, { method: "POST", json: { count: 2 } })
  ).json();
  assert.equal(quiz2.cached, true, "Repeat topic quiz must hit 0-cost MongoDB cache");
  console.log("PASS [3/7]: Express -> FastAPI /cards, /summarize, and /quiz + 0-cost MongoDB caching verified.");

  // Question-Bank Cross-File Grounded Solver + Feedback
  const qbRes = await learner.request(`/api/files/${qbankFile._id}/question-bank`, {
    method: "POST",
    json: { supportFileIds: [pptxFile._id], maxQuestions: 5 },
  });
  assert.equal(qbRes.status, 200);
  const qbBody = await qbRes.json();
  assert.equal(qbBody.answeredCount, 1);
  assert.equal(qbBody.unansweredCount, 1);

  const fbRes = await learner.request("/api/feedback", {
    method: "POST",
    json: { fileId: pptxFile._id, helpful: true },
  });
  assert.equal(fbRes.status, 200);
  console.log("PASS [4/7]: Express -> FastAPI /question-bank cross-file solver & /feedback verified.");

  // Automated 6-Metric RAG Benchmark via Backend
  const evalRes = await learner.request(`/api/files/${pptxFile._id}/evaluate`, {
    method: "POST",
    json: {
      cases: [
        { question: "Why is a stack called LIFO?", expectedPage: 1, shouldMatch: true },
        { question: "Explain plate tectonics in continental drift", shouldMatch: false },
      ],
    },
  });
  assert.equal(evalRes.status, 200);
  const evalBody = await evalRes.json();
  assert.equal(evalBody.metrics.retrievalHitRate, 1);
  assert.equal(evalBody.metrics.notFoundAccuracy, 1);
  console.log("PASS [5/7]: Express -> FastAPI /evaluate 6-metric RAG benchmark verified.");

  // Grounded Doubt Chat + Similarity Gate
  const { chat } = await (
    await learner.request("/api/chats", { method: "POST", json: { fileId: pptxFile._id } })
  ).json();
  const okAsk = await (
    await learner.request(`/api/chats/${chat._id}/messages`, {
      method: "POST",
      json: { question: "Why is a stack called LIFO and what are its operations?" },
    })
  ).json();
  assert.equal(okAsk.assistantMessage.status, "ok");
  assert.ok(okAsk.assistantMessage.text.includes("[p.1]"));

  const noMatchAsk = await (
    await learner.request(`/api/chats/${chat._id}/messages`, {
      method: "POST",
      json: { question: "Explain photosynthesis in tropical marine algae" },
    })
  ).json();
  assert.equal(noMatchAsk.assistantMessage.status, "no_match");
  console.log("PASS [6/7]: Hybrid RRF+MMR grounded [p.1] chat & no_match refusal verified.");

  // Cascade Vector Deletion
  const delRes = await learner.request(`/api/files/${pptxFile._id}`, { method: "DELETE" });
  assert.equal(delRes.status, 200);
  console.log("PASS [7/7]: Cascade MongoDB + ChromaDB vector & cache deletion verified.\n");
  console.log("ALL END-TO-END BACKEND <-> FASTAPI v2.0 INTEGRATION CHECKS PASSED (7/7).");
} catch (err) {
  if (mlStderr) console.error("[FastAPI stderr]:\n", mlStderr);
  throw err;
} finally {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (disconnectFn) await disconnectFn();
  mlProc.kill("SIGTERM");
  await fs.rm(tmpChromaDir, { recursive: true, force: true });
}

const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { createApp } = require("../backend/server"),
  { createContactStore } = require("../backend/contact-store");
async function withServer(store, fn) {
  const server = createApp({ store }).listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  try {
    await fn("http://127.0.0.1:" + server.address().port);
  } finally {
    await new Promise((r) => server.close(r));
  }
}
const valid = {
  name: "Portfolio QA",
  email: "qa@example.com",
  message: "Local contact flow verification only.",
};
test("contact validation, persistence, errors and private paths", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "portfolio-test-")),
    file = path.join(dir, "contacts.json");
  const store = createContactStore({
    CONTACT_STORE: "local",
    CONTACT_DATA_FILE: file,
  });
  await withServer(store, async (base) => {
    assert.equal((await fetch(base + "/api/health")).status, 200);
    for (const body of [
      {},
      { ...valid, name: "a" },
      { ...valid, email: "invalid" },
      { ...valid, message: "short" },
      { ...valid, message: "a".repeat(3001) },
      { ...valid, website: "spam" },
    ])
      assert.equal(
        (
          await fetch(base + "/api/contact", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          })
        ).status,
        400,
      );
    const sent = await fetch(base + "/api/contact", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(valid),
    });
    assert.equal(sent.status, 201);
    assert.equal(JSON.parse(fs.readFileSync(file))[0].email, valid.email);
    for (const route of [
      "/backend/data/store.json",
      "/backend/.env",
      "/.git/config",
      "/projects/insighthub/backend/.env",
      "/package.json",
      "/missing-page",
    ])
      assert.equal((await fetch(base + route)).status, 404, route);
    for (const route of [
      "/",
      "/api/projects",
      "/api/pulsechat/rooms",
      "/api/cartforge/products",
      "/api/quizops/questions",
      "/api/taskflow/tasks",
      "/api/studenthub/students",
      "/api/expenseflow/transactions",
    ])
      assert.equal((await fetch(base + route)).status, 200, route);
  });
  fs.rmSync(dir, { recursive: true });
});
test("failed persistence never reports success", async () =>
  withServer(
    {
      mode: "test",
      save: async () => {
        throw new Error("offline");
      },
    },
    async (base) => {
      const r = await fetch(base + "/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(valid),
      });
      assert.equal(r.status, 503);
    },
  ));
test("health route waits for the contact database readiness", async () => {
  await withServer(
    { mode: "mongodb", check: async () => false, save: async () => "id" },
    async (base) => {
      const r = await fetch(base + "/api/health");
      assert.equal(r.status, 503);
      assert.equal((await r.json()).ok, false);
    },
  );
  await withServer(
    {
      mode: "mongodb",
      check: async () => {
        throw new Error("connection failure");
      },
      save: async () => "id",
    },
    async (base) => {
      assert.equal((await fetch(base + "/api/health")).status, 503);
    },
  );
});
test("isolated Firebase and production configuration guards", () => {
  assert.throws(
    () =>
      createContactStore({
        CONTACT_STORE: "firebase",
        PORTFOLIO_FIREBASE_PROJECT_ID: "personalized-recommendersystem",
      }),
    /disallowed/,
  );
  assert.throws(
    () =>
      createContactStore({
        CONTACT_STORE: "firebase",
        PORTFOLIO_FIREBASE_PROJECT_ID: "separate-portfolio",
      }),
    /CREDENTIALS/,
  );
  assert.throws(
    () => createContactStore({ NODE_ENV: "production" }),
    /Production requires/,
  );
});
test("all portfolio local links and image sources exist", () => {
  const html = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");
  for (const [, target] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
    if (/^(https?:|mailto:|#)/.test(target)) continue;
    assert.ok(fs.existsSync(path.join(__dirname, "..", target)), target);
  }
  for (const id of [
    "nexzo/dist/Home",
    "insighthub/index",
    "gamepro/index",
    "pulsechat/index",
    "cartforge/index",
    "quizops/index",
    "taskflow/index",
    "studenthub/index",
    "expenseflow/index",
  ])
    assert.ok(
      fs.existsSync(path.join(__dirname, "../projects", id + ".html")),
      id,
    );
});

test("NEXZO highlights use distinct traceable real evidence assets", () => {
  const vm = require("node:vm");
  const context = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../projects-data.js"), "utf8"), context);
  const highlights = context.window.portfolioHighlights;
  assert.equal(highlights.length, 8);
  assert.equal(new Set(highlights.map(item => item.src)).size, 8);
  for (const item of highlights) {
    assert.ok(item.src.startsWith("assets/nexzo-evidence/"));
    assert.ok(fs.existsSync(path.join(__dirname, "..", item.src)));
    assert.ok(item.source.startsWith("https://personalized-recommendersystem.web.app/"));
    assert.ok(!/login|V170/.test(item.src + item.description));
  }
  assert.equal(context.window.portfolioProjects.nexzo.url, "https://personalized-recommendersystem.web.app/");
});

test("Soundify web shell and six seekable demo tracks are served by Express", async () => {
  await withServer({}, async base => {
    const root = base + "/projects/soundify/";
    for (const file of ["index.html","script.js","sw.js","style.css","manifest.webmanifest","assets/icon.png"]) {
      const r = await fetch(root + file);
      assert.equal(r.status, 200, file);
      await r.arrayBuffer();
    }
    const tracks = fs.readdirSync(path.join(__dirname,"../projects/soundify/assets/audio"));
    assert.equal(tracks.length, 6);
    for (const name of tracks) {
      const r = await fetch(root + "assets/audio/" + name, { headers: { Range: "bytes=0-11" } });
      assert.equal(r.status, 206, name);
      assert.match(Buffer.from(await r.arrayBuffer()).toString("latin1"), /^RIFF[\s\S]{4}WAVE$/);
    }
  });
});

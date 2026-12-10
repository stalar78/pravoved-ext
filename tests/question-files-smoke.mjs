import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const storageData = new Map();
const chrome = {
  storage: {
    local: {
      async get(key) {
        return { [key]: storageData.get(key) };
      },
      async set(items) {
        Object.entries(items).forEach(([key, value]) => {
          storageData.set(key, structuredClone(value));
        });
      }
    }
  }
};

const context = vm.createContext({
  chrome,
  URL,
  console,
  Date,
  PravovedExt: {
    utils: {
      normalizeWhitespace(value) {
        return typeof value === "string" ? value.trim() : null;
      },
      htmlToPlainText(value) {
        return typeof value === "string"
          ? value.replace(/<[^>]*>/g, "").trim()
          : null;
      }
    }
  }
});

function runFile(relativePath) {
  const source = readFileSync(new URL(relativePath, import.meta.url), "utf8");
  vm.runInContext(source, context, { filename: relativePath });
}

runFile("../src/storage/question-files.js");
runFile("../src/extractor/next-data.js");

const storage = context.PravovedExt.questionFiles;
const questionId = 4780060;

const first = await storage.remember(questionId, [
  { name: "original.jpg", url: "https://pravoved.ru/upload/10001/", type: "jpg" },
  { name: "original duplicate.jpg", url: "https://pravoved.ru/upload/10001/?source=dialog" },
  { name: "outside.txt", url: "https://example.org/upload/10002/" }
]);

assert.equal(first.ok, true);
assert.equal(first.attachments.length, 1);
assert.equal(first.attachments[0].name, "original duplicate.jpg");

const marked = await storage.markDownloaded(questionId);
assert.equal(marked.ok, true);
assert.ok(marked.lastDownloadedAt);

const reopened = await storage.remember(questionId, []);
assert.equal(reopened.attachments.length, 1);
assert.ok(reopened.lastDownloadedAt);

const reset = await storage.resetDownloaded(questionId);
assert.equal(reset.ok, true);
assert.equal(reset.lastDownloadedAt, null);
assert.equal((await storage.getState(questionId)).attachments.length, 1);

const question = {
  id: questionId,
  user: { id: 100, name: "Руслан" },
  title: "Тестовое дело",
  text: "<p>Вопрос клиента</p>",
  dateCreate: 1764790000,
  files: {
    total: 1,
    items: [{ name: "original.jpg", url: "/upload/10001/" }]
  },
  clarifications: [{
    id: 200,
    user: { id: 100, name: "Руслан" },
    text: "Уточнение",
    files: [{ name: "clarification.jpg", url: "/upload/10003/" }]
  }, {
    id: 201,
    user: { id: 500, name: "Посторонний" },
    files: [{ name: "not-client.jpg", url: "/upload/10999/" }]
  }],
  answers: {
    total: 1,
    items: {
      333: {
        id: 333,
        user: { id: 300, name: "Юрист" },
        text: "Ответ юриста",
        dateCreate: 1764790100,
        files: [{ name: "lawyer.jpg", url: "/upload/10998/" }],
        comments: [{
          id: 3331,
          user: { id: 100, name: "Руслан" },
          files: [{ name: "reply.jpg", url: "/upload/10004/" }]
        }, {
          id: 3332,
          user: { id: 300, name: "Юрист" },
          files: [{ name: "lawyer-reply.jpg", url: "/upload/10997/" }]
        }]
      }
    }
  }
};

const documentMock = {
  getElementById(id) {
    return id === "__NEXT_DATA__"
      ? { textContent: JSON.stringify({
          props: { pageProps: { reduxState: { page: { question } } } }
        }) }
      : null;
  }
};
const locationMock = {
  pathname: `/question/${questionId}/`,
  origin: "https://pravoved.ru",
  href: `https://pravoved.ru/question/${questionId}/`
};

const extracted = context.PravovedExt.extractor.extractNextDataCase(
  documentMock,
  locationMock
);
assert.equal(extracted.matched, true);
assert.equal(extracted.caseData.answersCount, 1);

const ids = extracted.caseData.clientAttachments.map((item) => (
  new URL(item.url).pathname.match(/\/upload\/(\d+)/)[1]
));

assert.deepEqual([...ids].sort(), ["10001", "10003", "10004"]);
assert.equal(extracted.caseData.clientAttachments.length, 3);

const persisted = await storage.remember(questionId, extracted.caseData.clientAttachments);
assert.equal(persisted.attachments.length, 3);
assert.equal((await storage.getState(questionId)).attachments.length, 3);

console.log("Question files smoke test: OK");

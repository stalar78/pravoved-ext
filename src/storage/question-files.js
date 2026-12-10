(function initQuestionFilesStorage(global) {
  const root = global.PravovedExt = global.PravovedExt || {};
  const questionFiles = root.questionFiles = root.questionFiles || {};

  const KEY_PREFIX = "pravoved.question.files.";
  const MAX_FILES = 200;
  const UPLOAD_PATH_RE = /^\/upload\/(\d+)\/?$/;

  function keyFor(questionId) {
    const id = String(questionId == null ? "" : questionId);
    return /^\d+$/.test(id) ? `${KEY_PREFIX}${id}` : null;
  }

  function emptyState() {
    return {
      attachments: [],
      lastDownloadedAt: null,
      updatedAt: null
    };
  }

  function normalizeAttachment(value) {
    if (!value || typeof value !== "object" || typeof value.url !== "string") {
      return null;
    }

    let url;

    try {
      url = new URL(value.url);
    } catch (_) {
      return null;
    }

    if (
      url.protocol !== "https:"
      || !(
        url.hostname === "pravoved.ru"
        || url.hostname.endsWith(".pravoved.ru")
      )
      || !UPLOAD_PATH_RE.test(url.pathname)
    ) {
      return null;
    }

    const name = typeof value.name === "string" ? value.name.trim() : "";
    const type = typeof value.type === "string" ? value.type.trim() : "";

    return {
      name: name.slice(0, 180) || null,
      url: url.href,
      type: type.slice(0, 80) || null
    };
  }

  function attachmentKey(attachment) {
    const url = new URL(attachment.url);
    const match = url.pathname.match(UPLOAD_PATH_RE);
    return match ? match[1] : url.href;
  }

  function mergeAttachments(...lists) {
    const found = new Map();

    lists.forEach((list) => {
      if (!Array.isArray(list)) {
        return;
      }

      list.forEach((value) => {
        const item = normalizeAttachment(value);
        if (!item) {
          return;
        }

        const key = attachmentKey(item);
        const previous = found.get(key);

        if (previous) {
          found.set(key, {
            name: item.name || previous.name,
            url: item.url,
            type: item.type || previous.type
          });
        } else if (found.size < MAX_FILES) {
          found.set(key, item);
        }
      });
    });

    return [...found.values()];
  }

  function storageArea() {
    return global.chrome && global.chrome.storage
      ? global.chrome.storage.local
      : null;
  }

  async function getState(questionId) {
    const key = keyFor(questionId);
    const area = storageArea();

    if (!key || !area) {
      return emptyState();
    }

    try {
      const result = await area.get(key);
      const value = result && result[key];

      return {
        attachments: mergeAttachments(value && value.attachments),
        lastDownloadedAt: value && typeof value.lastDownloadedAt === "string"
          ? value.lastDownloadedAt
          : null,
        updatedAt: value && typeof value.updatedAt === "string"
          ? value.updatedAt
          : null
      };
    } catch (_) {
      return emptyState();
    }
  }

  async function save(questionId, nextState) {
    const key = keyFor(questionId);
    const area = storageArea();

    if (!key || !area) {
      return {
        ok: false,
        reason: "QUESTION_FILE_STORAGE_UNAVAILABLE"
      };
    }

    try {
      await area.set({ [key]: nextState });

      return {
        ok: true,
        ...nextState
      };
    } catch (error) {
      return {
        ok: false,
        reason: error && error.message ? error.message : "QUESTION_FILE_STORAGE_ERROR"
      };
    }
  }

  async function remember(questionId, discoveredAttachments) {
    const state = await getState(questionId);
    const attachments = mergeAttachments(
      state.attachments,
      discoveredAttachments
    );

    if (attachments.length === state.attachments.length
        && attachments.every((item, index) => (
          item.url === state.attachments[index].url
          && item.name === state.attachments[index].name
          && item.type === state.attachments[index].type
        ))) {
      return {
        ok: true,
        ...state
      };
    }

    const saved = await save(questionId, {
      attachments,
      lastDownloadedAt: state.lastDownloadedAt,
      updatedAt: new Date().toISOString()
    });

    return saved.ok ? saved : { ...state, ok: false, reason: saved.reason };
  }

  async function markDownloaded(questionId) {
    const state = await getState(questionId);

    return save(questionId, {
      ...state,
      lastDownloadedAt: new Date().toISOString()
    });
  }

  async function resetDownloaded(questionId) {
    const state = await getState(questionId);

    return save(questionId, {
      ...state,
      lastDownloadedAt: null
    });
  }

  questionFiles.getState = getState;
  questionFiles.remember = remember;
  questionFiles.markDownloaded = markDownloaded;
  questionFiles.resetDownloaded = resetDownloaded;
  questionFiles.mergeAttachments = mergeAttachments;
})(globalThis);

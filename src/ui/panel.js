(function initPanelUi(global) {
  const root = global.PravovedExt = global.PravovedExt || {};
  const ui = root.ui = root.ui || {};

  const HOST_ID = "pravoved-ext-panel";

  function createStyles() {
    return `
      :host { all: initial; }
      .panel {
        position: fixed;
        z-index: 2147483647;
        right: 16px;
        top: 96px;
        bottom: auto;
        width: 300px;
        color: #172033;
        background: #ffffff;
        border: 1px solid #cfd6e4;
        border-radius: 10px;
        box-shadow: 0 8px 28px rgba(15, 23, 42, .18);
        font: 13px/1.4 Arial, sans-serif;
      }
      .header { padding: 10px 12px 6px; font-weight: 700; }
      .case-meta {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 0 12px 4px;
        color: #526079;
        word-break: break-word;
      }
      .question-type {
        display: inline-flex;
        align-items: center;
        border-radius: 999px;
        padding: 2px 7px;
        font-size: 11px;
        font-weight: 700;
        letter-spacing: .02em;
        white-space: nowrap;
      }
      .question-type.paid {
        background: #fff1d6;
        color: #9a5b00;
        border: 1px solid #f0c36a;
      }
      .question-type.standard {
        background: #eef2f7;
        color: #526079;
        border: 1px solid #d6dde8;
      }
      .question-type.unknown {
        background: #f8fafc;
        color: #8a94a6;
        border: 1px solid #e5e7eb;
      }
      .case-status {
        padding: 0 12px 10px;
        color: #8a94a6;
        font-size: 12px;
        word-break: break-word;
      }
      .actions { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 6px; padding: 0 12px 10px; }
      button { border: 1px solid #b8c2d4; border-radius: 6px; padding: 7px 5px; background: #f8fafc; color: #172033; cursor: pointer; font: inherit; }
      button:hover:not(:disabled) { background: #eef2ff; }
      button.primary { grid-column: 1 / -1; background: #2563eb; border-color: #2563eb; color: #fff; }
      .file-actions {
        grid-column: 1 / -1;
        display: grid;
        grid-template-columns: minmax(0, 1fr) 34px;
        gap: 6px;
      }
      .file-actions[hidden] { display: none; }
      .file-actions button.download {
        grid-column: auto;
        min-width: 0;
        background: #f0f6ff;
        border-color: #a6c2eb;
        color: #245dc2;
        font-weight: 600;
      }
      .file-actions button.reset-files {
        padding: 0;
        font-size: 19px;
        line-height: 1;
        color: #60718a;
        background: #fff;
      }
      .file-actions button.reset-files[hidden] { display: none; }
      button[hidden] { display: none; }
      button:disabled { cursor: not-allowed; opacity: .55; }
      .message { min-height: 18px; padding: 0 12px 8px; color: #2563eb; }
      details { border-top: 1px solid #e5e7eb; padding: 8px 12px 10px; }
      summary { cursor: pointer; color: #526079; }
      pre { max-height: 180px; overflow: auto; white-space: pre-wrap; word-break: break-word; color: #6b7280; }
    `;
  }

  function mount(options) {
    const config = options || {};
    const documentObject = config.document || document;
    const existing = documentObject.getElementById(HOST_ID);
    if (existing) {
      existing.remove();
    }

    const host = documentObject.createElement("div");
    host.id = HOST_ID;
    const shadow = host.attachShadow({ mode: "open" });
    shadow.innerHTML = `
      <style>${createStyles()}</style>
      <section class="panel" aria-label="Pravoved Case Assistant">
        <div class="header">Pravoved Case Assistant</div>
        <div class="case-meta">
          <span data-role="case-id">ID: ...</span>
          <span class="question-type unknown" data-role="question-type">НЕ ОПРЕДЕЛЕНО</span>
        </div>
        <div class="case-status" data-role="case-status">статус: не установлен</div>
        <div class="actions">
          <button class="primary" data-action="copy">Скопировать для ChatGPT</button>
          <div class="file-actions" data-role="file-actions" hidden>
            <button class="download" data-action="download">Скачать файлы клиента</button>
            <button class="reset-files" data-action="reset-files" type="button" hidden
              title="Сбросить отметку о скачивании; файлы останутся доступными"
              aria-label="Сбросить отметку о скачивании">↺</button>
          </div>
          <button data-action="SKIP">SKIP</button>
          <button data-action="ANSWER">ANSWER</button>
          <button data-action="LEAD">LEAD</button>
        </div>
        <div class="message" data-role="message" aria-live="polite"></div>
        <details>
          <summary>Диагностика парсера</summary>
          <pre data-role="diagnostics"></pre>
        </details>
      </section>
    `;
    documentObject.documentElement.appendChild(host);

    const caseId = shadow.querySelector('[data-role="case-id"]');
    const questionType = shadow.querySelector('[data-role="question-type"]');
    const caseStatus = shadow.querySelector('[data-role="case-status"]');
    const message = shadow.querySelector('[data-role="message"]');
    const diagnostics = shadow.querySelector('[data-role="diagnostics"]');
    const copyButton = shadow.querySelector('[data-action="copy"]');
    const fileActions = shadow.querySelector('[data-role="file-actions"]');
    const downloadButton = shadow.querySelector('[data-action="download"]');
    const resetFilesButton = shadow.querySelector('[data-action="reset-files"]');
    const statusButtons = [
      shadow.querySelector('[data-action="SKIP"]'),
      shadow.querySelector('[data-action="ANSWER"]'),
      shadow.querySelector('[data-action="LEAD"]')
    ].filter(Boolean);
    const caseData = config.caseData || {};
    const attachments = Array.isArray(caseData.clientAttachments)
      ? caseData.clientAttachments
      : Array.isArray(caseData.attachments)
        ? caseData.attachments
        : [];

    const idLabel = caseData.id ? `ID: ${caseData.id}` : "ID: NOT_FOUND";
    const isPaid = caseData.platformState
      ? caseData.platformState.isPaid
      : null;

    caseId.textContent = idLabel;

    if (isPaid === true) {
      questionType.textContent = "ПЛАТНЫЙ";
      questionType.className = "question-type paid";
    } else if (isPaid === false) {
      questionType.textContent = "ОБЫЧНЫЙ";
      questionType.className = "question-type standard";
    } else {
      questionType.textContent = "НЕ ОПРЕДЕЛЕНО";
      questionType.className = "question-type unknown";
    }

    caseStatus.textContent = `статус: ${caseData.status || "не установлен"}`;
    diagnostics.textContent = JSON.stringify(config.diagnostics || [], null, 2);

    if (!caseData.id) {
      statusButtons.forEach((button) => {
        button.disabled = true;
        button.title = "Статус сохраняется только при найденном question_id";
      });
    }

    let alreadyDownloaded = Boolean(config.fileDownloadedAt);

    function updateFileActions() {
      if (attachments.length === 0) {
        fileActions.hidden = true;
        return;
      }

      fileActions.hidden = false;
      downloadButton.textContent = attachments.length === 1
        ? alreadyDownloaded
          ? "Скачать файл снова"
          : "Скачать файл клиента"
        : alreadyDownloaded
          ? `Скачать снова ZIP (${attachments.length})`
          : `Скачать ZIP (${attachments.length})`;

      downloadButton.title = alreadyDownloaded
        ? "Повторно скачать все найденные файлы клиента"
        : "Скачать все найденные файлы клиента";
      resetFilesButton.hidden = !alreadyDownloaded;
    }

    updateFileActions();

    resetFilesButton.addEventListener("click", async () => {
      if (typeof config.onResetFiles !== "function") {
        return;
      }

      resetFilesButton.disabled = true;

      try {
        const result = await config.onResetFiles();

        if (result && result.ok) {
          alreadyDownloaded = false;
          updateFileActions();
          message.textContent = "Отметка о скачивании сброшена";
        } else {
          message.textContent = `Не удалось сбросить отметку${result && result.reason ? `: ${result.reason}` : ""}`;
        }
      } catch (error) {
        message.textContent = `Не удалось сбросить отметку${error && error.message ? `: ${error.message}` : ""}`;
      } finally {
        resetFilesButton.disabled = false;
      }
    });

    copyButton.addEventListener("click", async () => {
      const text = config.formatter(caseData);
      try {
        await copyText(text, documentObject);
        message.textContent = "Скопировано";
      } catch (error) {
        message.textContent = "Не удалось скопировать";
        console.warn("Pravoved extension clipboard error", error);
      }
    });

    downloadButton.addEventListener("click", async () => {
      if (attachments.length === 0 || typeof config.onDownload !== "function") {
        return;
      }

      downloadButton.disabled = true;
      message.textContent = attachments.length === 1
        ? "Запускаю скачивание файла"
        : `Собираю ZIP: ${attachments.length} файлов`;

      try {
        const result = await config.onDownload();
        const mode = result && result.mode ? result.mode : null;
        const started = result && Number.isFinite(result.started) ? result.started : 0;
        const requested = result && Number.isFinite(result.requested)
          ? result.requested
          : attachments.length;
        const failed = result && Number.isFinite(result.failed)
          ? result.failed
          : Math.max(0, requested - started);

        if (result && result.ok && mode === "zip") {
          const packed = Number(result.packed) || attachments.length;
          message.textContent = packed < attachments.length
            ? `ZIP готов: ${packed}/${attachments.length} файлов`
            : result.filename
              ? `ZIP готов: ${result.filename}`
              : "ZIP готов";
        } else if (result && result.ok && mode === "single") {
          const folder = result.folder ? result.folder : null;
          message.textContent = folder
            ? `Загрузка запущена · ${folder}`
            : "Загрузка файла запущена";
        } else if (started > 0 && failed === 0) {
          message.textContent = `Загрузка запущена: ${started}`;
        } else {
          const reason = result && result.reason ? `: ${result.reason}` : "";
          message.textContent = `Не удалось запустить скачивание${reason}`;
        }

        if (result && result.ok) {
          alreadyDownloaded = true;
          updateFileActions();
        }
      } catch (error) {
        const reason = error && error.message ? `: ${error.message}` : "";
        message.textContent = `Не удалось запустить скачивание${reason}`;
        console.warn("Pravoved extension download error", error);
      } finally {
        downloadButton.disabled = false;
      }
    });

    statusButtons.forEach((button) => {
      button.addEventListener("click", async () => {
        const result = await config.onStatus(button.dataset.action);
        if (result && result.ok) {
          caseData.status = result.value.status;
          caseStatus.textContent = `статус: ${caseData.status}`;
          message.textContent = `Статус ${caseData.status} сохранён`;
        } else {
          message.textContent = "Статус не сохранён: ID вопроса не найден";
        }
      });
    });

    return host;
  }

  async function copyText(text, documentObject) {
    if (global.navigator && global.navigator.clipboard && global.navigator.clipboard.writeText) {
      await global.navigator.clipboard.writeText(text);
      return;
    }

    const textarea = documentObject.createElement("textarea");
    textarea.value = text;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    documentObject.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const copied = documentObject.execCommand("copy");
    textarea.remove();
    if (!copied) {
      throw new Error("Clipboard API is unavailable");
    }
  }

  ui.mount = mount;
})(globalThis);

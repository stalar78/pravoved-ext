(function initContentScript(global) {
  const root = global.PravovedExt = global.PravovedExt || {};
  const extractor = root.extractor;

  let mountedQuestionId = null;
  let mountedFileSignature = null;
  let initializing = false;
  let lifecycleStarted = false;

  function mergeAttachments(primary, fallback) {
    const result = [];
    const seen = new Set();

    [...(Array.isArray(primary) ? primary : []), ...(Array.isArray(fallback) ? fallback : [])]
      .forEach((item) => {
        if (!item) {
          return;
        }

        const key = item.url || item.name;
        if (!key || seen.has(key)) {
          return;
        }

        seen.add(key);
        result.push(item);
      });

    return result;
  }


  function requestSingleAttachmentDownload(caseData, attachment) {
    const data = caseData || {};

    if (!global.chrome || !global.chrome.runtime || !global.chrome.runtime.sendMessage) {
      return Promise.resolve({
        ok: false,
        mode: "single",
        requested: 1,
        started: 0,
        failed: 1,
        reason: "RUNTIME_UNAVAILABLE"
      });
    }

    return new Promise((resolve) => {
      global.chrome.runtime.sendMessage({
        type: "PRAVOVED_DOWNLOAD_ATTACHMENTS",
        questionId: data.id || null,
        attachments: [{
          name: attachment && attachment.name ? String(attachment.name) : null,
          url: attachment && attachment.url ? String(attachment.url) : null,
          type: attachment && attachment.type ? String(attachment.type) : null
        }]
      }, (response) => {
        const error = global.chrome.runtime.lastError;

        if (error) {
          resolve({
            ok: false,
            mode: "single",
            requested: 1,
            started: 0,
            failed: 1,
            reason: error.message || "DOWNLOAD_MESSAGE_FAILED"
          });
          return;
        }

        const result = response || {
          ok: false,
          requested: 1,
          started: 0,
          failed: 1,
          reason: "EMPTY_DOWNLOAD_RESPONSE"
        };

        resolve({
          ...result,
          mode: "single",
          filename: result.results && result.results[0] ? result.results[0].name : null
        });
      });
    });
  }

  function downloadableClientAttachments(caseData) {
    const data = caseData || {};

    if (Array.isArray(data.clientAttachments)) {
      return data.clientAttachments;
    }

    return Array.isArray(data.attachments) ? data.attachments : [];
  }

  async function requestAttachmentDownload(caseData, documentObject) {
    const data = caseData || {};
    const attachments = downloadableClientAttachments(data);

    if (attachments.length === 0) {
      return {
        ok: false,
        mode: "none",
        requested: 0,
        started: 0,
        failed: 0,
        reason: "NO_ATTACHMENTS"
      };
    }

    if (attachments.length === 1) {
      return requestSingleAttachmentDownload(data, attachments[0]);
    }

    if (!root.downloads || typeof root.downloads.downloadZip !== "function") {
      return {
        ok: false,
        mode: "zip",
        requested: attachments.length,
        started: 0,
        failed: attachments.length,
        reason: "ZIP_MODULE_UNAVAILABLE"
      };
    }

    try {
      return await root.downloads.downloadZip(
        attachments,
        data.id,
        documentObject
      );
    } catch (error) {
      return {
        ok: false,
        mode: "zip",
        requested: attachments.length,
        started: 0,
        failed: attachments.length,
        reason: error && error.message ? error.message : "ZIP_DOWNLOAD_FAILED"
      };
    }
  }

  function extractFallbackCase(documentObject, locationObject) {
    const metadata = extractor.extractMetadata(locationObject);
    const question = extractor.extractQuestion(documentObject);
    const answers = extractor.extractAnswers(documentObject);
    const attachments = extractor.extractQuestionHeaderAttachments
      ? extractor.extractQuestionHeaderAttachments(documentObject)
      : extractor.extractAttachments(documentObject);
    const urlQuestionId = extractor.extractQuestionIdFromLocation
      ? extractor.extractQuestionIdFromLocation(locationObject)
      : null;

    return {
      caseData: {
        id: metadata.id || urlQuestionId,
        url: metadata.url,
        title: question.title,
        questionText: question.questionText,
        publishedAt: metadata.publishedAt,
        city: metadata.city,
        category: metadata.category,
        answersCount: metadata.answersCount,
        answers: answers.answers,
        attachments: attachments.attachments,
        clientAttachments: attachments.attachments,
        status: null
      },
      diagnostics: [
        {
          field: "source",
          status: "DOM_FALLBACK"
        },
        ...metadata.diagnostics,
        ...question.diagnostics,
        ...answers.diagnostics,
        ...attachments.diagnostics
      ]
    };
  }

  function extractCase(documentObject, locationObject) {
    if (extractor.extractNextDataCase) {
      const structured = extractor.extractNextDataCase(documentObject, locationObject);
      if (structured.matched && structured.caseData) {
        const domAttachments = extractor.extractQuestionHeaderAttachments
          ? extractor.extractQuestionHeaderAttachments(documentObject)
          : extractor.extractAttachments(documentObject);
        structured.caseData.attachments = mergeAttachments(
          structured.caseData.attachments,
          domAttachments.attachments
        );
        structured.caseData.clientAttachments = mergeAttachments(
          structured.caseData.clientAttachments,
          domAttachments.attachments
        );

        return {
          caseData: structured.caseData,
          diagnostics: [
            {
              field: "source",
              status: "NEXT_DATA"
            },
            ...structured.diagnostics,
            ...domAttachments.diagnostics
          ]
        };
      }

      const fallback = extractFallbackCase(documentObject, locationObject);
      fallback.diagnostics = [
        ...structured.diagnostics,
        ...fallback.diagnostics
      ];
      return fallback;
    }

    return extractFallbackCase(documentObject, locationObject);
  }

  function currentQuestionFileSignature() {
    const parsed = extractor.extractQuestionHeaderAttachments
      ? extractor.extractQuestionHeaderAttachments(document)
      : extractor.extractAttachments(document);

    return (parsed.attachments || [])
      .map((item) => item.url || item.name || "")
      .sort()
      .join("|");
  }

  async function initializeForCurrentQuestion() {
    if (initializing) {
      return;
    }

    initializing = true;

    try {
      const currentQuestionId = extractor.extractQuestionIdFromLocation
        ? extractor.extractQuestionIdFromLocation(global.location)
        : null;

      if (!currentQuestionId) {
        mountedQuestionId = null;
        mountedFileSignature = null;
        const existing = document.getElementById("pravoved-ext-panel");

        if (existing) {
          existing.remove();
        }

        return;
      }

      const extracted = extractCase(document, global.location);
      const questionId = extracted.caseData.id || currentQuestionId;
      const savedStatus = await root.storage.getStatus(questionId);
      const parsedAttachments = downloadableClientAttachments(extracted.caseData);
      const fileState = root.questionFiles
        ? await root.questionFiles.remember(questionId, parsedAttachments)
        : { attachments: parsedAttachments, lastDownloadedAt: null };

      const latestQuestionId = extractor.extractQuestionIdFromLocation(global.location);

      if (latestQuestionId !== currentQuestionId) {
        return;
      }

      extracted.caseData.status = savedStatus ? savedStatus.status : null;
      extracted.caseData.clientAttachments = Array.isArray(fileState.attachments)
        ? fileState.attachments
        : parsedAttachments;

      extracted.diagnostics.push({
        field: "clientAttachments.cache",
        status: fileState.ok === false ? "ERROR" : "OK",
        reason: `Found ${parsedAttachments.length}; available ${extracted.caseData.clientAttachments.length}`
      });

      root.ui.mount({
        caseData: extracted.caseData,
        diagnostics: extracted.diagnostics,
        formatter: root.formatter.formatForChatGpt,
        onStatus: (status) => root.storage.setStatus(questionId, status),
        fileDownloadedAt: fileState.lastDownloadedAt,
        onDownload: async () => {
          const result = await requestAttachmentDownload(extracted.caseData, document);

          if (result && result.ok && root.questionFiles) {
            const downloaded = await root.questionFiles.markDownloaded(questionId);
            if (!downloaded.ok) {
              console.warn("Pravoved question download marker not saved", downloaded.reason);
            }
          }

          return result;
        },
        onResetFiles: () => root.questionFiles
          ? root.questionFiles.resetDownloaded(questionId)
          : Promise.resolve({ ok: false, reason: "QUESTION_FILE_STORAGE_UNAVAILABLE" }),
        document
      });

      const structuredDataIsStale = extracted.diagnostics.some((item) => (
        item && item.field === "NEXT_DATA_STALE" && item.status === "TRUE"
      ));

      mountedQuestionId = structuredDataIsStale ? null : currentQuestionId;
      mountedFileSignature = currentQuestionFileSignature();
    } finally {
      initializing = false;
    }
  }

  function startLifecycleWatch() {
    if (lifecycleStarted) {
      return;
    }

    lifecycleStarted = true;

    setInterval(() => {
      const currentQuestionId = extractor.extractQuestionIdFromLocation(global.location);

      if (initializing) {
        return;
      }

      const signature = currentQuestionId
        ? currentQuestionFileSignature()
        : null;

      if (
        currentQuestionId !== mountedQuestionId
        || signature !== mountedFileSignature
      ) {
        initializeForCurrentQuestion().catch((error) => {
          console.error("Pravoved extension reinitialization failed", error);
        });
      }
    }, 750);
  }

  root.extractCase = extractCase;
  root.downloadableClientAttachments = downloadableClientAttachments;
  root.requestAttachmentDownload = requestAttachmentDownload;
  root.initializeForCurrentQuestion = initializeForCurrentQuestion;

  initializeForCurrentQuestion()
    .then(startLifecycleWatch)
    .catch((error) => {
      console.error("Pravoved extension initialization failed", error);
    });
})(globalThis);

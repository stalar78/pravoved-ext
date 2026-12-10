(function initNextDataExtractor(global) {
  const root = global.PravovedExt = global.PravovedExt || {};
  const extractor = root.extractor = root.extractor || {};
  const utils = root.utils;

  const QUESTION_PATH_RE = /\/question\/(\d+)(?:\/|$)/;

  function diag(field, status, reason) {
    const item = { field, status, source: "NEXT_DATA" };
    if (reason) {
      item.reason = reason;
    }
    return item;
  }

  function extractQuestionIdFromLocation(locationObject) {
    const pathname = locationObject && typeof locationObject.pathname === "string"
      ? locationObject.pathname
      : "";
    const match = pathname.match(QUESTION_PATH_RE);
    return match ? Number(match[1]) : null;
  }

  function unixSecondsToIso(value) {
    const seconds = Number(value);
    if (!Number.isFinite(seconds) || seconds <= 0) {
      return null;
    }

    const date = new Date(seconds * 1000);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }

  function normalizeDateValue(value) {
    if (value == null) {
      return null;
    }

    if (typeof value === "number" || /^\d+$/.test(String(value).trim())) {
      const numeric = Number(value);
      if (!Number.isFinite(numeric) || numeric <= 0) {
        return null;
      }

      const milliseconds = numeric > 100000000000
        ? numeric
        : numeric * 1000;
      const date = new Date(milliseconds);
      return Number.isNaN(date.getTime()) ? null : date.toISOString();
    }

    if (typeof value === "string" && value.trim()) {
      const date = new Date(value);
      return Number.isNaN(date.getTime()) ? value.trim() : date.toISOString();
    }

    return null;
  }

  function normalizeUserId(user) {
    if (!user || typeof user !== "object") {
      return null;
    }

    const raw = user.id != null
      ? user.id
      : user.userId != null
        ? user.userId
        : user.user_id;

    return raw == null ? null : String(raw);
  }

  function normalizeAuthor(user) {
    if (!user || typeof user !== "object") {
      return null;
    }

    const surname = utils.normalizeWhitespace(user.surname);
    const name = utils.normalizeWhitespace(user.name);

    if (surname && name) {
      return `${surname} ${name}`;
    }

    return name || surname || null;
  }

  function normalizeRoleToken(value) {
    return typeof value === "string"
      ? value.trim().toLowerCase()
      : "";
  }

  function isClientTurn(item, user, questionUser) {
    const questionUserId = normalizeUserId(questionUser);
    const turnUserId = normalizeUserId(user);

    if (questionUserId && turnUserId) {
      return questionUserId === turnUserId;
    }

    const roleTokens = [
      item && item.role,
      item && item.userRole,
      item && item.user_role,
      user && user.role,
      user && user.type,
      user && user.kind
    ].map(normalizeRoleToken);

    if (roleTokens.some((token) => (
      token === "client"
      || token === "customer"
      || token === "question_author"
      || token === "question-author"
      || token === "author"
    ))) {
      return true;
    }

    if (
      item && (item.isClient === true || item.is_client === true)
    ) {
      return true;
    }

    const questionAuthor = normalizeAuthor(questionUser);
    const turnAuthor = normalizeAuthor(user);

    return Boolean(
      questionAuthor
      && turnAuthor
      && questionAuthor.toLowerCase() === turnAuthor.toLowerCase()
    );
  }

  function extractContainerItems(container) {
    if (!container) {
      return [];
    }

    if (Array.isArray(container)) {
      return container;
    }

    if (typeof container !== "object") {
      return [];
    }

    const nested = container.items || container.list || container.data;

    if (Array.isArray(nested)) {
      return nested;
    }

    if (nested && typeof nested === "object") {
      return Object.values(nested);
    }

    return Object.values(container).filter((item) => (
      item && typeof item === "object"
    ));
  }

  function firstTurnText(item) {
    if (!item || typeof item !== "object") {
      return null;
    }

    const sources = [
      item,
      item.comment,
      item.message,
      item.data
    ].filter((source) => source && typeof source === "object");

    for (const source of sources) {
      for (const key of ["text", "content", "body", "message"]) {
        const value = source[key];
        if (typeof value === "string" && value.trim()) {
          return utils.htmlToPlainText(value);
        }
      }
    }

    return null;
  }

  function isSameUser(left, right) {
    const leftId = normalizeUserId(left);
    const rightId = normalizeUserId(right);

    if (leftId && rightId) {
      return leftId === rightId;
    }

    const leftAuthor = normalizeAuthor(left);
    const rightAuthor = normalizeAuthor(right);

    return Boolean(
      leftAuthor
      && rightAuthor
      && leftAuthor.toLowerCase() === rightAuthor.toLowerCase()
    );
  }

  function classifyFollowUpRole(item, user, questionUser, answerUser) {
    if (isClientTurn(item, user, questionUser)) {
      return "CLIENT";
    }

    if (isSameUser(user, answerUser)) {
      return "LAWYER";
    }

    const roleTokens = [
      item && item.role,
      item && item.userRole,
      item && item.user_role,
      user && user.role,
      user && user.type,
      user && user.kind
    ].map(normalizeRoleToken);

    if (roleTokens.some((token) => (
      token === "lawyer"
      || token === "expert"
      || token === "specialist"
      || token === "consultant"
    ))) {
      return "LAWYER";
    }

    return "UNKNOWN";
  }

  function normalizeAnswerFollowUps(answer, questionUser, diagnostics, locationObject) {
    const containers = [
      ["comments", answer && answer.comments],
      ["replies", answer && answer.replies],
      ["messages", answer && answer.messages],
      ["discussion", answer && answer.discussion],
      ["clarifications", answer && answer.clarifications],
      ["followUps", answer && answer.followUps],
      ["followups", answer && answer.followups]
    ];

    const result = [];
    const seen = new Set();
    const answerUser = answer && answer.user && typeof answer.user === "object"
      ? answer.user
      : null;

    containers.forEach(([containerName, container]) => {
      extractContainerItems(container).forEach((item) => {
        if (!item || typeof item !== "object") {
          return;
        }

        const nested = item.comment && typeof item.comment === "object"
          ? item.comment
          : item.message && typeof item.message === "object"
            ? item.message
            : item;

        const user = nested.user || nested.author || item.user || item.author || null;
        const id = nested.id != null
          ? nested.id
          : item.id != null
            ? item.id
            : null;
        const publishedAt = normalizeDateValue(
          nested.dateCreate
          ?? nested.datePublish
          ?? nested.createdAt
          ?? nested.created_at
          ?? nested.date
          ?? item.dateCreate
          ?? item.createdAt
          ?? item.date
        );
        const role = classifyFollowUpRole(
          item,
          user,
          questionUser,
          answerUser
        );
        const attachments = normalizeTurnAttachments(
          item,
          nested,
          diagnostics,
          `answer.${answer && answer.id ? answer.id : "unknown"}.followUp.${id != null ? id : "unknown"}.attachments`,
          locationObject
        );
        const text = firstTurnText(item);

        if (!text && attachments.length === 0) {
          return;
        }

        const key = id != null
          ? `id:${id}`
          : `role:${role}|author:${normalizeAuthor(user) || ""}|text:${text}|date:${publishedAt || ""}`;

        if (seen.has(key)) {
          return;
        }

        seen.add(key);
        result.push({
          id,
          role,
          author: normalizeAuthor(user),
          publishedAt,
          text,
          attachments,
          source: containerName
        });
      });
    });

    result.sort((left, right) => {
      const a = left.publishedAt ? Date.parse(left.publishedAt) : NaN;
      const b = right.publishedAt ? Date.parse(right.publishedAt) : NaN;

      if (Number.isFinite(a) && Number.isFinite(b)) {
        return a - b;
      }

      return 0;
    });

    diagnostics.push(diag(
      `answer.${answer && answer.id ? answer.id : "unknown"}.followUps`,
      result.length > 0 ? "OK" : "NOT_FOUND",
      result.length > 0 ? `Extracted ${result.length}` : null
    ));

    return result;
  }

  function normalizeQuestionUrl(question, locationObject) {
    const rawUrl = question && typeof question.url === "string" ? question.url : null;
    const base = locationObject && typeof locationObject.origin === "string"
      ? locationObject.origin
      : "https://pravoved.ru";

    if (rawUrl) {
      try {
        return new URL(rawUrl, base).href;
      } catch (_) {
        // Fall through to the current page URL.
      }
    }

    if (locationObject && typeof locationObject.href === "string") {
      try {
        const current = new URL(locationObject.href);
        current.hash = "";
        current.search = "";
        return current.href;
      } catch (_) {
        return locationObject.href;
      }
    }

    return null;
  }

  function firstNonEmptyString(objects, keys) {
    for (const object of objects) {
      if (!object || typeof object !== "object") {
        continue;
      }

      for (const key of keys) {
        const value = object[key];
        if (typeof value === "string" && value.trim()) {
          return value.trim();
        }
      }
    }

    return null;
  }

  function normalizeAttachmentUrl(rawUrl, locationObject) {
    if (!rawUrl) {
      return null;
    }

    const base = locationObject && typeof locationObject.origin === "string"
      ? locationObject.origin
      : "https://pravoved.ru";

    try {
      return new URL(rawUrl, base).href;
    } catch (_) {
      return rawUrl;
    }
  }

  function guessAttachmentType(name, explicitType) {
    const type = utils.normalizeWhitespace(explicitType);
    if (type) {
      return type;
    }

    const normalizedName = utils.normalizeWhitespace(name);
    if (!normalizedName) {
      return null;
    }

    const match = normalizedName.match(/\.([a-z0-9]{1,10})$/i);
    return match ? match[1].toLowerCase() : null;
  }

  function normalizeFiles(files, diagnostics, field, locationObject) {
    if (!files || typeof files !== "object") {
      diagnostics.push(diag(field, "OK", "No files container"));
      return [];
    }

    const looksLikeSingleFile = !Array.isArray(files) && Boolean(
      files.url
      || files.href
      || files.downloadUrl
      || files.download_url
      || files.filename
      || files.fileName
      || files.originalName
      || files.original_name
    );

    const mappedItems = !Array.isArray(files) && files.items == null && !looksLikeSingleFile
      ? Object.values(files).filter((value) => (
        value
        && typeof value === "object"
        && (
          value.url
          || value.href
          || value.downloadUrl
          || value.download_url
          || value.filename
          || value.fileName
          || value.originalName
          || value.original_name
          || value.file
          || value.attachment
        )
      ))
      : [];

    const declaredTotal = Array.isArray(files)
      ? files.length
      : Number(files.total || (looksLikeSingleFile ? 1 : mappedItems.length));
    const rawItems = Array.isArray(files)
      ? files
      : files.items != null
        ? files.items
        : looksLikeSingleFile
          ? [files]
          : mappedItems;

    if (
      declaredTotal === 0
      && (!rawItems || (typeof rawItems === "object" && Object.keys(rawItems).length === 0))
    ) {
      diagnostics.push(diag(field, "OK"));
      return [];
    }

    const items = Array.isArray(rawItems)
      ? rawItems
      : rawItems && typeof rawItems === "object"
        ? Object.values(rawItems)
        : [];

    const normalized = items.map((item) => {
      const sources = [
        item,
        item && item.file,
        item && item.attachment,
        item && item.data
      ];

      const name = firstNonEmptyString(sources, [
        "name",
        "filename",
        "fileName",
        "originalName",
        "original_name",
        "title",
        "label"
      ]);

      const rawUrl = firstNonEmptyString(sources, [
        "url",
        "href",
        "uri",
        "link",
        "downloadUrl",
        "download_url",
        "path",
        "src"
      ]);

      const explicitType = firstNonEmptyString(sources, [
        "type",
        "mime",
        "mimeType",
        "mime_type",
        "contentType",
        "content_type",
        "extension",
        "ext"
      ]);

      const url = normalizeAttachmentUrl(rawUrl, locationObject);
      const resolvedName = name || (() => {
        if (!url) {
          return null;
        }
        try {
          return decodeURIComponent(new URL(url).pathname.split("/").pop() || "") || null;
        } catch (_) {
          return null;
        }
      })();

      if (!resolvedName && !url) {
        return null;
      }

      return {
        name: utils.normalizeWhitespace(resolvedName),
        url,
        type: guessAttachmentType(resolvedName, explicitType)
      };
    }).filter(Boolean);

    const expectedTotal = Number.isFinite(declaredTotal) && declaredTotal > 0
      ? declaredTotal
      : items.length;

    let status = "OK";
    if (expectedTotal > 0 && normalized.length === 0) {
      status = "UNSUPPORTED";
    } else if (expectedTotal > normalized.length) {
      status = "PARTIAL";
    }

    diagnostics.push(diag(
      field,
      status,
      status === "OK"
        ? null
        : `Declared ${expectedTotal}, normalized ${normalized.length}`
    ));

    return normalized;
  }

  function mergeUniqueAttachments(...collections) {
    const result = [];
    const seen = new Set();

    collections.flat().forEach((item) => {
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

  function normalizeTurnAttachments(item, nested, diagnostics, field, locationObject) {
    const candidates = [
      nested && nested.files,
      item && item.files,
      nested && nested.attachments,
      item && item.attachments,
      nested && nested.documents,
      item && item.documents,
      nested && nested.file,
      item && item.file,
      nested && nested.attachment,
      item && item.attachment
    ].filter(Boolean);

    if (candidates.length === 0) {
      diagnostics.push(diag(field, "OK", "No files container"));
      return [];
    }

    const localDiagnostics = [];
    const normalized = candidates.flatMap((candidate, index) => (
      normalizeFiles(
        candidate,
        localDiagnostics,
        `${field}.source${index + 1}`,
        locationObject
      )
    ));
    const unique = mergeUniqueAttachments(normalized);

    diagnostics.push(diag(
      field,
      unique.length > 0 ? "OK" : "NOT_FOUND",
      unique.length > 0 ? `Extracted ${unique.length}` : "No normalized files"
    ));

    return unique;
  }

  function normalizeQuestionClarificationAttachments(question, diagnostics, locationObject) {
    const questionUser = question && question.user && typeof question.user === "object"
      ? question.user
      : null;
    const containers = [
      ["clarification", question && question.clarification],
      ["clarifications", question && question.clarifications],
      ["clientClarifications", question && question.clientClarifications],
      ["additions", question && question.additions],
      ["updates", question && question.updates],
      ["followUps", question && question.followUps],
      ["followups", question && question.followups]
    ];

    const discovered = [];

    containers.forEach(([name, container]) => {
      if (!container || typeof container !== "object") {
        return;
      }

      const directFiles = Boolean(
        container.files || container.attachments || container.documents
        || container.file || container.attachment
      );
      const items = directFiles
        ? [container]
        : extractContainerItems(container);

      items.forEach((item) => {
        if (!item || typeof item !== "object") {
          return;
        }

        const nested = item.comment && typeof item.comment === "object"
          ? item.comment
          : item.message && typeof item.message === "object"
            ? item.message
            : item;
        const user = nested.user || nested.author || item.user || item.author || null;

        if (user && !isClientTurn(item, user, questionUser)) {
          return;
        }

        const roles = [
          item.role,
          item.userRole,
          nested.role,
          nested.userRole
        ].map(normalizeRoleToken);

        if (roles.some((role) => (
          role === "lawyer" || role === "expert" || role === "specialist"
        ))) {
          return;
        }

        discovered.push(...normalizeTurnAttachments(
          item,
          nested,
          diagnostics,
          `question.${name}.attachments`,
          locationObject
        ));
      });
    });

    const unique = mergeUniqueAttachments(discovered);
    diagnostics.push(diag(
      "question.clientClarificationAttachments",
      "OK",
      `Client clarification attachments: ${unique.length}`
    ));

    return unique;
  }

  function normalizeAnswers(question, diagnostics, locationObject) {
    const answersContainer = question && question.answers && typeof question.answers === "object"
      ? question.answers
      : {};
    const questionUser = question && question.user && typeof question.user === "object"
      ? question.user
      : null;
    const items = answersContainer.items && typeof answersContainer.items === "object"
      ? Object.values(answersContainer.items)
      : [];

    const answers = items.map((answer) => {
      const answerDiagnostics = [];
      const attachments = normalizeFiles(
        answer && answer.files,
        answerDiagnostics,
        `answer.${answer && answer.id ? answer.id : "unknown"}.attachments`,
        locationObject
      );
      diagnostics.push(...answerDiagnostics);

      const followUps = normalizeAnswerFollowUps(
        answer,
        questionUser,
        diagnostics,
        locationObject
      );

      return {
        id: answer && answer.id != null ? answer.id : null,
        author: normalizeAuthor(answer && answer.user),
        publishedAt: unixSecondsToIso(answer && answer.dateCreate),
        text: utils.htmlToPlainText(answer && answer.text),
        attachments,
        followUps,
        clientFollowUps: followUps.filter((item) => item.role === "CLIENT")
      };
    });

    const declaredTotal = Number(answersContainer.total);
    const total = Number.isFinite(declaredTotal) ? declaredTotal : answers.length;

    diagnostics.push(diag(
      "answers",
      total === answers.length ? "OK" : "MISMATCH",
      total === answers.length ? null : `Declared ${total}, extracted ${answers.length}`
    ));

    return {
      answers,
      answersCount: total
    };
  }

  function extractNextDataCase(documentObject, locationObject) {
    const diagnostics = [];
    const urlQuestionId = extractQuestionIdFromLocation(locationObject);

    diagnostics.push(diag(
      "question.id.url",
      urlQuestionId ? "OK" : "NOT_FOUND",
      urlQuestionId ? null : "Current pathname is not a Pravoved question URL"
    ));

    const script = documentObject && documentObject.getElementById
      ? documentObject.getElementById("__NEXT_DATA__")
      : null;

    if (!script) {
      diagnostics.push(diag("__NEXT_DATA__", "NOT_FOUND"));
      return { matched: false, caseData: null, diagnostics };
    }

    let payload;
    try {
      payload = JSON.parse(script.textContent || "");
    } catch (_) {
      diagnostics.push(diag("__NEXT_DATA__", "INVALID_JSON"));
      return { matched: false, caseData: null, diagnostics };
    }

    const question = payload
      && payload.props
      && payload.props.pageProps
      && payload.props.pageProps.reduxState
      && payload.props.pageProps.reduxState.page
      && payload.props.pageProps.reduxState.page.question;

    if (!question || typeof question !== "object") {
      diagnostics.push(diag("page.question", "NOT_FOUND"));
      return { matched: false, caseData: null, diagnostics };
    }

    const nextQuestionId = Number(question.id);
    const idMatches = Boolean(urlQuestionId)
      && Number.isFinite(nextQuestionId)
      && nextQuestionId === urlQuestionId;

    diagnostics.push(diag(
      "NEXT_DATA_ID_MATCH",
      idMatches ? "OK" : "FAIL",
      idMatches ? null : "Question id in __NEXT_DATA__ does not match current URL"
    ));

    if (!idMatches) {
      diagnostics.push(diag("NEXT_DATA_STALE", "TRUE"));
      return { matched: false, caseData: null, diagnostics };
    }

    const normalizedAnswers = normalizeAnswers(question, diagnostics, locationObject);
    const attachments = normalizeFiles(question.files, diagnostics, "attachments", locationObject);
    const clientClarificationAttachments = normalizeQuestionClarificationAttachments(
      question,
      diagnostics,
      locationObject
    );
    const clientThreadAttachments = normalizedAnswers.answers.flatMap((answer) => (
      (Array.isArray(answer.followUps) ? answer.followUps : [])
        .filter((followUp) => followUp && followUp.role === "CLIENT")
        .flatMap((followUp) => Array.isArray(followUp.attachments) ? followUp.attachments : [])
    ));
    const clientAttachments = mergeUniqueAttachments(
      attachments,
      clientClarificationAttachments,
      clientThreadAttachments
    );

    diagnostics.push(diag(
      "clientAttachments",
      "OK",
      `Question: ${attachments.length}; clarifications: ${clientClarificationAttachments.length}; client answer follow-ups: ${clientThreadAttachments.length}; total unique: ${clientAttachments.length}`
    ));
    const publishedAt = unixSecondsToIso(question.datePublish)
      || unixSecondsToIso(question.dateCreate);

    const caseData = {
      id: nextQuestionId,
      url: normalizeQuestionUrl(question, locationObject),
      title: utils.normalizeWhitespace(question.title),
      questionText: utils.htmlToPlainText(question.text),
      publishedAt,
      city: utils.normalizeWhitespace(question.city && question.city.name),
      category: {
        name: utils.normalizeWhitespace(question.category && question.category.name),
        path: question.category && typeof question.category.url === "string"
          ? [question.category.url]
          : []
      },
      answersCount: normalizedAnswers.answersCount,
      answers: normalizedAnswers.answers,
      attachments,
      clientAttachments,
      status: null,
      platformState: {
        answered: Boolean(question.answered),
        canIChat: question.canIChat == null ? null : Boolean(question.canIChat),
        isPaid: question.labels && question.labels.isPaid != null
          ? Boolean(question.labels.isPaid)
          : null,
        isClosed: Boolean(question.labels && question.labels.isClosed),
        isCanceled: Boolean(question.labels && question.labels.isCanceled),
        isPrivate: question.labels && question.labels.isPrivate != null
          ? question.labels.isPrivate
          : null,
        isUrgent: Boolean(question.labels && question.labels.isUrgent)
      }
    };

    [
      ["title", caseData.title],
      ["questionText", caseData.questionText],
      ["publishedAt", caseData.publishedAt],
      ["city", caseData.city],
      ["category", caseData.category.name],
      ["platformState.isPaid", caseData.platformState.isPaid]
    ].forEach(([field, value]) => {
      diagnostics.push(diag(
        field,
        value !== null && value !== undefined && value !== ""
          ? "OK"
          : "NOT_FOUND"
      ));
    });

    return {
      matched: true,
      caseData,
      diagnostics
    };
  }

  extractor.extractQuestionIdFromLocation = extractQuestionIdFromLocation;
  extractor.extractNextDataCase = extractNextDataCase;
})(globalThis);

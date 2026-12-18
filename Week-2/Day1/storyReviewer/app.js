const storyInput = document.querySelector("#story-key");
const reviewButton = document.querySelector(".review-button");
const reviewButtonLabel = reviewButton.querySelector("span");
const reviewCard = document.querySelector("#review-workspace");
const storyInputWrap = document.querySelector(".story-input-wrap");
const validationMessage = document.querySelector("#input-validation-message");
const progressStatus = document.querySelector(".progress-status");
const formattedResponse = document.querySelector("#formatted-response");
const completionBadge = document.querySelector("#completion-badge");
const errorTitle = document.querySelector("#error-title");
const errorMessage = document.querySelector("#error-message");
const connectionBadge = document.querySelector("#connection-badge");
const connectionLabel = document.querySelector("#connection-label");
const storiesChecked = document.querySelector("#stories-checked");
const averageQualityScore = document.querySelector("#average-quality-score");
const jiraSyncStatus = document.querySelector("#jira-sync-status");

const progressMessages = [
  "Reading story key...",
  "Contacting Jira API...",
  "Evaluating description clarity...",
  "Synthesizing recommendations...",
];

let progressInterval = null;
const metricsStorageKey = "storymind-review-metrics";

function loadMetrics() {
  try {
    const storedMetrics = JSON.parse(
      window.localStorage.getItem(metricsStorageKey) || "{}",
    );
    return {
      count: Number(storedMetrics.count) || 0,
      totalScore: Number(storedMetrics.totalScore) || 0,
    };
  } catch {
    return { count: 0, totalScore: 0 };
  }
}

function updateMetrics(resultText) {
  const metrics = loadMetrics();
  const scoreMatches = [...resultText.matchAll(
    /(?:score|rating)[^0-9]*(\d+)\s*(?:\/\s*(\d+))?/gi,
  )];
  const scores = scoreMatches
    .map((match) => {
      const score = Number(match[1]);
      const maximum = Number(match[2] || 100);
      return maximum > 0 ? Math.round((score / maximum) * 100) : null;
    })
    .filter((score) => score !== null);
  const overallScore = scores.length
    ? Math.round(scores.reduce((total, score) => total + score, 0) / scores.length)
    : null;

  metrics.count += 1;
  if (overallScore !== null) {
    metrics.totalScore += overallScore;
  }

  window.localStorage.setItem(metricsStorageKey, JSON.stringify(metrics));
  renderMetrics(metrics);
}

function renderMetrics(metrics = loadMetrics()) {
  storiesChecked.textContent = String(metrics.count);
  averageQualityScore.textContent =
    metrics.count > 0
      ? `${Math.round(metrics.totalScore / metrics.count)}%`
      : "--";
}

function setConnectionStatus(isConnected) {
  connectionBadge.classList.toggle("is-disconnected", !isConnected);
  connectionBadge.setAttribute(
    "aria-label",
    isConnected ? "n8n connected" : "n8n disconnected",
  );
  connectionLabel.textContent = isConnected
    ? "n8n Connected"
    : "n8n Disconnected";
  jiraSyncStatus.textContent = isConnected ? "Active" : "Offline";
}

async function checkConnection() {
  try {
    const response = await fetch("/n8n-health", {
      headers: { Accept: "application/json, text/plain" },
    });
    setConnectionStatus(response.ok);
  } catch {
    setConnectionStatus(false);
  }
}

function resetCardState() {
  reviewCard.classList.remove(
    "is-loading",
    "is-error",
    "is-result",
    "is-shaking",
  );
  completionBadge.classList.remove("is-visible");
}

function escapeHtml(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function formatInlineMarkdown(value) {
  let formatted = escapeHtml(value);
  formatted = formatted.replace(/\\(&lt;|&gt;)/g, "$1");
  formatted = formatted.replace(/&lt;br\s*\/?&gt;/gi, "<br>");
  formatted = formatted.replace(/`([^`]+)`/g, "<code>$1</code>");
  formatted = formatted.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  formatted = formatted.replace(/__([^_]+)__/g, "<strong>$1</strong>");
  formatted = formatted.replace(/(^|[^*])\*([^*]+)\*/g, "$1<em>$2</em>");
  return formatted;
}

function isTableSeparator(line) {
  const normalized = line.trim().replace(/^\||\|$/g, "");
  const cells = normalized.split("|").map((cell) => cell.trim());
  return (
    cells.length > 0 &&
    cells.every((cell) => /^:?-{3,}:?$/.test(cell))
  );
}

function renderTable(lines, startIndex) {
  if (
    startIndex + 1 >= lines.length ||
    !lines[startIndex].includes("|") ||
    !isTableSeparator(lines[startIndex + 1])
  ) {
    return null;
  }

  const parseCells = (line) =>
    (() => {
      let trimmedLine = line.trim();
      if (trimmedLine.startsWith("|")) {
        trimmedLine = trimmedLine.slice(1);
      }
      if (trimmedLine.endsWith("|")) {
        trimmedLine = trimmedLine.slice(0, -1);
      }
      return trimmedLine
        .split("|")
        .map((cell) => formatInlineMarkdown(cell.trim()));
    })();

  const rawHeaders = (() => {
    let trimmedLine = lines[startIndex].trim();
    trimmedLine = trimmedLine.replace(/^\||\|$/g, "");
    return trimmedLine.split("|").map((cell) => cell.trim());
  })();
  const headers = rawHeaders.map((cell) => formatInlineMarkdown(cell));
  const rows = [];
  let nextIndex = startIndex + 2;
  const isScoreTable =
    rawHeaders.length === 3 &&
    /^parameter$/i.test(rawHeaders[0]) &&
    /score/i.test(rawHeaders[2]);

  while (nextIndex < lines.length) {
    const nextLine = lines[nextIndex].trim();
    if (!nextLine) {
      break;
    }

    if (nextLine.includes("|")) {
      rows.push(parseCells(lines[nextIndex]));
      nextIndex += 1;
      continue;
    }

    if (rows.length > 0 && !/^#{1,3}\s/.test(nextLine) && !/^-{3,}$/.test(nextLine)) {
      rows[rows.length - 1][1] =
        `${rows[rows.length - 1][1]}<br>${formatInlineMarkdown(nextLine)}`;
      nextIndex += 1;
      continue;
    }

    break;
  }

  const headHtml = headers.map((cell) => `<th>${cell}</th>`).join("");
  const bodyHtml = rows
    .map((row) => {
      const cells = row.map((cell, cellIndex) => {
        if (isScoreTable && cellIndex === 2) {
          return `<td class="score-cell"><span class="score-badge">${cell}</span></td>`;
        }
        return `<td>${cell}</td>`;
      });
      return `<tr>${cells.join("")}</tr>`;
    })
    .join("");

  return {
    html: `<table${isScoreTable ? ' class="score-table"' : ""}><thead><tr>${headHtml}</tr></thead><tbody>${bodyHtml}</tbody></table>`,
    nextIndex,
  };
}

function renderMarkdown(markdown) {
  const lines = String(markdown).replace(/\r\n/g, "\n").split("\n");
  const html = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];
    const trimmed = line.trim();

    if (!trimmed) {
      index += 1;
      continue;
    }

    if (/^-{3,}$/.test(trimmed)) {
      html.push('<hr class="review-divider">');
      index += 1;
      continue;
    }

    if (trimmed.startsWith("```")) {
      const code = [];
      index += 1;
      while (index < lines.length && !lines[index].trim().startsWith("```")) {
        code.push(lines[index]);
        index += 1;
      }
      if (index < lines.length) {
        index += 1;
      }
      html.push(`<pre><code>${escapeHtml(code.join("\n"))}</code></pre>`);
      continue;
    }

    const table = renderTable(lines, index);
    if (table) {
      html.push(table.html);
      index = table.nextIndex;
      continue;
    }

    const heading = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (heading) {
      const level = heading[1].length;
      html.push(`<h${level}>${formatInlineMarkdown(heading[2])}</h${level}>`);
      index += 1;
      continue;
    }

    const reviewTitle = trimmed.match(/^(\*\*[^*]+\*\*)\s*$/);
    if (reviewTitle) {
      html.push(
        `<h2 class="review-title">${formatInlineMarkdown(reviewTitle[1])}</h2>`,
      );
      index += 1;
      continue;
    }

    const overallScore = trimmed.match(
      /^\*\*Overall Score:\*\*\s+\*\*(.+?)\*\*\s*$/i,
    );
    if (overallScore) {
      html.push(
        `<div class="overall-score"><span>Overall Score</span><strong>${formatInlineMarkdown(overallScore[1])}</strong></div>`,
      );
      index += 1;
      continue;
    }

    const unordered = trimmed.match(/^[-*]\s+(.+)$/);
    if (unordered) {
      const items = [];
      while (index < lines.length) {
        const item = lines[index].trim().match(/^[-*]\s+(.+)$/);
        if (!item) {
          break;
        }
        items.push(`<li>${formatInlineMarkdown(item[1])}</li>`);
        index += 1;
      }
      html.push(`<ul>${items.join("")}</ul>`);
      continue;
    }

    const ordered = trimmed.match(/^(\d+)\.\s+(.+)$/);
    if (ordered) {
      const items = [];
      while (index < lines.length) {
        const item = lines[index].trim().match(/^\d+\.\s+(.+)$/);
        if (!item) {
          break;
        }
        items.push(`<li>${formatInlineMarkdown(item[1])}</li>`);
        index += 1;
      }
      html.push(`<ol>${items.join("")}</ol>`);
      continue;
    }

    const hasHardBreak = / {2}$/.test(line);
    html.push(
      `<p>${formatInlineMarkdown(trimmed)}${hasHardBreak ? "<br>" : ""}</p>`,
    );
    index += 1;
  }

  return html.join("");
}

function setLoading(isLoading) {
  storyInput.disabled = isLoading;
  reviewButton.disabled = isLoading;
  reviewButtonLabel.textContent = isLoading ? "Analyzing..." : "Review Story";
  reviewCard.classList.toggle("is-loading", isLoading);
}

function startProgressTicker() {
  let index = 0;
  progressStatus.textContent = progressMessages[index];
  progressInterval = window.setInterval(() => {
    index = (index + 1) % progressMessages.length;
    progressStatus.textContent = progressMessages[index];
  }, 1500);
}

function stopProgressTicker() {
  if (progressInterval !== null) {
    window.clearInterval(progressInterval);
    progressInterval = null;
  }
}

function extractResponseText(value, depth = 0) {
  if (depth > 8 || value === null || value === undefined) {
    return "";
  }

  if (typeof value === "string") {
    return value.trim();
  }

  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }

  if (Array.isArray(value)) {
    return value
      .map((item) => extractResponseText(item, depth + 1))
      .filter(Boolean)
      .join("\n\n");
  }

  if (typeof value === "object") {
    const preferredKeys = [
      "review",
      "output",
      "text",
      "response",
      "analysis",
      "content",
      "body",
      "result",
      "data",
      "message",
    ];

    for (const key of preferredKeys) {
      if (Object.prototype.hasOwnProperty.call(value, key)) {
        const extracted = extractResponseText(value[key], depth + 1);
        if (extracted) {
          return extracted;
        }
      }
    }

    try {
      return JSON.stringify(value);
    } catch {
      return "";
    }
  }

  return "";
}

async function readResponse(response) {
  const responseText = await response.text();

  if (!responseText.trim()) {
    return "";
  }

  try {
    return extractResponseText(JSON.parse(responseText));
  } catch {
    return responseText.trim();
  }
}

function showValidationError() {
  storyInputWrap.classList.add("is-invalid");
  validationMessage.textContent =
    "Please enter a valid Jira story key, such as TES-1.";

  resetCardState();
  reviewCard.classList.add("is-shaking");
  storyInput.focus();

  window.setTimeout(() => {
    reviewCard.classList.remove("is-shaking");
  }, 450);
}

function clearValidationError() {
  storyInputWrap.classList.remove("is-invalid");
  validationMessage.textContent = "";
}

function showConnectionError(message) {
  errorTitle.textContent = "Unable to complete analysis";
  errorMessage.textContent = message;
  reviewCard.classList.remove("is-loading", "is-result");
  reviewCard.classList.add("is-error");

  window.requestAnimationFrame(() => {
    reviewCard.classList.remove("is-error");
    void reviewCard.offsetWidth;
    reviewCard.classList.add("is-error");
  });
}

async function submitReview() {
  const storyKey = storyInput.value.trim();

  if (!storyKey) {
    showValidationError();
    return;
  }

  clearValidationError();
  resetCardState();
  setLoading(true);
  startProgressTicker();

  const selectedModules = Array.from(
    document.querySelectorAll(".module-option input:checked"),
  ).map((checkbox) => checkbox.parentElement.textContent.trim());

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 30000);

  try {
    const response = await fetch("/webhook/userstory_reviewer", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/plain",
      },
      body: JSON.stringify({
        storyKey,
        modules: selectedModules,
      }),
      signal: controller.signal,
    });

    const responseText = await readResponse(response);

    if (!response.ok) {
      throw new Error(
        responseText ||
          `The server returned HTTP ${response.status}. Please try again.`,
      );
    }

    stopProgressTicker();
    reviewCard.classList.remove("is-loading");
    setLoading(false);
    formattedResponse.innerHTML = renderMarkdown(
      responseText || "The webhook completed without returning an analysis.",
    );
    updateMetrics(responseText);
    reviewCard.classList.add("is-result");
    window.requestAnimationFrame(() => {
      completionBadge.classList.add("is-visible");
    });
  } catch (error) {
    stopProgressTicker();
    setLoading(false);

    if (error.name === "AbortError") {
      showConnectionError(
        "The request timed out after 30 seconds. Please try again.",
      );
    } else if (error instanceof TypeError) {
      showConnectionError(
        "The server is unreachable. Check the n8n webhook connection and try again.",
      );
    } else {
      showConnectionError(
        error.message || "An unexpected server error occurred. Please try again.",
      );
    }
  } finally {
    window.clearTimeout(timeoutId);
  }
}

reviewButton.addEventListener("click", submitReview);

storyInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    submitReview();
  }
});

storyInput.addEventListener("input", () => {
  if (storyInput.value.trim()) {
    clearValidationError();
  }
});

renderMetrics();
checkConnection();

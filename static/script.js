// ==========================================================================
// YOLO Person Detection Web — Complete Frontend Logic
// ==========================================================================

(() => {
  "use strict";

  // ---- Constants ----
  const TIMEOUT_MS = 30_000;
  const STORAGE_KEY = "yolo_detect_history";
  const THEME_KEY = "yolo_theme";

  // ---- DOM refs ----
  const $ = (id) => document.getElementById(id);

  // Header
  const themeToggle = $("themeToggle");

  // Input tabs
  const inputTabs = document.querySelectorAll(".input-tab");
  const uploadMode = $("uploadMode");
  const cameraMode = $("cameraMode");

  // Upload
  const dropZone = $("dropZone");
  const fileInput = $("fileInput");
  const browseBtn = $("browseBtn");
  const fileList = $("fileList");
  const batchActions = $("batchActions");
  const batchDetectBtn = $("batchDetectBtn");
  const clearFilesBtn = $("clearFilesBtn");

  // Camera
  const cameraVideo = $("cameraVideo");
  const captureBtn = $("captureBtn");
  const cameraStopBtn = $("cameraStopBtn");

  // Conf
  const confSlider = $("confSlider");
  const confValue = $("confValue");

  // Preview
  const previewSection = $("previewSection");
  const previewImg = $("previewImg");
  const detectBtn = $("detectBtn");
  const cancelPreviewBtn = $("cancelPreviewBtn");

  // Loading
  const loadingSection = $("loadingSection");
  const loadingText = $("loadingText");
  const loadingProgress = $("loadingProgress");
  const cancelDetectBtn = $("cancelDetectBtn");

  // Results
  const resultsSection = $("resultsSection");
  const faceBadge = $("faceBadge");
  const resultImg = $("resultImg");
  const elapsedMs = $("elapsedMs");
  const resultConf = $("resultConf");
  const resultBoxes = $("resultBoxes");
  const downloadImgBtn = $("downloadImgBtn");
  const downloadJsonBtn = $("downloadJsonBtn");
  const downloadCsvBtn = $("downloadCsvBtn");
  const newImageBtn = $("newImageBtn");

  // Error
  const errorBanner = $("errorBanner");

  // History
  const historyPanel = $("historyPanel");
  const historyEmpty = $("historyEmpty");
  const clearHistoryBtn = $("clearHistoryBtn");

  // ---- State ----
  let currentFile = null;         // single-file mode
  let batchFiles = [];            // batch-file mode
  let batchMode = false;
  let lastResult = null;          // latest detection result data
  let history = [];               // all past detections
  let abortCtrl = null;
  let cameraStream = null;
  let isDetecting = false;
  let historyIdCounter = 0;

  // ---- Theme (dark / light) ----
  function getPreferredTheme() {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved) return saved;
    return window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark" : "light";
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    themeToggle.textContent = theme === "dark" ? "\u2600\ufe0f" : "\ud83c\udf19";
    localStorage.setItem(THEME_KEY, theme);
  }

  function toggleTheme() {
    const current = document.documentElement.getAttribute("data-theme") || "light";
    applyTheme(current === "dark" ? "light" : "dark");
  }

  // Init theme
  applyTheme(getPreferredTheme());

  themeToggle.addEventListener("click", toggleTheme);

  // Listen for system theme changes
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", (e) => {
    if (!localStorage.getItem(THEME_KEY)) {
      applyTheme(e.matches ? "dark" : "light");
    }
  });

  // ---- Helpers ----
  function show(...els) { els.forEach((el) => el && el.removeAttribute("hidden")); }
  function hide(...els) { els.forEach((el) => el && el.setAttribute("hidden", "")); }

  function showError(msg) {
    errorBanner.textContent = msg;
    show(errorBanner);
  }

  function hideError() { hide(errorBanner); }

  function formatTime(ts) {
    const d = new Date(ts);
    return d.toLocaleString("zh-CN", { month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit" });
  }

  function getConf() { return parseFloat(confSlider.value); }

  // ---- Input mode tabs ----
  inputTabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      if (isDetecting) return;
      inputTabs.forEach((t) => t.classList.remove("active"));
      tab.classList.add("active");
      const mode = tab.dataset.mode;
      if (mode === "upload") {
        hide(cameraMode);
        show(uploadMode);
        stopCamera();
      } else {
        hide(uploadMode);
        show(cameraMode);
        startCamera();
      }
      resetPreviewAndResults();
    });
  });

  // ---- Camera ----
  async function startCamera() {
    try {
      cameraStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      cameraVideo.srcObject = cameraStream;
    } catch (err) {
      showError("无法打开摄像头: " + err.message);
    }
  }

  function stopCamera() {
    if (cameraStream) {
      cameraStream.getTracks().forEach((t) => t.stop());
      cameraStream = null;
    }
    cameraVideo.srcObject = null;
  }

  captureBtn.addEventListener("click", () => {
    if (!cameraStream) {
      showError("摄像头未启动");
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.width = cameraVideo.videoWidth || 640;
    canvas.height = cameraVideo.videoHeight || 480;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(cameraVideo, 0, 0);
    canvas.toBlob((blob) => {
      if (!blob) { showError("截图失败"); return; }
      const file = new File([blob], `camera_${Date.now()}.jpg`, { type: "image/jpeg" });
      batchMode = false;
      currentFile = file;
      previewFile(file);
      // Switch to upload tab visually
      inputTabs.forEach((t) => t.classList.remove("active"));
      document.querySelector('.input-tab[data-mode="upload"]').classList.add("active");
      hide(cameraMode);
      show(uploadMode);
      stopCamera();
    }, "image/jpeg", 0.92);
  });

  cameraStopBtn.addEventListener("click", stopCamera);

  // ---- Upload (single & batch) ----
  browseBtn.addEventListener("click", (e) => { e.stopPropagation(); fileInput.click(); });
  dropZone.addEventListener("click", () => fileInput.click());

  fileInput.addEventListener("change", () => {
    if (fileInput.files.length) handleFiles(fileInput.files);
  });

  // Drag & drop
  dropZone.addEventListener("dragover", (e) => { e.preventDefault(); dropZone.classList.add("drag-over"); });
  dropZone.addEventListener("dragleave", () => dropZone.classList.remove("drag-over"));
  dropZone.addEventListener("drop", (e) => {
    e.preventDefault();
    dropZone.classList.remove("drag-over");
    if (e.dataTransfer.files.length) handleFiles(e.dataTransfer.files);
  });

  function handleFiles(files) {
    const validFiles = [];
    for (const f of files) {
      if (!f.type.startsWith("image/")) continue;
      if (f.size > 10 * 1024 * 1024) continue;
      validFiles.push(f);
    }
    if (!validFiles.length) {
      showError("没有有效的图片文件（JPG/PNG/WebP，≤10MB）");
      return;
    }

    if (validFiles.length === 1) {
      // Single file mode
      batchMode = false;
      batchFiles = [];
      currentFile = validFiles[0];
      hide(fileList, batchActions);
      previewFile(currentFile);
    } else {
      // Batch mode
      batchMode = true;
      currentFile = null;
      batchFiles = validFiles;
      renderBatchList();
      hide(previewSection, resultsSection);
      show(fileList, batchActions);
      dropZone.classList.add("has-files");
    }
  }

  function renderBatchList() {
    fileList.innerHTML = "";
    batchFiles.forEach((f, i) => {
      const div = document.createElement("div");
      div.className = "file-list-item";
      div.dataset.index = i;
      div.innerHTML =
        `<span class="file-icon">\ud83d\udcf7</span>
         <span class="file-name">${f.name}</span>
         <span class="file-status pending">待检测</span>`;
      div.addEventListener("click", () => {
        // Preview this file
        batchMode = false;
        currentFile = f;
        previewFile(f);
        hide(fileList, batchActions);
      });
      fileList.appendChild(div);
    });
    updateBatchProgress();
  }

  function updateBatchProgress() {
    const items = fileList.querySelectorAll(".file-list-item");
    let done = 0;
    items.forEach((item) => {
      const status = item.querySelector(".file-status");
      if (status.classList.contains("done") || status.classList.contains("error")) done++;
    });
    const total = items.length;
    if (done === total) {
      batchDetectBtn.textContent = "\ud83d\udd0d 批量检测";
      batchDetectBtn.disabled = false;
    }
  }

  function setFileStatus(index, status, text) {
    const item = fileList.querySelector(`[data-index="${index}"]`);
    if (!item) return;
    const el = item.querySelector(".file-status");
    el.className = "file-status " + status;
    el.textContent = text;
  }

  // ---- Batch detect ----
  batchDetectBtn.addEventListener("click", async () => {
    if (isDetecting || !batchFiles.length) return;
    hideError();
    batchDetectBtn.disabled = true;
    batchDetectBtn.textContent = "\u23f3 检测中…";

    for (let i = 0; i < batchFiles.length; i++) {
      const f = batchFiles[i];
      setFileStatus(i, "detecting", "检测中…");
      // Highlight current
      document.querySelectorAll(".file-list-item").forEach((el) => el.classList.remove("active"));
      const currentItem = fileList.querySelector(`[data-index="${i}"]`);
      if (currentItem) currentItem.classList.add("active");

      const result = await runSingleDetection(f);
      if (result === null) {
        // Cancelled or error
        setFileStatus(i, "error", "已取消");
        break;
      }
      if (result.success) {
        setFileStatus(i, "done", `\u2714 ${result.person_count}人`);
        // Add to history
        addHistory(result, f.name);
      } else {
        setFileStatus(i, "error", `\u2716 ${result.error || "失败"}`);
      }
      updateBatchProgress();
    }

    batchDetectBtn.textContent = "\ud83d\udd0d 批量检测";
    batchDetectBtn.disabled = false;
    document.querySelectorAll(".file-list-item").forEach((el) => el.classList.remove("active"));

    // Show last result
    if (lastResult) displayResult(lastResult);
  });

  clearFilesBtn.addEventListener("click", () => {
    batchFiles = [];
    batchMode = false;
    currentFile = null;
    hide(fileList, batchActions);
    resetPreviewAndResults();
  });

  // ---- Preview ----
  function previewFile(file) {
    currentFile = file;
    const reader = new FileReader();
    reader.onload = (e) => {
      previewImg.src = e.target.result;
      hide(loadingSection, resultsSection, errorBanner);
      show(previewSection);
    };
    reader.readAsDataURL(file);
  }

  cancelPreviewBtn.addEventListener("click", () => {
    resetPreviewAndResults();
    hide(previewSection);
  });

  // ---- Single detect ----
  detectBtn.addEventListener("click", async () => {
    if (!currentFile || isDetecting) return;
    hideError();
    const result = await runSingleDetection(currentFile);
    if (result === null) return;
    if (result.success) {
      displayResult(result);
      addHistory(result, currentFile.name);
    } else {
      showError(result.error || "检测失败");
      show(previewSection);
    }
  });

  // ---- Core detection runner ----
  async function runSingleDetection(file) {
    if (isDetecting) return null;
    isDetecting = true;

    // Cancel previous request
    if (abortCtrl) abortCtrl.abort();
    abortCtrl = new AbortController();

    const timeoutId = setTimeout(() => {
      abortCtrl.abort();
    }, TIMEOUT_MS);

    hide(previewSection, resultsSection, errorBanner);
    show(loadingSection);
    loadingText.textContent = "正在运行 YOLO 模型检测中…";
    hide(loadingProgress);
    show(cancelDetectBtn);

    const formData = new FormData();
    formData.append("image", file);
    formData.append("conf", getConf().toString());

    let result = null;

    try {
      const resp = await fetch("/detect", {
        method: "POST",
        body: formData,
        signal: abortCtrl.signal,
      });
      result = await resp.json();
      if (!resp.ok || !result.success) {
        result = { success: false, error: result.error || "检测失败" };
      }
    } catch (err) {
      if (err.name === "AbortError") {
        result = { success: false, error: "请求超时或已取消", timedOut: true };
      } else {
        result = { success: false, error: "网络请求失败，请重试" };
      }
    } finally {
      clearTimeout(timeoutId);
      hide(loadingSection, cancelDetectBtn);
      isDetecting = false;
      abortCtrl = null;
    }

    lastResult = result;
    return result;
  }

  // ---- Cancel detect ----
  cancelDetectBtn.addEventListener("click", () => {
    if (abortCtrl) {
      abortCtrl.abort();
      abortCtrl = null;
    }
  });

  // ---- Display result ----
  function displayResult(data) {
    if (!data.success) {
      // Show retry
      hide(resultsSection);
      let msg = data.error || "检测失败";
      if (data.timedOut) {
        msg = "\u23f0 请求超时（超过30秒），点击重试";
      }
      showError(msg);
      show(previewSection);
      return;
    }

    resultImg.src = data.annotated_image + "?t=" + Date.now(); // cache bust
    elapsedMs.textContent = `${data.elapsed_ms} ms`;
    resultConf.textContent = data.conf_used ?? getConf();
    const count = data.person_count;
    resultBoxes.textContent = count > 0 ? `${data.detections.length} 个` : "无";

    faceBadge.textContent = count > 0 ? `${count} 个人体` : "未检测到人体";
    faceBadge.className = "badge " + (count > 0 ? "success" : "empty");

    hideError();
    hide(previewSection, loadingSection);
    show(resultsSection);
  }

  // ---- Download & Export ----
  downloadImgBtn.addEventListener("click", () => {
    if (!lastResult || !lastResult.success) return;
    const imgUrl = lastResult.annotated_image;
    const a = document.createElement("a");
    a.href = imgUrl;
    a.download = `detection_${Date.now()}.jpg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  });

  downloadJsonBtn.addEventListener("click", () => {
    if (!lastResult || !lastResult.success) return;
    const data = {
      person_count: lastResult.person_count,
      elapsed_ms: lastResult.elapsed_ms,
      confidence_threshold: lastResult.conf_used ?? getConf(),
      detections: lastResult.detections,
      timestamp: new Date().toISOString(),
    };
    downloadText(JSON.stringify(data, null, 2), "detection_data.json", "application/json");
  });

  downloadCsvBtn.addEventListener("click", () => {
    if (!lastResult || !lastResult.success) return;
    const rows = [["x", "y", "w", "h", "confidence", "label"]];
    lastResult.detections.forEach((d) => {
      rows.push([d.x, d.y, d.w, d.h, d.confidence, d.label]);
    });
    const csv = rows.map((r) => r.join(",")).join("\n");
    downloadText(csv, `detection_${Date.now()}.csv`, "text/csv;charset=utf-8");
  });

  function downloadText(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  // ---- New image ----
  newImageBtn.addEventListener("click", resetAll);

  function resetPreviewAndResults() {
    hide(previewSection, loadingSection, resultsSection, errorBanner);
    previewImg.src = "";
    resultImg.src = "";
    lastResult = null;
  }

  function resetAll() {
    resetPreviewAndResults();
    currentFile = null;
    batchMode = false;
    batchFiles = [];
    fileInput.value = "";
    hide(fileList, batchActions);
    dropZone.classList.remove("has-files", "drag-over");
  }

  // ---- History ----
  function loadHistory() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        history = JSON.parse(raw);
        historyIdCounter = history.length;
      } else {
        history = [];
        historyIdCounter = 0;
      }
    } catch {
      history = [];
      historyIdCounter = 0;
    }
    renderHistory();
  }

  function saveHistory() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(history));
    } catch { /* ignore storage full */ }
  }

  function addHistory(data, fileName) {
    const entry = {
      id: ++historyIdCounter,
      timestamp: Date.now(),
      fileName: fileName || "unknown",
      personCount: data.person_count,
      elapsedMs: data.elapsed_ms,
      confUsed: data.conf_used ?? getConf(),
      annotatedImage: data.annotated_image,
      detections: data.detections,
    };
    history.unshift(entry);
    // Keep max 50 entries
    if (history.length > 50) history.length = 50;
    saveHistory();
    renderHistory();
  }

  function renderHistory() {
    historyPanel.innerHTML = "";

    if (!history.length) {
      show(historyEmpty);
      hide(clearHistoryBtn);
      historyPanel.appendChild(historyEmpty);
      return;
    }

    hide(historyEmpty);
    show(clearHistoryBtn);

    history.forEach((entry) => {
      const div = document.createElement("div");
      div.className = "history-item";
      div.dataset.id = entry.id;
      div.innerHTML =
        `<img class="history-thumb" src="${entry.annotatedImage}?t=${entry.timestamp}" alt="" loading="lazy">
         <div class="history-info">
           <div class="hi-title">${entry.fileName}</div>
           <div class="hi-meta">${entry.personCount} 人 · ${formatTime(entry.timestamp)}</div>
         </div>`;
      div.addEventListener("click", () => {
        // View this history entry
        document.querySelectorAll(".history-item").forEach((el) => el.classList.remove("active"));
        div.classList.add("active");

        // Reconstruct result data from history
        lastResult = {
          success: true,
          person_count: entry.personCount,
          detections: entry.detections,
          annotated_image: entry.annotatedImage,
          elapsed_ms: entry.elapsedMs,
          conf_used: entry.confUsed,
        };
        displayResult(lastResult);
        // Remove "no person" badge
        batchMode = false;
      });
      historyPanel.appendChild(div);
    });
  }

  clearHistoryBtn.addEventListener("click", () => {
    if (confirm("确定清空所有检测历史记录？")) {
      history = [];
      saveHistory();
      renderHistory();
    }
  });

  // ---- Init ----
  loadHistory();
  resetAll();
})();

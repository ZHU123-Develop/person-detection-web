// ==========================================================================
// YOLO Person Detection Web — Frontend JS
// ==========================================================================

(() => {
  // DOM refs
  const dropZone = document.getElementById("dropZone");
  const fileInput = document.getElementById("fileInput");
  const browseBtn = document.getElementById("browseBtn");
  const previewSection = document.getElementById("previewSection");
  const previewImg = document.getElementById("previewImg");
  const detectBtn = document.getElementById("detectBtn");
  const loadingSection = document.getElementById("loadingSection");
  const resultsSection = document.getElementById("resultsSection");
  const faceBadge = document.getElementById("faceBadge");
  const resultImg = document.getElementById("resultImg");
  const elapsedMs = document.getElementById("elapsedMs");
  const newImageBtn = document.getElementById("newImageBtn");
  const errorBanner = document.getElementById("errorBanner");

  let currentFile = null;
  let abortCtrl = null;

  // ---- Helpers ----

  function show(...els) {
    els.forEach((el) => el.removeAttribute("hidden"));
  }

  function hide(...els) {
    els.forEach((el) => el.setAttribute("hidden", ""));
  }

  function resetUI() {
    hide(previewSection, loadingSection, resultsSection, errorBanner);
    previewImg.src = "";
    resultImg.src = "";
    errorBanner.textContent = "";
    currentFile = null;
    fileInput.value = "";
    dropZone.classList.remove("drag-over");
  }

  function showError(msg) {
    errorBanner.textContent = msg;
    show(errorBanner);
  }

  // ---- State: idle -> preview ----

  // Click browse -> trigger file picker
  browseBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    fileInput.click();
  });
  dropZone.addEventListener("click", () => fileInput.click());

  fileInput.addEventListener("change", () => {
    if (fileInput.files.length) handleFile(fileInput.files[0]);
  });

  // Drag & drop
  dropZone.addEventListener("dragover", (e) => {
    e.preventDefault();
    dropZone.classList.add("drag-over");
  });

  dropZone.addEventListener("dragleave", () => {
    dropZone.classList.remove("drag-over");
  });

  dropZone.addEventListener("drop", (e) => {
    e.preventDefault();
    dropZone.classList.remove("drag-over");
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  });

  function handleFile(file) {
    if (!file.type.startsWith("image/")) {
      showError("请上传图片文件");
      return;
    }
    // Client-side file size check (10 MB)
    if (file.size > 10 * 1024 * 1024) {
      showError("图片不能超过 10 MB");
      return;
    }
    currentFile = file;

    // Preview
    const reader = new FileReader();
    reader.onload = (e) => {
      previewImg.src = e.target.result;
      hide(loadingSection, resultsSection, errorBanner);
      show(previewSection);
    };
    reader.readAsDataURL(file);
  }

  // ---- State: preview -> loading -> results ----

  detectBtn.addEventListener("click", async () => {
    if (!currentFile) return;

    // Cancel any in-flight request
    if (abortCtrl) abortCtrl.abort();
    abortCtrl = new AbortController();

    hide(previewSection, resultsSection, errorBanner);
    show(loadingSection);

    const formData = new FormData();
    formData.append("image", currentFile);

    try {
      const resp = await fetch("/detect", {
        method: "POST",
        body: formData,
        signal: abortCtrl.signal,
      });

      const data = await resp.json();

      if (!resp.ok || !data.success) {
        showError(data.error || "检测失败");
        show(previewSection);
        hide(loadingSection);
        return;
      }

      renderResults(data);
    } catch (err) {
      if (err.name === "AbortError") return;
      showError("请求失败，请重试");
      show(previewSection);
    } finally {
      hide(loadingSection);
    }
  });

  function renderResults(data) {
    resultImg.src = data.annotated_image;
    elapsedMs.textContent = `${data.elapsed_ms} ms`;

    const count = data.person_count;
    faceBadge.textContent = count > 0 ? `${count} 个人体` : "未检测到人体";
    faceBadge.className = "badge " + (count > 0 ? "success" : "empty");

    hide(errorBanner);
    show(resultsSection);
  }

  // ---- State: results -> idle ----

  newImageBtn.addEventListener("click", resetUI);
})();
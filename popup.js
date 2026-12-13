//Define the elements in the popup
const container = document.getElementById("downloader-container");
const selectAllButton = document.getElementById("select-all-btn");
const selectedCount = document.getElementById("selected-count");
const downloadButton = document.getElementById("download-btn");
const downloadLabel = document.getElementById("download-label");
const status = document.getElementById("status");
const preview = document.getElementById("hover-preview");
const previewImage = document.getElementById("preview-image");

let entries = [];
let downloading = false;

function setEmptyMessage(message) {
  const element = document.createElement("div");
  element.className = "empty-message";
  element.textContent = message;
  container.replaceChildren(element);
}

async function renderImageTabs(tabs) {
  const candidates = tabs.filter(tab => urlExists(URL.parse(tab.url)));
  const matches = await Promise.all(candidates.map(tab =>
    isImageUrl(tab.url) || isPageImage(tab)
  ));
  container.replaceChildren();
  entries = candidates.filter((tab, index) => matches[index]).map(createImageEntry);
  if (!entries.length) setEmptyMessage("No image tabs found in this window.");
  updateSelected();

  // Limit simultaneous tab captures and image decodes.
  const lanes = Array.from({ length: 3 }, () => Promise.resolve());
  entries.forEach((entry, index) => {
    const lane = index % lanes.length;
    entry.ready = lanes[lane].then(() => loadPreview(entry));
    lanes[lane] = entry.ready;
  });
}

function createImageEntry(tab) {
  const tile = document.createElement("label");
  tile.className = "downloader-item";
  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.setAttribute("aria-label", `Select ${imageFilename(tab.url)}`);

  const thumbnail = document.createElement("img");
  thumbnail.className = "thumbnail";
  thumbnail.alt = "";
  thumbnail.hidden = true;
  const placeholder = document.createElement("span");
  placeholder.className = "thumbnail-placeholder";
  placeholder.textContent = "Loading preview";

  const entry = { tab, tile, checkbox, thumbnail, placeholder };
  checkbox.addEventListener("change", updateSelected);
  checkbox.addEventListener("focus", () => showPreview(entry));
  checkbox.addEventListener("blur", () => {
    if (!tile.matches(":hover")) hidePreview();
  });
  tile.addEventListener("mouseenter", () => showPreview(entry));
  tile.addEventListener("mouseleave", () => {
    if (!checkbox.matches(":focus-visible")) hidePreview();
  });
  tile.append(checkbox, thumbnail, placeholder);
  container.append(tile);
  return entry;
}

async function loadPreview(entry) {
  try {
    entry.file = await loadTabImage(entry.tab, entry.thumbnail);
    entry.placeholder.hidden = true;
    entry.thumbnail.hidden = false;
    if (entry.tile.matches(":hover") || entry.checkbox.matches(":focus-visible")) {
      showPreview(entry);
    }
  } catch (error) {
    entry.error = error.message;
    entry.placeholder.textContent = "Preview unavailable";
    entry.placeholder.title = error.message;
  }
}

function showPreview(entry) {
  if (!entry.file) {
    hidePreview();
    return;
  }
  previewImage.src = entry.file.previewUrl;
  preview.hidden = false;
}

function hidePreview() {
  preview.hidden = true;
  previewImage.removeAttribute("src");
}

function updateSelected() {
  const count = entries.filter(entry => entry.checkbox.checked).length;
  selectedCount.textContent = `${count} selected`;
  downloadButton.disabled = downloading || count === 0;
  selectAllButton.disabled = downloading || entries.length === 0;
  selectAllButton.textContent = entries.length > 0 && count === entries.length
    ? "Deselect all" : "Select all";
}

function toggleSelectAll() {
  const shouldSelect = entries.some(entry => !entry.checkbox.checked);
  entries.forEach(entry => { entry.checkbox.checked = shouldSelect; });
  updateSelected();
}

function addFilesToZip(zip, files) {
  const usedNames = new Set();
  for (const file of files) {
    const dot = file.filename.lastIndexOf(".");
    const base = file.filename.slice(0, dot);
    const extension = file.filename.slice(dot);
    let filename = file.filename;
    let suffix = 2;
    while (usedNames.has(filename.toLowerCase())) {
      filename = `${base}-${suffix++}${extension}`;
    }
    usedNames.add(filename.toLowerCase());
    zip.file(filename, file.blob);
  }
}

async function startDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  try {
    await chrome.downloads.download({ url, filename, conflictAction: "uniquify" });
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
  // Keep the blob alive while Brave opens the download.
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

async function handleDownload() {
  const selected = entries.filter(entry => entry.checkbox.checked);
  if (!selected.length || downloading) return;

  downloading = true;
  entries.forEach(entry => { entry.checkbox.disabled = true; });
  updateSelected();
  downloadLabel.textContent = "Preparing…";
  status.textContent = "";

  try {
    await Promise.all(selected.map(entry => entry.ready));
    const files = selected.flatMap(entry => entry.file ? [entry.file] : []);
    if (!files.length) {
      const reasons = [...new Set(selected.map(entry => entry.error))].join(", ");
      status.textContent = `No images available. ${reasons}.`;
      return;
    }

    if (selected.length === 1) {
      await startDownload(files[0].blob, files[0].filename);
      status.textContent = "Image download started.";
    } else {
      const zip = new JSZip();
      addFilesToZip(zip, files);
      const archive = await zip.generateAsync({ type: "blob" });
      await startDownload(archive, "images.zip");
      const skipped = selected.length - files.length;
      status.textContent = `ZIP download started with ${files.length} of ${selected.length} images.`
        + (skipped ? ` ${skipped} unavailable.` : "");
    }
  } catch (error) {
    status.textContent = `Download could not start. ${error.message}`;
  } finally {
    downloading = false;
    entries.forEach(entry => { entry.checkbox.disabled = false; });
    downloadLabel.textContent = "Download";
    updateSelected();
  }
}

selectAllButton.addEventListener("click", toggleSelectAll);
downloadButton.addEventListener("click", handleDownload);

chrome.windows.getCurrent({ populate: true })
  .then(windowInfo => renderImageTabs(windowInfo.tabs || []))
  .catch(() => setEmptyMessage("Error loading tabs."));

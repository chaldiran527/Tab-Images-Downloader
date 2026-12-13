const imageExtensions = new Map([
  ["image/png", ".png"],
  ["image/jpeg", ".jpg"],
  ["image/jpg", ".jpg"],
  ["image/gif", ".gif"],
  ["image/webp", ".webp"],
  ["image/svg+xml", ".svg"],
  ["image/bmp", ".bmp"],
  ["image/x-ms-bmp", ".bmp"],
  ["image/x-icon", ".ico"],
  ["image/vnd.microsoft.icon", ".ico"],
  ["image/avif", ".avif"]
]);

function urlExists(url) {
  return url && ["http:", "https:", "file:"].includes(url.protocol);
}

async function isPageImage(tab) {
 //alert(document.body.firstElementChild.tagName)
  try {
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId: tab.id},
      func: () => document.contentType.startsWith("image/")
    });
    return injection?.result === true;    
  } catch { // A script injection fails if the tab is restricted or the page is not fully loaded.
    return false;
  }
}

function isImageUrl(value) {
  const url = URL.parse(value);
  if (!urlExists(url)) return false;
  // if (!isImage(url)) return false;

  const imageFormats = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "ico", "avif"]);

  const pathMatch = url.pathname.match(/\.(png|jpe?g|gif|webp|svg|bmp|ico|avif)$/i);
  const queryFormat = url.searchParams.get("format")?.toLowerCase() || url.searchParams.get('fm')?.toLowerCase() || null;


  return urlExists(url) && ["http:", "https:", "file:"].includes(url.protocol) 
    && (pathMatch || imageFormats.has(queryFormat));

}

function imageFilename(url, type) {
  const pathname = new URL(url).pathname;
  const filename = pathname.slice(pathname.lastIndexOf("/") + 1);
  let decoded = filename;
  try {
    decoded = decodeURIComponent(filename);
  } catch {
    // Keep the URL spelling if the filename contains invalid escapes.
  }
  const clean = decoded.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").replace(/[. ]+$/, "");
  const originalExtension = clean.match(/\.[^.]+$/)?.[0] || "";
  const extension = imageExtensions.get(type);
  if (!extension) return clean || "image";
  const sameType = originalExtension.toLowerCase() === extension
    || (extension === ".jpg" && originalExtension.toLowerCase() === ".jpeg");
  let base = (originalExtension ? clean.slice(0, -originalExtension.length) : clean) || "image";
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(base)) base = "_" + base;
  return base + (sameType ? originalExtension : extension);
}

function mimeHeader(headers, name) {
  const unfolded = headers.replace(/\r?\n[ \t]+/g, " ");
  return unfolded.match(new RegExp(`^${name}:[ \\t]*(.*)$`, "im"))?.[1].trim() || "";
}

function withoutFragment(url) {
  const parsed = URL.parse(url);
  if (!parsed) return null;
  parsed.hash = "";
  return parsed.href;
}

// Tab capture stores
async function imageFromArchive(archive, tabUrl) {
  const text = await archive.text();
  const headerEnd = /\r?\n\r?\n/.exec(text);
  if (!headerEnd) return null;
  const contentType = mimeHeader(text.slice(0, headerEnd.index), "Content-Type");
  const boundaryMatch = contentType.match(/;\s*boundary\s*=\s*(?:"([^"]+)"|([^\s;]+))/i);
  if (!boundaryMatch) return null;

  const boundary = boundaryMatch[1] || boundaryMatch[2];
  const escapedBoundary = boundary.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const delimiter = new RegExp(`^--${escapedBoundary}(?:--)?[ \\t]*\\r?$`, "m");
  const expectedUrl = withoutFragment(tabUrl);
  const parts = text.slice(headerEnd.index + headerEnd[0].length).split(delimiter);

  for (const part of parts.slice(1)) {
    const section = part.replace(/^\r?\n/, "");
    const separator = /\r?\n\r?\n/.exec(section);
    if (!separator) continue;
    const headers = section.slice(0, separator.index);
    const type = mimeHeader(headers, "Content-Type").split(";")[0].trim().toLowerCase();
    const location = mimeHeader(headers, "Content-Location");
    if (!imageExtensions.has(type) || withoutFragment(location) !== expectedUrl) continue;

    const encoding = mimeHeader(headers, "Content-Transfer-Encoding").toLowerCase();
    const body = section.slice(separator.index + separator[0].length).replace(/\r?\n$/, "");
    let bytes;
    if (encoding === "base64") {
      bytes = Uint8Array.from(atob(body.replace(/\s/g, "")), char => char.charCodeAt(0));
    } else if (encoding === "quoted-printable") {
      const decoded = body.replace(/=\r?\n/g, "").replace(/=([\da-f]{2})/gi,
        (_, hex) => String.fromCharCode(parseInt(hex, 16)));
      bytes = Uint8Array.from(decoded, char => char.charCodeAt(0));
    } else {
      continue;
    }
    return new Blob([bytes], { type });
  }
  return null;
}

async function validateImage(blob, url, thumbnail) {
  if (!blob || !blob.size || !imageExtensions.has(blob.type)) {
    throw new Error("Response was not an image");
  }
  const previewUrl = URL.createObjectURL(blob);
  thumbnail.src = previewUrl;
  try {
    await thumbnail.decode();
  } catch {
    thumbnail.removeAttribute("src");
    URL.revokeObjectURL(previewUrl);
    throw new Error("Image data could not be decoded");
  }
  return { blob, previewUrl, filename: imageFilename(url, blob.type) };
}

async function loadTabImage(tab, thumbnail) {
  try {
    const archive = await chrome.pageCapture.saveAsMHTML({ tabId: tab.id });
    const capturedImage = archive && await imageFromArchive(archive, tab.url);
    if (capturedImage) return await validateImage(capturedImage, tab.url, thumbnail);
  } catch {
    // Some tabs cannot be captured, try original URL through the browser.
  }

  let response;
  let blob;
  const signal = AbortSignal.timeout(15000);
  try {
    response = await fetch(tab.url, { credentials: "include", signal });
    if (response.ok) blob = await response.blob();
  } catch {
    throw new Error(signal.aborted ? "Image request timed out" : "Image request failed");
  }
  if (!response.ok) {
    throw new Error(response.status === 403 ? "403 Forbidden" : `HTTP ${response.status}`);
  }
  const type = blob.type.split(";")[0].trim();
  return validateImage(blob.slice(0, blob.size, type), tab.url, thumbnail);
}

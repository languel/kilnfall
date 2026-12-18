import { renderStudies } from "./asl.js";
// Same catalog fields and #tag convention as Threeditor's asset browser.
export const base = "https://languel.github.io/mediatheque/";
const fold = (s) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
function asset(path) {
  if (!path) return null;
  const url = new URL(path, base);
  return url.href.startsWith(base) ? url.href : null;
}
export function record(r) {
  const path = r.video_media || r.media;
  const media = /\.(mp4|webm|m4v|ogv)$/i.test(path) ? asset(path) : null;
  const terms = [
    r.id,
    r.title,
    r.parent_title,
    r.summary,
    r.date,
    r.credit,
    r.kind,
    ...["keywords", "creators", "tags", "collections", "demos"].flatMap(
      (k) => r[k] || [],
    ),
  ];
  return {
    ...r,
    media,
    thumb: asset(r.poster || r.thumb),
    page: base + "#/" + encodeURIComponent(r.id.split("/")[0]),
    terms: fold(terms.join(" ")),
  };
}
export function matches(r, query, tags, all) {
  const has = (t) => r.tags?.includes(t);
  return (
    (all || !!r.media) &&
    tags.every(has) &&
    fold(query)
      .trim()
      .split(/\s+/)
      .every((t) => (t.startsWith("#") ? has(t.slice(1)) : r.terms.includes(t)))
  );
}
let catalog;
export function loadCatalog() {
  return (catalog ??= fetch(base + "catalog.json", {
    signal: AbortSignal.timeout(12000),
  })
    .then(async (res) => {
      if (!res.ok) throw Error();
      return (await res.json())
        .map(record)
        .sort(
          (a, b) =>
            Number(b.tags?.includes("solo")) - Number(a.tags?.includes("solo")),
        );
    })
    .catch(() => {
      catalog = null;
      throw Error("Médiathèque unavailable. Retry or open a local file.");
    }));
}
export function videoPicker(select) {
  const $ = (id) => document.getElementById(id);
  const dialog = $("videoPicker"),
    grid = $("catalogGrid"),
    query = $("catalogQuery"),
    status = $("catalogStatus"),
    scope = $("catalogScope");
  const facets = [...dialog.querySelectorAll("[data-tag]")];
  let records;
  function draw() {
    if (!records) return;
    const tags = facets
      .filter((b) => b.ariaPressed === "true")
      .map((b) => b.dataset.tag);
    const rows = records.filter((r) =>
      matches(r, query.value, tags, scope.value === "all"),
    );
    grid.replaceChildren();
    grid.scrollTop = 0;
    status.textContent = rows.length
      ? rows.length +
        " of " +
        records.length +
        " entries · " +
        rows.filter((r) => r.media).length +
        " playable"
      : "No matches. Try removing a filter.";
    for (const r of rows) {
      const card = document.createElement(r.media ? "button" : "a");
      if (r.media)
        card.onclick = () => {
          dialog.close();
          select(r);
        };
      else {
        card.href = r.page;
        card.target = "_blank";
        card.rel = "noopener";
      }
      card.title = [
        r.summary,
        r.credit,
        r.media ? "Use as video" : "View in Médiathèque",
      ]
        .filter(Boolean)
        .join("\n");
      const thumb = document.createElement("div");
      if (r.thumb) {
        const img = new Image();
        img.alt = "";
        img.loading = "lazy";
        img.src = r.thumb;
        thumb.append(img);
      } else thumb.textContent = r.kind;
      const title = document.createElement("strong"),
        meta = document.createElement("small");
      title.textContent = r.title;
      meta.textContent = [
        r.type === "clip" ? "Clip" : r.kind,
        r.duration ? Math.round(r.duration * 10) / 10 + "s" : null,
        r.rights?.license,
        !r.media ? "View ↗" : null,
      ]
        .filter(Boolean)
        .join(" · ");
      card.append(thumb, title, meta);
      grid.append(card);
    }
  }
  async function load() {
    $("retryCatalog").hidden = true;
    status.textContent = "Loading catalog…";
    try {
      records = await loadCatalog();
      draw();
    } catch (e) {
      status.textContent = e.message;
      $("retryCatalog").hidden = false;
    }
  }
  renderStudies($("aslGrid"), (entry) => {
    dialog.close();
    select(entry);
  });
  const catalogParts = dialog.querySelectorAll(
    ".catalogSearch, .facets[data-filter], .catalogInfo, #catalogGrid",
  );
  function library(asl) {
    $("catalogTab").ariaPressed = String(!asl);
    $("aslTab").ariaPressed = String(asl);
    $("aslPanel").hidden = !asl;
    for (const el of catalogParts) el.hidden = asl;
    if (!asl) {
      query.focus();
      if (!records) load();
    }
  }
  $("aslTab").onclick = () => library(true);
  $("catalogTab").onclick = () => library(false);
  $("file").onclick = () => {
    dialog.showModal();
    library(
      !$("aslPanel").hidden ||
        new URLSearchParams(location.search).get("clip")?.startsWith("asl-") ===
          true,
    );
  };
  $("retryCatalog").onclick = load;
  $("closePicker").onclick = () => dialog.close();
  $("openLocal").onclick = () => $("pick").click();
  query.oninput = scope.onchange = draw;
  for (const b of facets)
    b.onclick = () => {
      b.ariaPressed = String(b.ariaPressed !== "true");
      draw();
    };
  $("clearCatalog").onclick = () => {
    query.value = "";
    scope.value = "video";
    for (const b of facets) b.ariaPressed = "false";
    draw();
    query.focus();
  };
}

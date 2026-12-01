import { Marked, Tokenizer } from "marked";
import markedFootnote from "marked-footnote";
import DOMPurify from "dompurify";

const escape = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

const rawId = /^p_[0-9a-zA-Z_-]+$/;
const sourceDate = (captured) => {
  const date = captured ? new Date(captured) : null;
  return date && !Number.isNaN(date.getTime())
    ? date.toLocaleDateString(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
      })
    : "";
};

/** Stored link text can be a page ID (connected memoirs, names with ':'), so a
 * resolved target's title is the label; a bare ID is never shown as one. */
function wikiLabel(text, target) {
  if (target) return target.title || target.name || "Linked page";
  const label = text.split("|").at(-1);
  return rawId.test(label) ? "Unavailable page" : label;
}

/** Name each cited source, show one entry per footnote however often it is
 * cited, and keep adjacent markers visibly separate. */
function presentFootnotes(fragment, citations) {
  // An older server sends no citations; its source IDs then stay as stored.
  const sources = citations && new Map(citations.map((c) => [c.label, c.source]));
  const refs = [...fragment.querySelectorAll('a[id^="footnote-ref-"]')];
  for (const a of refs) {
    const sup = a.parentElement;
    const previous = sup?.previousSibling;
    if (
      sup?.tagName === "SUP" &&
      previous?.nodeName === "SUP" &&
      previous.querySelector('a[id^="footnote-ref-"]')
    ) {
      const separator = document.createElement("span");
      separator.className = "footnote-separator";
      separator.textContent = ",";
      sup.prepend(separator);
    }
  }
  for (const li of fragment.querySelectorAll('section.footnotes li[id^="footnote-"]')) {
    let label = li.id.slice("footnote-".length);
    try {
      label = decodeURIComponent(label);
    } catch {}
    const backs = [...li.querySelectorAll('a[href^="#footnote-ref-"]')];
    for (const extra of backs.slice(1)) {
      const space = extra.previousSibling;
      if (space?.nodeType === 3 && !space.textContent.trim()) space.remove();
      extra.remove();
    }
    if (backs.length > 1) {
      const count = document.createElement("span");
      count.className = "footnote-count";
      count.textContent = ` · cited ${backs.length} times`;
      backs[0].after(count);
    }
    const first = li.querySelector("p")?.firstChild;
    const m = first?.nodeType === 3 && /^\s*(s_[a-zA-Z0-9_-]+)/.exec(first.textContent);
    if (!m || !sources) continue;
    const source = sources.get(label);
    const name = document.createElement(source ? "cite" : "span");
    name.className = source ? "source-title" : "unavailable-link";
    name.textContent = source ? source.title || "Untitled source" : "Source unavailable";
    const parts = [name];
    const date = sourceDate(source?.captured);
    if (date) {
      const time = document.createElement("span");
      time.className = "source-date";
      time.textContent = ` · ${date}`;
      parts.push(time);
    }
    first.textContent = first.textContent.slice(m[0].length);
    first.before(...parts);
  }
}

/** Parse actual Markdown, then sanitize. Wiki links resolve only through the
 * server's authorized metadata; never infer another memoir from a title. */
export function renderMarkdown(markdown, links = [], citations) {
  const targets = new Map();
  for (const link of links) {
    const raw = markdown.slice(link.start, link.end);
    // Core returns the entire [[...]] span. Also accept text as an exact label.
    targets.set(raw, link.target);
    targets.set(link.text, link.target);
    const wiki = /\[\[([^\]]+)\]\]/.exec(raw);
    if (wiki) {
      targets.set(wiki[0], link.target);
      targets.set(wiki[1], link.target);
    }
  }
  const parser = new Marked({ gfm: true, breaks: false });
  parser.use(markedFootnote());
  parser.use({
    extensions: [
      {
        name: "memoirWiki",
        level: "inline",
        start: (src) => src.indexOf("[["),
        tokenizer(src) {
          const m = /^\[\[([^\]\n]+)\]\]/.exec(src);
          return m ? { type: "memoirWiki", raw: m[0], text: m[1] } : undefined;
        },
        renderer(token) {
          const target = targets.get(token.raw) ?? targets.get(token.text);
          const label = wikiLabel(token.text, target);
          if (target?.memoir)
            return `<span class="foreign-link" title="${escape(`In ${target.memoir.name || "another memoir"}; open that memoir to read it`)}">${escape(label)}</span>`;
          return target
            ? `<a href="#page=${encodeURIComponent(target.id)}" data-page="${escape(target.id)}">${escape(label)}</a>`
            : `<span class="unavailable-link" title="This link is outside this memoir or unavailable">${escape(label)}</span>`;
        },
      },
    ],
    tokenizer: {
      // GFM autolinks run to the next space, so "…/notes.[^a]" would swallow
      // the footnote marker into the URL. End the URL before the marker.
      url(src) {
        const word = /^\S*/.exec(src)[0],
          at = word.search(/\[\^[^\]\s]+\]/);
        return at > 0 ? Tokenizer.prototype.url.call(this, src.slice(0, at)) : false;
      },
    },
    renderer: {
      image({ href, text }) {
        return /^https?:\/\//i.test(href)
          ? `<a href="${escape(href)}">${escape(text || "View image")}</a>`
          : escape(text || "Image");
      },
    },
  });
  const safe = DOMPurify.sanitize(parser.parse(markdown), {
    USE_PROFILES: { html: true },
    FORBID_TAGS: [
      "img",
      "video",
      "audio",
      "source",
      "iframe",
      "form",
      "input",
      "button",
      "style",
    ],
    FORBID_ATTR: ["style", "src", "srcset"],
    ALLOW_DATA_ATTR: false,
    ADD_ATTR: ["data-page"],
  });
  const fragment = document.createElement("div");
  fragment.innerHTML = safe;
  // Only generated wiki links can request a page, even if a page contains HTML.
  const ids = new Set(
    links.filter((x) => x.target && !x.target.memoir).map((x) => x.target.id),
  );
  for (const a of fragment.querySelectorAll("a")) {
    const href = a.getAttribute("href") || "";
    if (
      a.dataset.page &&
      (!ids.has(a.dataset.page) ||
        href !== `#page=${encodeURIComponent(a.dataset.page)}`)
    )
      delete a.dataset.page;
    if (href.startsWith("#")) continue;
    if (!/^https?:\/\//i.test(href) && !/^mailto:/i.test(href)) {
      a.removeAttribute("href");
      continue;
    }
    a.target = "_blank";
    a.rel = "noopener noreferrer";
  }
  presentFootnotes(fragment, citations);
  return fragment.innerHTML;
}

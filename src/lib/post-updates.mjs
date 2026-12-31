import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

/* Compare the words in the body, excluding YAML, whitespace, punctuation,
   case and changes to link destinations. A reflow or a typo is not a new
   edition. A small edit that changes the meaning can set `updated` directly. */
function words(markdown) {
  return markdown.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "")
    .replace(/https?:\/\/[^\s)]+/g, "")
    .toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? [];
}

function substantialEdit(before, after) {
  const previous = words(before);
  const current = words(after);
  if (!previous.length || !current.length) return false;
  const counts = new Map();
  for (const word of previous) counts.set(word, (counts.get(word) ?? 0) + 1);
  let shared = 0;
  for (const word of current) {
    if (counts.get(word) > 0) {
      counts.set(word, counts.get(word) - 1);
      shared++;
    }
  }
  // Require a paragraph of changed words, or a larger rewrite on long posts.
  const length = Math.max(previous.length, current.length);
  return length - shared >= Math.max(30, length * 0.05);
}

/**
 * Read newest first. Additions include bulk imports, renames and the root
 * of a shallow checkout. Never give these a modification date, or reuse
 * history from an older article that occupied the same filename.
 * @param {string} log
 * @param {(sha: string) => string} readBlob
 * @returns {Map<string, Date>}
 */
export function postUpdatesFromLog(log, readBlob) {
  const updates = new Map();
  const finished = new Set();
  for (const entry of log.split("\0")) {
    if (!entry) continue;
    const [header, ...files] = entry.split("\n");
    const [timestamp, subject] = header.split("\t");
    const date = new Date(timestamp);
    const maintenance = /^(style|chore|refactor|build|ci)(\(.*?\))?!?:/i.test(subject);
    for (const line of files) {
      const match = /^:\d+ \d+ ([0-9a-f]+) ([0-9a-f]+) ([AMD])\tcontent\/posts\/([^/]+)\.md$/.exec(line);
      if (!match) continue;
      const [, before, after, status, id] = match;
      if (finished.has(id)) continue;
      if (status !== "M") {
        finished.add(id);
        continue;
      }
      if (maintenance || !(date.getTime() <= Date.now())) continue;
      if (substantialEdit(readBlob(before), readBlob(after))) {
        updates.set(id, date);
        finished.add(id);
      }
    }
  }
  return updates;
}

function readHistory() {
  const cwd = process.env.BLOG_DIR ?? "./content/blog";
  if (!existsSync(join(cwd, ".git"))) return new Map();
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 8 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
  try {
    const log = git("log", "--format=%x00%aI%x09%s", "--no-merges", "--no-renames", "--raw", "--no-abbrev", "--", "content/posts");
    return postUpdatesFromLog(log, (sha) => git("cat-file", "blob", sha));
  } catch {
    // A source archive or a checkout without local Git objects can still build.
    console.warn("Blog history unavailable. Using only explicit publication and update dates.");
    return new Map();
  }
}

let history;

/**
 * @param {{ id: string, data: { date: Date, updated?: Date } }} post
 * @returns {Date | undefined}
 */
export function postModifiedTime({ id, data }) {
  const date = data.updated ?? (history ??= readHistory()).get(id.replace(/\.md$/, ""));
  return date && date > data.date && date.getTime() <= Date.now() ? date : undefined;
}

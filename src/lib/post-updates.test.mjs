import assert from "node:assert/strict";
import { test } from "node:test";
import { postModifiedTime, postUpdatesFromLog } from "./post-updates.mjs";

const original = "---\ntitle: First edition\n---\n\nA short article.";
const rewritten = original + " " + Array.from({ length: 60 }, (_, i) => "example" + i).join(" ");
const blobs = { aa: original, bb: rewritten, cc: rewritten + " Typo." };
const file = (before, after, id = "note", status = "M") =>
  `:100644 100644 ${before} ${after} ${status}\tcontent/posts/${id}.md\n`;
const commit = (day, rows, subject = "docs: revise article") =>
  `\0${day}T08:30:00+02:00\t${subject}\n\n${rows}`;
const read = (log) => postUpdatesFromLog(log, (id) => blobs[id]);

test("tracks the latest substantial body edit, ignoring later typos and site-wide style work", () => {
  const log = commit("2024-06-14", file("aa", "bb"), "style(posts): format") +
    commit("2024-06-13", file("bb", "cc")) +
    commit("2024-06-12", file("aa", "bb") + file("bb", "cc", "other")) +
    commit("2024-06-11", file("bb", "aa"));
  const dates = read(log);
  assert.equal(dates.size, 1);
  assert.equal(dates.get("note").toISOString(), "2024-06-12T06:30:00.000Z");
});

test("imports and recreated paths never inherit an older file's history", () => {
  const log = commit("2024-06-12", file("00", "bb", "note", "A") + file("00", "bb", "new", "A")) +
    commit("2024-06-11", file("aa", "bb"));
  assert.equal(read(log).size, 0);
  assert.equal(read("").size, 0);
});

test("metadata, reflow, URL changes and future timestamps cannot refresh a post", () => {
  const revised = "---\r\ntitle: " + rewritten.repeat(2).replaceAll("---", "") + "\r\n---\r\n\r\nA SHORT\narticle! https://example.com/" + "a/".repeat(90);
  const changes = postUpdatesFromLog(commit("2024-06-11", file("aa", "bb")), (id) => id === "aa" ? original : revised);
  assert.equal(changes.size, 0);
  assert.equal(read(commit("2999-01-01", file("aa", "bb"))).size, 0);
});

test("explicit dates take precedence and must be after publication", () => {
  const date = new Date("2024-06-11T08:00:00Z");
  const explicit = (updated) => postModifiedTime({ id: "note", data: { date, updated } });
  assert.equal(explicit(date), undefined);
  assert.equal(explicit(new Date("2024-05-01")), undefined);
  assert.equal(explicit(new Date("2999-01-01")), undefined);
  const updated = new Date("2024-06-16T08:00:00Z");
  assert.equal(explicit(updated), updated);
});

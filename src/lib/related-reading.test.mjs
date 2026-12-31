import assert from "node:assert/strict";
import { test } from "node:test";
import { relatedArticles, relatedReading } from "./related-reading.mjs";

const slug = "rewriting-docker-image-registries-with-kyverno";
const folder = "leaving-docker-hub-one-namespace-at-a-time";
const note = `/blog/posts/${slug}/`;
const study = `/case-studies/${folder}/`;
const posts = [{ id: `2024-12-23-${slug}.md`, data: { aliases: [] } }];
const studies = [{ folder, aliases: [] }];

test("the Kyverno tutorial points to its migration story with meaningful anchor text", () => {
  const link = relatedReading(note, "", posts, studies);
  assert.equal(link.href, study);
  assert.match(link.text, /rewrite policy/);
});

test("a rename on either side keeps the link on the canonical URL", () => {
  const renamedPosts = [{ id: "2024-12-23-image-rewrites", data: { aliases: [slug] } }];
  const renamedStudies = [{ folder: "image-migration", aliases: [folder] }];
  const link = relatedReading("/blog/posts/image-rewrites/", "", renamedPosts, renamedStudies);
  assert.equal(link.href, "/case-studies/image-migration/");
});

test("no recommendation for a missing target, unpaired article or existing link", () => {
  assert.equal(relatedReading(note, "", posts, []), undefined);
  assert.equal(relatedReading("/blog/posts/new/", "", posts, studies), undefined);
  assert.equal(relatedReading(note, `See [the migration](${study}).`, posts, studies), undefined);
});

test("case studies can point forward to a subsequent note", () => {
  const followup = [{ id: "2026-12-30-moving-kyverno-policies-to-cel", data: { aliases: [] } }];
  const link = relatedReading(study, undefined, followup, studies);
  assert.equal(link.href, "/blog/posts/moving-kyverno-policies-to-cel/");
});

test("related articles omit adjacent navigation, existing links and unrelated posts", () => {
  const records = [
    "setting-up-pull-through-cache-repositories-in-aws-ecr",
    "unrelated",
    slug,
    "moving-kyverno-policies-to-cel",
    "other",
  ].map((id, i) => ({ id, data: { title: id, date: new Date(i), aliases: [] } }));
  const first = records[0].id;
  const href = `/blog/posts/${first}/`;
  assert.deepEqual(relatedArticles(note, "", records), [{ href, title: first }]);
  assert.deepEqual(relatedArticles(note, `[ECR](${href})`, records), []);
  assert.deepEqual(relatedArticles("/blog/posts/unrelated/", "", records), []);
});

test("no recommendation repeats a contextual link even if two topics overlap", () => {
  const records = [
    "generating-terraform-providers-with-terramate",
    "other",
    "one-terraform-module-for-provider-credentials",
    "another",
    "access-aws-from-cicd-with-oidc-federation",
  ].map((id, i) => ({ id, data: { title: id, date: new Date(i), aliases: [] } }));
  const current = `/blog/posts/${records[2].id}/`;
  assert.deepEqual(relatedArticles(current, "", records).map((article) => article.title), [records[0].id]);
});

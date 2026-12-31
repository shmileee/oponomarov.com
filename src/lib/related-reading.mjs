import { slugForPostId } from "./post-routes.mjs";

// A historical link, deliberately pinned to the last revision before removal.
export const openCodeNote = "/blog/posts/opencode-tmux-notifications/";
export const openCodeManual = "https://github.com/shmileee/dotfiles/blob/d4f62cc6f96c152455ea68df44ca7eec75f428e7/docs/content/opencode.md";

const note = (slug) => `/blog/posts/${slug}/`;
const study = (slug) => `/case-studies/${slug}/`;

const mirrors = study("leaving-docker-hub-one-namespace-at-a-time");
const reviews = study("making-infrastructure-changes-boring");
const monorepo = study("turning-a-terraform-repository-into-a-product");
const layout = note("structuring-a-terraform-monorepo-with-terramate");
const provider = study("fixing-and-hosting-a-terraform-provider-fork");
const updates = study("dependency-updates-from-quarterly-panic-to-background-noise");
const oidc = note("access-aws-from-cicd-with-oidc-federation");
const constraints = note("terraform-version-constraints-striking-the-right-balance");
const releases = note("semantic-release-in-a-busy-monorepo");
const cel = note("moving-kyverno-policies-to-cel");
const plans = note("planning-terramate-stacks-in-atlantis-without-generated-code");
const atlantis = note("generating-atlantis-config-from-terramate-stacks");
const shallow = note("shallow-clones-and-registries-for-terraform-modules");
const credentials = note("one-terraform-module-for-provider-credentials");
const providers = note("generating-terraform-providers-with-terramate");
const mise = note("mise-faster-smarter-tool-versioning");
const migration = note("migrating-terraform-stacks-to-terramate-with-an-agent");
const explorer = note("building-an-interactive-tui-for-terramate-stacks");
const ecr = note("setting-up-pull-through-cache-repositories-in-aws-ecr");
const rewriting = note("rewriting-docker-image-registries-with-kyverno");
const generators = note("demystifying-argocd-applicationsets-pt1");
const sources = note("demystifying-argocd-applicationsets-pt2");
const teams = note("generating-terraform-for-teams-from-one-json-file");
const hooks = note("save-yourself-from-formatting-hell");

/* Each connection answers one question the current article leaves open.
   The lead and link text form a sentence in the article's reading column. */
const connections = [
  [rewriting, mirrors,
    "The migration case study explains", "why we kept the rewrite policy after updating the manifests"],
  [ecr, mirrors,
    "With the ECR mirrors in place, we could", "move workloads off Docker Hub one namespace at a time"],
  [cel, mirrors,
    "For the history behind the Docker Hub policy, see", "how the registry migration worked before CEL"],
  [hooks, study("a-feedback-loop-measured-in-milliseconds"),
    "After adopting these checks, we", "cut formatting time for 50 files from 356 to 74 milliseconds"],
  [mise, study("one-tool-version-everywhere"),
    "The next step was to", "use the same tool versions on developer laptops and CI runners"],
  [teams, study("team-setup-as-one-pull-request"),
    "The case study follows", "one team definition through review, provisioning, and alert routing"],
  [layout, monorepo,
    "The layout was one part of", "making a repository with hundreds of Terraform stacks easier to navigate"],
  [explorer, monorepo,
    "The case study includes", "a recording of the stack explorer in action"],
  [migration, monorepo,
    "The wider migration started with", "moving Terraform state out of Git and into S3"],
  [atlantis, reviews,
    "Once Atlantis knows what to plan, the next question is", "how reviewers approve and apply the change"],
  [plans, reviews,
    "The case study shows", "how reviewers use Atlantis to preview and apply changes from a pull request"],
  [sources, reviews,
    "We used Argo CD’s rendered manifests to", "show reviewers a Kubernetes diff before merging a pull request"],
  [oidc, provider,
    "One release workflow uses GitHub OIDC to", "publish a Terraform provider with signed checksums"],
  [constraints, provider,
    "A fork gave us a reason to", "pin the exact version of a patched Terraform provider"],
  [releases, updates,
    "Predictable release tags made it possible to", "automate updates to internal modules with Renovate"],

  [credentials, oidc,
    "If the secrets live in AWS, a CI job can", "assume an IAM role with a short-lived OIDC token"],
  [shallow, layout,
    "If the stacks and modules can change together, a simpler option is to", "reference local modules by relative path in a Terramate monorepo"],
  [providers, atlantis,
    "The same stack metadata can also", "generate the Atlantis configuration for each stack"],

  [mirrors, cel,
    "When we moved the rewrite policy to CEL, we saw", "an unexpected spike in Kyverno events"],
  [reviews, plans,
    "For a closer look at plan selection, see", "how Atlantis identifies the Terramate stacks affected by a change"],
  [provider, oidc,
    "The release job gets its AWS permissions through", "an OIDC trust policy for GitHub Actions"],
  [monorepo, releases,
    "When release jobs run in parallel, timing matters. See", "how two successful CI runs produced only one GitHub release"],
  [updates, constraints,
    "The versions an update can select depend on", "how Terraform constraints and lock files interact"],
];

/**
 * Resolve both ends against the current content, including renamed slugs.
 * A removed target or a link the author already supplied needs no extra line.
 * @param {string} href
 * @param {string | undefined} body
 * @param {readonly {id: string, data: {aliases: readonly string[]}}[]} posts
 * @param {readonly {folder: string, aliases: readonly string[]}[]} studies
 */
export function relatedReading(href, body, posts, studies) {
  /** @type {Map<string, string>} */
  const routes = new Map();
  for (const post of posts) {
    const slug = slugForPostId(post.id);
    for (const name of [slug, ...post.data.aliases]) routes.set(note(name), note(slug));
  }
  for (const { folder, aliases } of studies) {
    for (const name of [folder, ...aliases]) routes.set(study(name), study(folder));
  }
  const pair = connections.find(([from]) => routes.get(from) === href);
  if (!pair) return;
  const [, to, lead, text] = pair;
  const target = routes.get(to);
  if (!target || target === href || body?.includes(target) || body?.includes(to)) return;
  return { href: target, lead, text };
}

/* Deliberately narrower than categories. For instance, a reader interested
   in ECR mirrors gets the Kyverno rollout, not an arbitrary AWS article. */
const topics = [
  [rewriting, cel, ecr],
  [generators, sources, cel],
  [mise, hooks],
  [mise, constraints],
  [constraints, providers],
  [credentials, providers, oidc],
  [credentials, teams, providers],
  [migration, layout, explorer],
  [plans, atlantis, layout, migration, explorer],
  [shallow, plans, atlantis],
  [shallow, releases, layout],
  [note("opencode-tmux-notifications"), note("trying-rune-with-a-macbook-notch-app")],
];

/**
 * @param {string} href
 * @param {string | undefined} body
 * @param {readonly {id: string, data: {aliases: readonly string[], title: string, date: Date}}[]} posts
 */
export function relatedArticles(href, body, posts) {
  const ordered = [...posts].sort((a, b) => b.data.date.valueOf() - a.data.date.valueOf());
  const index = ordered.findIndex((post) => note(slugForPostId(post.id)) === href);
  if (index < 0) return [];
  const inline = relatedReading(href, body, posts, [])?.href;
  const candidates = ordered.map(({ id, data }) => {
    const url = note(slugForPostId(id));
    return { href: url, title: data.title, paths: [url, ...data.aliases.map(note)] };
  });
  /** @type {Map<string, {href: string, title: string}>} */
  const results = new Map();
  for (const topic of topics) {
    if (!candidates[index].paths.some((path) => topic.includes(path))) continue;
    for (const path of topic) {
      const position = candidates.findIndex((post) => post.paths.includes(path));
      // Older and newer articles already have links in the footer.
      if (position === -1 || Math.abs(position - index) <= 1) continue;
      const post = candidates[position];
      if (post.href === inline || post.paths.some((url) => body?.includes(url))) continue;
      results.set(post.href, { href: post.href, title: post.title });
      if (results.size === 2) return [...results.values()];
    }
  }
  return [...results.values()];
}

export const ownerName = "Oleksandr Ponomarov";

export const aboutTitle = `About ${ownerName}`;

export const siteHost = "oponomarov.com";

export const siteOrigin = `https://${siteHost}`;

/** The role the homepage leads with, and the Person's jobTitle in the
    structured data every page carries. */
export const ownerRole = "Senior Platform & Site Reliability Engineer";

/** The owner's profiles elsewhere. The structured data lists them as
    `sameAs`, which is how a search engine or an assistant ties these pages
    to the same person it already knows from GitHub and LinkedIn. */
export const ownerEmail = "contact@oponomarov.com";

export const ownerProfiles = [
  "https://github.com/shmileee",
  "https://www.linkedin.com/in/aleksandr-ponomarov",
  "https://x.com/sqrt16bit",
] as const;

/**
 * The page background of each theme as sRGB hex, for the theme-color meta
 * (browser chrome cannot read a custom property). They mirror
 * --p-zinc-50 and --p-zinc-950 in tokens.css.
 */
export const themeColors = { light: "#fafafa", dark: "#09090b" } as const;

export const sectionNames = {
  portfolio: "Portfolio",
  blog: "Engineering notes",
  dotfiles: "Dotfiles",
  contact: "Contact",
} as const;

export type SiteSection = keyof typeof sectionNames;

const blogTagline = "Practical notes on platform engineering: what I built, what broke, and the trade-offs behind the fix.";

/** The footer's one-line note on a page in no section (the 404). */
export const siteNote = "Case studies, engineering notes, and Dotfiles documentation.";

/** The footer's one-line note per section. */
export const sectionNotes = {
  portfolio: "Case studies from building infrastructure platforms and reliable delivery systems.",
  blog: blogTagline,
  dotfiles: "A reproducible workstation and the reasoning behind it.",
  contact: "One shared contact point for the portfolio, engineering notes, and Dotfiles.",
} as const;

/**
 * Meta descriptions of the engine's own pages (the ones with no content
 * entry behind them). The pages and their Open Graph cards read the same
 * string, so the two can never drift apart.
 */
export const pageDescriptions = {
  about: "I’m a senior platform and site reliability engineer in Wroclaw, Poland. I write about building and running infrastructure with AWS, Kubernetes and Terraform.",
  home: `${ownerRole} sharing case studies and engineering notes on AWS, Kubernetes, Terraform and reliable software delivery.`,
  blog: blogTagline,
  contact: "For roles, collaborations, technical conversations, or questions about something I’ve published, choose the channel that fits.",
} as const;

/** A topic page's description: what is filed there and the newest notes,
    so the snippet says something ("Notes filed under argocd." was 25
    characters and said nothing a search result could use). */
export function categoryDescription(label: string, titles: readonly string[]): string {
  const count = titles.length;
  const lead = `${count} engineering ${count === 1 ? "note" : "notes"} on ${label} by ${ownerName}`;
  /* Two newest titles when they fit a 160-character snippet, else one. */
  for (const take of [2, 1]) {
    const newest = titles.slice(0, take).map((title) => `“${title}”`).join(" and ");
    const text = `${lead}, newest: ${newest}.`;
    if (newest && text.length <= 160) return text;
  }
  return `${lead}.`;
}

/** The document title: the page first, then its section, then the site.
    Ten open tabs, a history list and a search result all show the start of
    the title, and with the site name first they all read "Oleksandr
    Ponomarov - Engineering notes - ..." to the same cut. A hub page (a
    section's own root) has no page title and keeps the name first. */
export function documentTitle(section: SiteSection | undefined, pageTitle?: string) {
  if (section === "portfolio" && pageTitle === aboutTitle) return `About - ${ownerName}`;
  if (section === "portfolio" && !pageTitle) return `${ownerName} - ${ownerRole}`;
  const sectionName = section && sectionNames[section];
  return (pageTitle ? [pageTitle, sectionName, ownerName] : [ownerName, sectionName]).filter(Boolean).join(" - ");
}

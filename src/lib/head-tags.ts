import { absoluteUrl, siteMetadata } from "./site-metadata";

export type HeadTag = {
  tag: "title" | "meta" | "link" | "script";
  attrs?: Record<string, string | boolean>;
  children?: string;
};

export type PageMeta = {
  /** Site-relative path, e.g. "/" or "/services/canva-apps/". */
  path: string;
  title: string;
  description: string;
  jsonLd: Record<string, unknown>;
};

export const PERSON_ID = `${siteMetadata.siteUrl}/#person`;

export function personNode(): Record<string, unknown> {
  return {
    "@type": "Person",
    "@id": PERSON_ID,
    name: siteMetadata.author,
    url: siteMetadata.siteUrl,
    jobTitle: siteMetadata.jobTitle,
    description: siteMetadata.description,
    worksFor: {
      "@type": "Organization",
      name: siteMetadata.worksFor.name,
      url: siteMetadata.worksFor.url,
    },
    sameAs: [...siteMetadata.sameAs],
  };
}

export const homePageMeta: PageMeta = {
  path: "/",
  title: siteMetadata.title,
  description: siteMetadata.description,
  jsonLd: { "@context": "https://schema.org", ...personNode() },
};

const meta = (name: string, content: string): HeadTag => ({
  tag: "meta",
  attrs: { name, content },
});

const property = (name: string, content: string): HeadTag => ({
  tag: "meta",
  attrs: { property: name, content },
});

export function buildHeadTags(page: PageMeta): HeadTag[] {
  const url = absoluteUrl(page.path);
  return [
    { tag: "title", children: page.title },
    meta("description", page.description),
    meta("author", siteMetadata.author),
    { tag: "link", attrs: { rel: "canonical", href: url } },
    property("og:title", page.title),
    property("og:description", page.description),
    property("og:url", url),
    property("og:type", "website"),
    property("og:locale", siteMetadata.locale),
    meta("twitter:card", "summary"),
    meta("twitter:title", page.title),
    meta("twitter:description", page.description),
    {
      tag: "script",
      attrs: { type: "application/ld+json" },
      children: safeJson(page.jsonLd),
    },
  ];
}

export function analyticsTag(token: string): HeadTag {
  return {
    tag: "script",
    attrs: {
      defer: true,
      src: "https://static.cloudflareinsights.com/beacon.min.js",
      "data-cf-beacon": JSON.stringify({ token }),
    },
  };
}

/** JSON that is safe inside a <script>: `<`, `>` and `&` can't end the tag or open a comment. */
export function safeJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026");
}


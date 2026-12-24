import {
    discordRemarkRehypeHandlers,
    remarkDiscord,
    type Resolver,
} from "@purduehackers/discord-markdown-utils";
import type { Element, Root } from "hast";
import rehypeSanitize from "rehype-sanitize";
import rehypeStringify from "rehype-stringify";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { unified } from "unified";
import { visit } from "unist-util-visit";
import { timeName, ZONE } from "./dates";
import type { Mentions } from "./discord";

const date = new Intl.DateTimeFormat("en-US", { timeZone: ZONE, month: "short", day: "2-digit" });

function createResolver(mentions?: Mentions | null): Resolver {
    return {
        async user({ id }) {
            return mentions?.users[id] ?? null;
        },
        async channel({ id }) {
            return mentions?.channels[id] ?? null;
        },
        async role({ id }) {
            return mentions?.roles[id] ?? null;
        },
        async emoji({ id, animated }) {
            return `https://cdn.discordapp.com/emojis/${id}.${animated ? "gif" : "png"}`;
        },
        async timestamp({ date: value }) {
            return date.format(value) + " · " + timeName(value.getTime());
        },
    };
}

export async function renderDiscordMarkdown(content: string, mentions?: Mentions | null) {
    try {
        const processor = unified()
            .use(remarkParse)
            .use(remarkGfm)
            .use(remarkDiscord, { resolver: createResolver(mentions) })
            .use(remarkBreaks)
            .use(remarkRehype, {
                handlers: {
                    ...discordRemarkRehypeHandlers,
                    image: (_, node) => ({ type: "text", value: node.alt ?? "" }),
                    imageReference: (_, node) => ({ type: "text", value: node.alt ?? "" }),
                },
            })
            .use(rehypeGitLinks)
            .use(rehypeSanitize, {
                tagNames: [
                    "p",
                    "br",
                    "strong",
                    "em",
                    "del",
                    "code",
                    "pre",
                    "blockquote",
                    "ol",
                    "ul",
                    "li",
                    "h1",
                    "h2",
                    "h3",
                    "h4",
                    "h5",
                    "h6",
                    "hr",
                    "a",
                    "span",
                    "img",
                    "time",
                ],
                attributes: {
                    a: ["href", "title", ["className", "github-commit"]],
                    ol: ["start"],
                    span: [
                        [
                            "className",
                            "github-repo",
                            "github-sha",
                            "github-file",
                            "github-num",
                            "discord-user",
                            "discord-channel",
                            "discord-role",
                            "discord-command",
                        ],
                        ["style", /^--role-color: #[a-f\d]{6};$/i],
                    ],
                    img: [
                        ["className", "discord-emoji"],
                        "alt",
                        ["src", /^https:\/\/cdn\.discordapp\.com\/emojis\/\d+\.(png|gif)$/],
                    ],
                    time: [["className", "discord-timestamp"], "dateTime"],
                },
                protocols: { href: ["http", "https", "mailto"], src: ["https"] },
            })
            .use(() => (tree: Root) => {
                visit(tree, "element", (node) => {
                    if (node.tagName === "a") node.properties.rel = ["ugc", "noreferrer"];
                });
            })
            .use(rehypeStringify);
        return String(await processor.process(content));
    } catch {
        return content.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    }
}

// Check with me (Kian) before updating these; I fixed some issues in the
// previous ones and want to make sure they don't get re-introduced.
const COMMIT_PATTERN =
    /^https?:\/\/(?<domain>[^/]+)\/(?<user>[^/]+)\/(?<repo>[^/]+)\/commit\/(?<sha>[a-f0-9]+)$/i;
const DIFF_PATTERN =
    /^https?:\/\/(?<domain>[^/]+)\/(?<user>[^/]+)\/(?<repo>[^/]+)\/compare\/(?<from>.+)(?<dots>\.\.\.?)(?<to>.+)$/i;
const ISSUE_PULL_PATTERN =
    /^https?:\/\/(?<domain>[^/]+)\/(?<user>[^/]+)\/(?<repo>[^/]+)\/(?:pull|issues)\/(?<num>\d+)$/i;
const FILE_PATTERN =
    /^https?:\/\/(?<domain>[^/]+)\/(?<user>[^/]+)\/(?<repo>[^/]+)\/(?:tree|blob)\/(?<rev>[^/]+)\/(?<path>.*)$/;
const REPO_PATTERN = /^https?:\/\/(?<domain>[^/]+)\/(?<user>[^/]+)\/(?<repo>[^/]+)$/i;
function rehypeGitLinks() {
    return (tree: Root) => {
        visit(tree, "element", (link: Element) => {
            // Skip non-link elements
            if (link.tagName !== "a") return;

            // Skip elements missing an href
            const href = link.properties.href;
            if (!href || typeof href !== "string") return;

            // Skip elements with content other than simple text
            if (link.children.length !== 1 || link.children[0].type !== "text") return;

            // Skip links with custom text
            const text = link.children[0].value;
            if (text !== href) return;

            const repoName = (domain: string, user: string, repo: string) =>
                domain === "github.com" ? `${user}/${repo}` : `${domain}:${user}/${repo}`;
            let match;
            let newContent: [string, string][];
            if ((match = href.match(COMMIT_PATTERN))) {
                const { domain, user, repo, sha } = match.groups!;
                newContent = [
                    ["github-repo", repoName(domain, user, repo)],
                    ["github-sha", abbreviateRev(sha)],
                ];
            } else if ((match = href.match(DIFF_PATTERN))) {
                const { domain, user, repo, to } = match.groups!;
                // The greedy capture includes the first dot of a three-dot comparison.
                const from = match.groups!.from.replace(/\.$/, "");
                const dots = match.groups!.from.endsWith(".") ? "..." : "..";
                newContent = [
                    ["github-repo", repoName(domain, user, repo)],
                    ["github-sha", `${abbreviateRev(from)}${dots}${abbreviateRev(to)}`],
                ];
            } else if ((match = href.match(ISSUE_PULL_PATTERN))) {
                const { domain, user, repo, num } = match.groups!;
                newContent = [
                    ["github-repo", repoName(domain, user, repo)],
                    ["github-num", `#${num}`],
                ];
            } else if ((match = href.match(FILE_PATTERN))) {
                const { domain, user, repo, rev, path } = match.groups!;
                newContent = [
                    ["github-repo", repoName(domain, user, repo)],
                    ["github-file", `${path}`],
                    ["github-sha", abbreviateRev(rev)],
                ];
            } else if ((match = href.match(REPO_PATTERN))) {
                const { domain, user, repo } = match.groups!;
                newContent = [["github-repo", repoName(domain, user, repo)]];
            } else {
                // Don't affect non-Git links
                return;
            }

            link.properties.className = ["github-commit"];
            link.children = newContent.map(([clazz, text]) => ({
                type: "element",
                tagName: "span",
                properties: { className: [clazz] },
                children: [{ type: "text", value: text }],
            }));
        });
    };
}

function abbreviateRev(rev: string): string {
    if (rev.match(/[0-9a-f]{40}/i)) {
        return rev.slice(0, 7);
    }
    return rev;
}

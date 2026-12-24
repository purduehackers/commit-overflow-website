import {
    discordRemarkRehypeHandlers,
    rehypeGitLinks,
    remarkDiscord,
    type Resolver,
} from "@purduehackers/discord-markdown-utils";
import type { Root } from "hast";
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

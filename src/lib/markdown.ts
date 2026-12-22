import MarkdownIt from "markdown-it";

const md = new MarkdownIt({ html: false, linkify: true, breaks: true });

md.linkify.set({ fuzzyLink: false, fuzzyEmail: false });
md.disable([
    // prevent <img> injection
    "image",
    // not supported by discord
    "table",
    "lheading",
    "hr",
    "code",
    "reference",
    "entity",
]);

// permit only http/https links
md.validateLink = (url) => {
    try {
        const { protocol } = new URL(url.trim());
        return protocol === "http:" || protocol === "https:";
    } catch {
        return false;
    }
};

/*
 * markdown-it does not nest elements, so a recursive implementation is
 * not necessary
 */
md.core.ruler.push("discord", (state) => {
    for (const token of state.tokens) {
        for (const child of token.children ?? []) {
            if (child.type === "link_open") child.attrSet("rel", "ugc noopener noreferrer");
            // discord uses `__` for underline
            if (child.markup === "__") child.tag = "u";
        }
    }
});

export function renderDiscordMarkdown(input: string): string {
    return input ? md.render(input) : "";
}

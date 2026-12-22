import assert from "node:assert/strict";
import { test } from "node:test";
import { renderDiscordMarkdown } from "../src/lib/markdown";

const render = (s: string) => renderDiscordMarkdown(s).trim();
const link = (href: string, text = href) =>
    `<a href="${href}" rel="ugc noopener noreferrer">${text}</a>`;

await test("links work correctly", () => {
    assert.equal(
        render("see [this]( https://example.com/1) and [that](<https://example.com/2>)"),
        `<p>see ${link("https://example.com/1", "this")} and ${link("https://example.com/2", "that")}</p>`,
    );
    assert.equal(
        render("check https://example.com/a and <https://example.com/b>."),
        `<p>check ${link("https://example.com/a")} and ${link("https://example.com/b")}.</p>`,
    );
    assert.equal(
        render("main.rs on github.com for user@example.com"),
        "<p>main.rs on github.com for user@example.com</p>",
    );
});

await test("discord markdown quirks work correctly", () => {
    assert.equal(
        render("**bold** *italic* __under__ ~~strike~~ `code`"),
        "<p><strong>bold</strong> <em>italic</em> <u>under</u> <s>strike</s> <code>code</code></p>",
    );
    assert.equal(
        render("___under italic___ and my_snake_case"),
        "<p><em><u>under italic</u></em> and my_snake_case</p>",
    );
    assert.equal(render("line one\nline two"), "<p>line one<br>\nline two</p>");
    assert.equal(
        render("```ts\nconst x = **1** < 2;\n```"),
        '<pre><code class="language-ts">const x = **1** &lt; 2;\n</code></pre>',
    );
});

await test("possibly-malicious links are blocked", () => {
    assert.equal(
        render('<script>alert("xss")</script>'),
        "<p>&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;</p>",
    );
    assert.equal(render("![pixel](https://evil.example/p.png)").includes("<img"), false);

    for (const bad of [
        "[x](javascript:alert(1))",
        "[x](data:image/png;base64,AAAA)",
        "[x](mailto:a@b.com)",
        "[x](/api/logout)",
        "[x](vscode://file/etc/passwd)",
    ]) {
        assert.equal(render(bad).includes("<a "), false, bad);
    }
});

await test("markdown not supported by discord is not rendered", () => {
    assert.equal(render("---").includes("<hr"), false);
    assert.equal(render("heading\n===").includes("<h1"), false);
    assert.equal(render("    indented").includes("<pre"), false);
    assert.equal(render("| a | b |\n| - | - |\n| 1 | 2 |").includes("<table"), false);
    assert.equal(render("&copy;"), "<p>&amp;copy;</p>");
    assert.equal(render(""), "");
});

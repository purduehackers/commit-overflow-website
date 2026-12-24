import assert from "node:assert/strict";
import { test } from "node:test";
import { renderDiscordMarkdown as render } from "../src/lib/markdown";

const tables = (name: string, color = "#ffb000") => ({
    users: { 1: name },
    channels: { 2: "general" },
    roles: { 3: { name: "Organizer", color } },
});

await test("post formatting, line breaks and links", async () => {
    const html = await render(
        "# Update\n**bold** *italic* ~~done~~\nnext\n\n> quote\n\n- one\n\n1. two\n\nhttps://example.org [site](https://example.com)",
    );
    for (const tag of ["h1", "strong", "em", "del", "br", "blockquote", "ul", "ol"])
        assert.ok(html.includes("<" + tag + ">"), html);
    assert.equal(html.match(/rel="ugc noreferrer"/g)?.length, 2);
});

await test("Discord handlers, fallback names and literal code", async () => {
    const html = await render(
        "<@1> <#2> <@&3> <:wow:4> <a:wave:5> <t:1700000000> </ping:6>",
        tables("Kian"),
    );
    for (const fragment of [
        'discord-user">Kian',
        'discord-channel">general',
        'discord-role" style="--role-color: #ffb000;">Organizer',
        "discord-emoji",
        "https://cdn.discordapp.com/emojis/4.png",
        "/5.gif",
        'discord-timestamp">Nov 14 · 5:13 pm',
        'discord-command">/ping',
    ])
        assert.ok(html.includes(fragment), html);
    assert.match(await render("<@1> <#2> <@&3>"), /unknown-user.*unknown-channel.*unknown-role/);
    const code = await render("`<@1>`\n\n~~~\n<@1>\n~~~", tables("Kian"));
    assert.equal(code.match(/&#x3C;@1>/g)?.length, 2);
});

await test("concurrent projects resolve independently", async () => {
    const names = ["Alice", "Bob", "Charlie"];
    const results = await Promise.all(names.map((name) => render("<@1>", tables(name))));
    results.forEach((html, i) =>
        assert.equal(html, `<p><span class="discord-user">${names[i]}</span></p>`),
    );
});

await test("untrusted content cannot introduce HTML, CSS, unsafe links or images", async () => {
    const html = await render(
        '<script>alert(1)</script>\n\n<img onerror="oops"> [click](javascript:evil) ![alt](https://example.org/image) ![ref][x] <@1> <@&3>\n\n[x]: https://example.org/ref',
        tables("<b>name</b>", "#abcdef; background:red"),
    );
    assert.doesNotMatch(html, /<script|<img|<b>|style=|javascript:|example.org|onerror/);
    assert.match(html, /&#x3C;b>name/);
});

await test("bare Git links keep destinations and abbreviate revisions", async () => {
    const repo = "https://github.com/ph/site";
    const sha = "2009ca486d57080483ae19c3691afb5f14268544";
    for (const [suffix, fragment] of [
        ["", 'github-repo">ph/site'],
        ["/commit/" + sha, 'github-sha">2009ca4<'],
        ["/compare/" + sha + "...main", 'github-sha">2009ca4...main<'],
        ["/compare/v1..v2", 'github-sha">v1..v2<'],
        ["/issues/24", 'github-num">#24<'],
        ["/pull/7", 'github-num">#7<'],
        [
            "/blob/" + sha + "/src/app.ts",
            'github-file">src/app.ts</span><span class="github-sha">2009ca4<',
        ],
        ["/tree/main/src", 'github-file">src<'],
    ]) {
        const url = repo + suffix;
        const html = await render(url);
        assert.ok(html.includes(`href="${url}" class="github-commit" rel="ugc noreferrer"`), html);
        assert.ok(html.includes(fragment), html);
    }
    assert.match(await render("https://codeberg.org/ph/site"), /codeberg\.org:ph\/site/);
    assert.match(await render("https://git.kasad.com/ph/site"), /git\.kasad\.com:ph\/site/);
    assert.doesNotMatch(
        await render(`[site](${repo}) \`${repo}\` https://example.org/docs/page https://docs.example.org/ph/site`),
        /github-commit/,
    );
});

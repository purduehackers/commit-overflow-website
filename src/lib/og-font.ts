import { writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import fira from "../assets/fonts/FiraCode-Regular.ttf?inline";

// resvg loads fonts from files, so the bundled copy is written out once per instance.
let ready: Promise<string> | undefined;

export function fontFile() {
    ready ??= (async () => {
        const path = join(tmpdir(), "commit-overflow-fira-code-v1.ttf");
        const data = Buffer.from(fira.slice(fira.indexOf(",") + 1), "base64");
        await writeFile(path, data, { mode: 0o600 });
        return path;
    })().catch((error: unknown) => {
        ready = undefined;
        throw error;
    });
    return ready;
}

// Carry just one validated Discord username through ID, never an arbitrary return URL.
export function pfpTarget(params: URLSearchParams) {
    const values = params.getAll("username");
    if (!values.length) return { username: undefined, query: "" };
    const name = values[0].trim().replace(/^@/, "").toLowerCase();
    if (values.length !== 1 || !/^[a-z0-9._]{2,32}$/.test(name) || name.includes("..")) {
        return { username: null, query: "?username=" };
    }
    return { username: name, query: "?username=" + name };
}

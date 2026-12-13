import { betterAuth } from "better-auth";
import { genericOAuth } from "better-auth/plugins/generic-oauth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { database, required } from "./db";
import { user, account, session, verification } from "./schema";

export const ID = "https://id.purduehackers.com/api/auth";
export function createAuth(issuer = ID) {
    return betterAuth({
        appName: "Commit Overflow",
        baseURL: required("BETTER_AUTH_URL"),
        secret: required("BETTER_AUTH_SECRET"),
        database: drizzleAdapter(database(), {
            provider: "sqlite",
            schema: { user, account, session, verification },
        }),
        account: { accountLinking: { enabled: false }, encryptOAuthTokens: true },
        onAPIError: { errorURL: new URL("/?authError=1", required("BETTER_AUTH_URL")).href },
        session: { expiresIn: 7 * 86400, updateAge: 86400 },
        plugins: [
            genericOAuth({
                config: [
                    {
                        providerId: "purduehackers",
                        name: "Purdue Hackers ID",
                        discoveryUrl: issuer + "/.well-known/openid-configuration",
                        clientId: required("ID_CLIENT_ID"),
                        clientSecret: required("ID_CLIENT_SECRET"),
                        authentication: "basic",
                        scopes: ["openid", "profile", "email"],
                        pkce: true,
                        requireIdTokenVerification: true,
                        disableProviderLogout: true,
                    },
                ],
            }),
        ],
    });
}
let instance: ReturnType<typeof createAuth> | undefined;
export const auth = () => (instance ??= createAuth());

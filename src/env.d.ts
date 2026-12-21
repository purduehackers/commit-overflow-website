/// <reference types="astro/client" />

import type { Project } from "./lib/schema";

declare global {
    namespace App {
        interface Locals {
            user: { id: string; name: string } | null;
            project?: Pick<Project, "thread" | "handle" | "avatarHash">;
        }
    }
}
export {};

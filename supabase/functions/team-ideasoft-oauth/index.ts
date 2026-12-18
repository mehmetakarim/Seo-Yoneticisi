import { handleIdeasoftOauth } from "./handler.ts";

Deno.serve((request) => handleIdeasoftOauth(request, (name) => Deno.env.get(name)));

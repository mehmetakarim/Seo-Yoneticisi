import { handleCatalogRefresh } from "./handler.ts";

Deno.serve((request) => handleCatalogRefresh(request, (name) => Deno.env.get(name)));

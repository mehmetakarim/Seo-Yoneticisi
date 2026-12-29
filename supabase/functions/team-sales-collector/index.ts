import { handleSalesCollector } from "../team-ideasoft/handler.ts";

Deno.serve((request) => handleSalesCollector(request, (name) => Deno.env.get(name)));

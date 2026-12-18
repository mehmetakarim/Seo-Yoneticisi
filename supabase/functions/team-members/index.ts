import { handleTeamMembers } from "./handler.ts";

Deno.serve((request) => handleTeamMembers(request, (name) => Deno.env.get(name)));

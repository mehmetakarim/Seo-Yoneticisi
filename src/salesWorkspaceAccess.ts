export type WorkspaceRole = "owner" | "editor" | "viewer";
export type LegacySalesGrants = {
  customer: readonly string[];
  daily_offer: readonly string[];
};

export function canWriteWorkspace(role: string | null | undefined): boolean {
  return role === "owner" || role === "editor";
}

/** For a dedicated sales workspace. Dashboard access alone grants no membership. */
export function proposeSalesRole(grants: LegacySalesGrants): "editor" | "viewer" | "none" | "review" {
  const modules = [grants.customer, grants.daily_offer];
  if (modules.every((actions) => actions.length === 0)) return "none";
  if (modules.every((actions) => ["read", "write", "update", "delete"].every((action) => actions.includes(action)))) {
    return "editor";
  }
  if (modules.every((actions) => actions.length === 1 && actions[0] === "read")) return "viewer";
  return "review";
}

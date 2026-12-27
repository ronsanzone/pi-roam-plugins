// A Pi whose watcher never looks: a plan a page test stores stays as it is, whatever its sessions do.
export const server = () => ({ env: { LOCAL_PROJECTS_TICK_MS: "2000000000" } });

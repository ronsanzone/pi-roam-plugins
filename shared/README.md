# Reusable components

Source shared by the plugins of this catalog lives here and ships with it: a plugin imports it from `shared/` without another plugin being on.

Nothing is shared yet. When two plugins need the same behaviour, extract the smallest common part, move both over together and list it here with its entry point, the facet it is for and its consumers. The rules are under [Reusable components](../AGENTS.md#reusable-components).

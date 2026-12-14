# Svelte

What a repository that depends on Svelte adds to [the reference](../README.md), merged into the file of the same name. The editor formats `.svelte` files with oxc and recommends Svelte's extension. It's the same for an app, which starts from base, and for a static site that SvelteKit builds.

A SvelteKit repository's [tsconfig.json](tsconfig.json) adds to the reference's what SvelteKit needs, as [`tools-tsconfig`](../../docs/rules.md#tools-tsconfig) says. It extends SvelteKit's tsconfig, adds the types SvelteKit generates, and registers the content mapper that reads a `.svelte` file.

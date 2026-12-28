// @ts-check

import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import node from '@astrojs/node';
import { defineConfig } from 'astro/config';

// https://astro.build/config
export default defineConfig({
	site: 'https://unibudget-258k.onrender.com',
	integrations: [mdx(), sitemap()],
	output: 'server',
	adapter: node({ mode: 'standalone' }),
});

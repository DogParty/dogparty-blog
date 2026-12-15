# DogParty's Blog

An [AstroPaper](https://astro-paper.pages.dev/) blog for writing about reverse
engineering, emulation, and old hardware.

## Commands

```bash
npm install
npm run dev      # http://localhost:4321
npm run build    # astro check + astro build + Pagefind index
npm run preview  # preview dist/
```

## Content

- Article: `src/content/posts/fairplay-ipod-games.md`
- About page: `src/content/pages/about.md`

Post frontmatter follows the AstroPaper schema (`title`, `pubDatetime`,
`description`, `tags`, optional `featured`/`draft`).

## Configuration

- Site title, author, URL, timezone, features: `astro-paper.config.ts`
- Set `site.url` to the real deployment URL before publishing.
- Custom social image: `public/default-og.jpg` (1200×630)
- Favicon: `public/favicon.svg`

## Deploy

`npm run build` produces a static `dist/` (with Pagefind search) that can be
deployed to Netlify, Vercel, GitHub Pages, or any static host.
